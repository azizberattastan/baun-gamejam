import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma, type AwardKind } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { assertEventRole, hasEventRole } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { appUrl } from "@/lib/email";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import {
  aggregate, criterionWinners, evaluationBlockReason, evaluationTotal, hasConflict, missingEvaluations, pairKey, rankGames, resultsVisible,
  validateAwardCategories, validateCriteria, validateScores, validateVoteWindow, voteState, voteWinners,
  type JuryCriterionRule,
} from "@/lib/jury-rules";
import { fmtDate } from "@/lib/event-phase";
import { teamScope } from "./jam";
import { sendMail, sendMailMany } from "./mailer";
import { notify } from "./notifications";

type Tx = Prisma.TransactionClient;

/**
 * Jüri üyesi mi? Puan yalnızca etkinliğe JÜRİ rolüyle atanmış kişiden gelir; organizatör ya da
 * sistem yöneticisi olmak jüri yetkisi vermez (hasEventRole yöneticiye her rolü tanıdığı için kullanılmaz).
 */
export const isJuror = (user: CurrentUser, eventId: string) => user.memberships.some((m) => m.eventId === eventId && m.role === "JURY");

const toRule = (c: { id: string; name: string; weight: Prisma.Decimal; minScore: number; maxScore: number }): JuryCriterionRule => ({
  id: c.id, name: c.name, weight: Number(c.weight), minScore: c.minScore, maxScore: c.maxScore,
});
const scoreMap = (scores: { criterionId: string; score: number }[]) => Object.fromEntries(scores.map((s) => [s.criterionId, s.score]));

type EventState = { jamEnd: Date | null; resultsAt: Date | null; resultsFinalizedAt: Date | null; voteStartsAt: Date | null; voteEndsAt: Date | null };
/**
 * Etkinlik satırını kilitler ve güncel durumunu döndürür. Değerlendirme kaydı, kriter değişikliği,
 * kesinleştirme ve oy kullanma aynı satır üzerinden sıraya girer; böylece "kesinleştirme sürerken
 * araya giren puan/oy" gibi yarış durumları oluşmaz.
 */
async function lockEvent(tx: Tx, eventId: string, mode: "UPDATE" | "SHARE" = "UPDATE"): Promise<EventState> {
  const rows =
    mode === "UPDATE"
      ? await tx.$queryRaw<EventState[]>`SELECT "jamEnd", "resultsAt", "resultsFinalizedAt", "voteStartsAt", "voteEndsAt" FROM "Event" WHERE id = ${eventId} FOR UPDATE`
      : await tx.$queryRaw<EventState[]>`SELECT "jamEnd", "resultsAt", "resultsFinalizedAt", "voteStartsAt", "voteEndsAt" FROM "Event" WHERE id = ${eventId} FOR SHARE`;
  if (!rows[0]) throw new NotFoundError("Etkinlik bulunamadı.");
  return rows[0];
}

// ─────────────────────────── Yapılandırma (organizatör) ───────────────────────────

export type JuryCriterionInput = { id?: string; name: string; description?: string; weight: number; minScore: number; maxScore: number; remove?: boolean };

/**
 * Jüri kriterleri, puan aralıkları ve ağırlıklar. Ağırlık toplamı 100 değilse reddedilir (kabul testi 15).
 * Onaylanmış değerlendirme varken kriterler değiştirilemez: onaylı değerlendirmeler korunur.
 */
export async function saveJuryCriteria(user: CurrentUser, eventId: string, items: JuryCriterionInput[], ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const kept = items.filter((i) => !i.remove);
  const err = validateCriteria(kept);
  if (err) throw new AppError(err);

  await db.$transaction(async (tx) => {
    const event = await lockEvent(tx, eventId);
    if (event.resultsFinalizedAt) throw new AppError("Sonuçlar kesinleştirildi; kriterler değiştirilemez.");
    const submitted = await tx.juryEvaluation.count({ where: { eventId, status: "SUBMITTED" } });
    if (submitted > 0) {
      throw new AppError(`Onaylanmış ${submitted} değerlendirme var. Onaylı değerlendirmeler korunur: kriterleri değiştirmek için önce bu değerlendirmeleri gerekçeyle yeniden açın.`);
    }
    const existing = await tx.juryCriterion.findMany({ where: { eventId }, include: { _count: { select: { awards: true } } } });
    const byId = new Map(existing.map((c) => [c.id, c]));
    for (const i of items) if (i.id && !byId.has(i.id)) throw new ForbiddenError(); // başka etkinliğin kriteri

    for (const i of items.filter((x) => x.remove && x.id)) {
      const c = byId.get(i.id!)!;
      if (c._count.awards > 0) throw new AppError(`"${c.name}" bir ödül kategorisinde kullanılıyor; önce kategoriyi değiştirin.`);
      await tx.juryCriterion.delete({ where: { id: c.id } }); // taslak puanları da silinir
    }
    // Benzersiz (eventId, name) kısıtına takılmamak için önce geçici adlar
    for (const i of kept.filter((x) => x.id)) await tx.juryCriterion.update({ where: { id: i.id }, data: { name: `__tmp_${i.id}` } });
    let order = 0;
    for (const i of kept) {
      const data = { name: i.name.trim(), description: i.description ?? null, weight: new Prisma.Decimal(i.weight), minScore: i.minScore, maxScore: i.maxScore, sortOrder: order++ };
      if (i.id) {
        await tx.juryCriterion.update({ where: { id: i.id }, data });
        // Aralık daraldıysa dışarıda kalan taslak puanlar silinir; jüri üyesi yeniden girer.
        await tx.juryScore.deleteMany({ where: { criterionId: i.id, OR: [{ score: { lt: i.minScore } }, { score: { gt: i.maxScore } }] } });
      } else await tx.juryCriterion.create({ data: { ...data, eventId } });
    }
    await audit({ actorId: user.id, action: "jury.criteria", entity: "Event", entityId: eventId, ip }, tx);
  });
}

export type AwardCategoryInput = { id?: string; name: string; description?: string; kind: AwardKind; criterionId: string | null; places: number; remove?: boolean };

/** Ödül kategorileri (çoklu): genel sıralama, kriter birincilikleri, halkın favorisi, özel ödüller. */
export async function saveAwardCategories(user: CurrentUser, eventId: string, items: AwardCategoryInput[], ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const kept = items
    .filter((i) => !i.remove)
    .map((i) => ({ ...i, name: i.name.trim(), criterionId: i.kind === "CRITERION" ? i.criterionId : null, places: i.kind === "RANKING" ? i.places : 1 }));

  await db.$transaction(async (tx) => {
    const event = await lockEvent(tx, eventId);
    if (event.resultsFinalizedAt) throw new AppError("Sonuçlar kesinleştirildi; ödül kategorileri değiştirilemez.");
    const criteria = await tx.juryCriterion.findMany({ where: { eventId }, select: { id: true } });
    const err = validateAwardCategories(kept, new Set(criteria.map((c) => c.id)));
    if (err) throw new AppError(err);
    const existing = await tx.awardCategory.findMany({ where: { eventId } });
    const byId = new Map(existing.map((c) => [c.id, c]));
    for (const i of items) if (i.id && !byId.has(i.id)) throw new ForbiddenError();

    for (const i of items.filter((x) => x.remove && x.id)) await tx.awardCategory.delete({ where: { id: i.id } });
    for (const i of kept.filter((x) => x.id)) await tx.awardCategory.update({ where: { id: i.id }, data: { name: `__tmp_${i.id}` } });
    let order = 0;
    for (const i of kept) {
      const data = { name: i.name, description: i.description ?? null, kind: i.kind, criterionId: i.criterionId, places: i.places, sortOrder: order++ };
      if (i.id) {
        if (byId.get(i.id)!.kind !== i.kind) await tx.award.deleteMany({ where: { categoryId: i.id } }); // tür değişti: eski kazanan geçersiz
        await tx.awardCategory.update({ where: { id: i.id }, data });
      } else await tx.awardCategory.create({ data: { ...data, eventId } });
    }
    await audit({ actorId: user.id, action: "jury.award_categories", entity: "Event", entityId: eventId, ip }, tx);
  });
}

export async function saveVoteWindow(user: CurrentUser, eventId: string, start: Date | null, end: Date | null, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const err = validateVoteWindow(start, end);
  if (err) throw new AppError(err);
  await db.$transaction(async (tx) => {
    const event = await lockEvent(tx, eventId);
    if (event.resultsFinalizedAt) throw new AppError("Sonuçlar kesinleştirildi; oylama tarihleri değiştirilemez.");
    await tx.event.update({ where: { id: eventId }, data: { voteStartsAt: start, voteEndsAt: end } });
    await audit({ actorId: user.id, action: "vote.window", entity: "Event", entityId: eventId, ip, meta: { start: start?.toISOString() ?? null, end: end?.toISOString() ?? null } }, tx);
  });
}

// ─────────────────────────── Jüri üyesi ───────────────────────────

/** Jüri üyesinin görev listesi: jürisi olduğu etkinlikler, değerlendirilecek oyunlar ve kendi ilerlemesi. */
export async function getJurorDashboard(user: CurrentUser) {
  const eventIds = user.memberships.filter((m) => m.role === "JURY").map((m) => m.eventId);
  if (eventIds.length === 0) return [];
  const events = await db.event.findMany({
    where: { id: { in: eventIds } },
    orderBy: { applicationStart: "desc" },
    select: {
      id: true, name: true, jamEnd: true, resultsAt: true, resultsFinalizedAt: true,
      _count: { select: { juryCriteria: true } },
      games: {
        where: { finalSubmissionId: { not: null } },
        orderBy: { title: "asc" },
        select: {
          id: true, title: true, genre: true, engine: true,
          team: { select: { name: true, logoUrl: true, members: { select: { userId: true } } } },
          images: { where: { kind: "COVER" }, select: { fileId: true }, take: 1 },
          finalSubmission: { select: { version: true, playToken: true } },
          evaluations: { where: { jurorId: user.id }, select: { status: true, submittedAt: true, updatedAt: true } },
        },
      },
    },
  });
  return events.map((e) => {
    const games = e.games
      .map((g) => ({
        id: g.id, title: g.title, genre: g.genre, engine: g.engine, teamName: g.team.name, teamLogo: g.team.logoUrl,
        coverFileId: g.images[0]?.fileId ?? null, version: g.finalSubmission?.version ?? null, playable: !!g.finalSubmission?.playToken,
        conflict: hasConflict(user.id, g.team.members.map((m) => m.userId)),
        status: (g.evaluations[0]?.status ?? "NONE") as "NONE" | "DRAFT" | "SUBMITTED",
        submittedAt: g.evaluations[0]?.submittedAt ?? null,
      }));
    const mine = games.filter((g) => !g.conflict);
    return {
      id: e.id, name: e.name, jamEnd: e.jamEnd, resultsAt: e.resultsAt, finalized: !!e.resultsFinalizedAt,
      hasCriteria: e._count.juryCriteria > 0, blocked: evaluationBlockReason(e), games,
      total: mine.length, done: mine.filter((g) => g.status === "SUBMITTED").length,
    };
  });
}

/** Değerlendirme formu. Jüri üyesi olmayan kişiye oyunun varlığı da gösterilmez. */
export async function getEvaluationForm(user: CurrentUser, gameId: string) {
  const game = await db.game.findUnique({
    where: { id: gameId },
    select: {
      id: true, eventId: true, slug: true, status: true, title: true, description: true, genre: true, engine: true, technologies: true,
      trailerUrl: true, sourceUrl: true, instructions: true,
      team: { select: { name: true, logoUrl: true, members: { select: { userId: true } } } },
      credits: { select: { role: true, user: { select: { firstName: true, lastName: true } } } },
      images: { select: { id: true, kind: true, fileId: true }, orderBy: { sortOrder: "asc" } },
      finalSubmission: { select: { id: true, version: true, downloadUrl: true, playToken: true, createdAt: true, notes: true } },
      event: { select: { id: true, name: true, jamEnd: true, resultsAt: true, resultsFinalizedAt: true, jamTheme: true, themeRevealAt: true } },
    },
  });
  if (!game || !game.finalSubmission || !isJuror(user, game.eventId)) throw new NotFoundError("Oyun bulunamadı.");
  const [criteria, evaluation] = await Promise.all([
    db.juryCriterion.findMany({ where: { eventId: game.eventId }, orderBy: { sortOrder: "asc" } }),
    db.juryEvaluation.findUnique({ where: { gameId_jurorId: { gameId, jurorId: user.id } }, include: { scores: true } }),
  ]);
  const { jamTheme, themeRevealAt, ...event } = game.event;
  return {
    game: { ...game, event },
    theme: jamTheme && themeRevealAt && themeRevealAt <= new Date() ? jamTheme : null,
    criteria: criteria.map((c) => ({ ...toRule(c), description: c.description })),
    evaluation: evaluation && { status: evaluation.status, feedback: evaluation.feedback, privateNote: evaluation.privateNote, submittedAt: evaluation.submittedAt, scores: scoreMap(evaluation.scores) },
    conflict: hasConflict(user.id, game.team.members.map((m) => m.userId)),
    blocked: evaluationBlockReason(game.event),
  };
}

export type EvaluationInput = { scores: Record<string, number>; feedback?: string; privateNote?: string };
const MIN_FEEDBACK = 20;

/**
 * Taslak kaydetme ya da onaylama. Her jüri üyesi YALNIZCA kendi satırını yazar: satır
 * (oyun, oturumdaki kullanıcı) ile belirlenir, istekte jüri kimliği alınmaz (kabul testi 14).
 * Onaylanan değerlendirme kilitlenir.
 */
export async function saveEvaluation(user: CurrentUser, gameId: string, input: EvaluationInput, submit: boolean, ip: string) {
  const game = await db.game.findUnique({ where: { id: gameId }, select: { id: true, eventId: true, team: { select: { members: { select: { userId: true } } } } } });
  if (!game || !isJuror(user, game.eventId)) throw new NotFoundError("Oyun bulunamadı.");
  if (hasConflict(user.id, game.team.members.map((m) => m.userId))) throw new ForbiddenError("Kendi takımınızın oyununu değerlendiremezsiniz.");
  const feedback = input.feedback?.trim() || null;
  if (submit && (feedback?.length ?? 0) < MIN_FEEDBACK) throw new AppError(`Onaylamak için takıma en az ${MIN_FEEDBACK} karakterlik yazılı geri bildirim yazın.`);

  return db.$transaction(async (tx) => {
    const event = await lockEvent(tx, game.eventId);
    const blocked = evaluationBlockReason(event);
    if (blocked) throw new AppError(blocked);
    const current = await tx.game.findUniqueOrThrow({ where: { id: gameId }, select: { finalSubmissionId: true } });
    if (!current.finalSubmissionId) throw new AppError("Bu oyunun teslim edilmiş sürümü yok.");
    const criteria = (await tx.juryCriterion.findMany({ where: { eventId: game.eventId }, orderBy: { sortOrder: "asc" } })).map(toRule);
    if (criteria.length === 0) throw new AppError("Bu etkinlik için jüri kriterleri henüz tanımlanmadı.");
    const err = validateScores(criteria, input.scores, submit);
    if (err) throw new AppError(err);

    const existing = await tx.juryEvaluation.findUnique({ where: { gameId_jurorId: { gameId, jurorId: user.id } }, select: { id: true, status: true } });
    if (existing?.status === "SUBMITTED") throw new AppError("Bu değerlendirme onaylandı ve kilitlendi. Değişiklik gerekiyorsa organizatörden yeniden açmasını isteyin.");
    const data = {
      feedback, privateNote: input.privateNote?.trim() || null, submissionId: current.finalSubmissionId,
      ...(submit ? { status: "SUBMITTED" as const, submittedAt: new Date() } : {}),
    };
    const evaluation = existing
      ? await tx.juryEvaluation.update({ where: { id: existing.id }, data })
      : await tx.juryEvaluation.create({ data: { ...data, eventId: game.eventId, gameId, jurorId: user.id } });
    await tx.juryScore.deleteMany({ where: { evaluationId: evaluation.id } });
    await tx.juryScore.createMany({ data: Object.entries(input.scores).map(([criterionId, score]) => ({ evaluationId: evaluation.id, criterionId, score })) });
    if (submit) await audit({ actorId: user.id, action: "jury.submit", entity: "JuryEvaluation", entityId: evaluation.id, ip, meta: { gameId } }, tx);
    return { id: evaluation.id, total: evaluationTotal(criteria, input.scores) };
  });
}

/** Organizatör onaylı değerlendirmeyi gerekçeyle yeniden açar (puanları değiştiremez; kayıt altındadır). */
export async function reopenEvaluation(user: CurrentUser, evaluationId: string, reason: string, ip: string) {
  const ev = await db.juryEvaluation.findUnique({
    where: { id: evaluationId },
    select: { id: true, eventId: true, status: true, game: { select: { id: true, title: true } }, juror: { select: { id: true, email: true, firstName: true } } },
  });
  if (!ev || !hasEventRole(user, ev.eventId, ["ORGANIZER"])) throw new NotFoundError("Değerlendirme bulunamadı.");
  await db.$transaction(async (tx) => {
    const event = await lockEvent(tx, ev.eventId);
    if (event.resultsFinalizedAt) throw new AppError("Sonuçlar kesinleştirildi; değerlendirme yeniden açılamaz. Önce kesinleştirmeyi geri alın.");
    const changed = await tx.juryEvaluation.updateMany({ where: { id: evaluationId, status: "SUBMITTED" }, data: { status: "DRAFT", submittedAt: null } });
    if (changed.count === 0) throw new AppError("Bu değerlendirme zaten taslak durumda.");
    await audit({ actorId: user.id, action: "jury.reopen", entity: "JuryEvaluation", entityId: evaluationId, ip, meta: { reason, gameId: ev.game.id } }, tx);
  });
  await notify({ userIds: [ev.juror.id], eventId: ev.eventId, kind: "jury", title: `Değerlendirmen yeniden açıldı: ${ev.game.title}`, body: `Gerekçe: ${reason}`, href: `/panel/juri/${ev.game.id}` });
  await sendMail("jury_reopen", { to: ev.juror.email, eventId: ev.eventId, vars: { ad: ev.juror.firstName, oyun: ev.game.title, gerekce: reason, link: appUrl(`/panel/juri/${ev.game.id}`) } });
}

// ─────────────────────────── Organizatör panosu ve sonuçlar ───────────────────────────

async function loadScoring(tx: Tx | typeof db, eventId: string) {
  const [criteria, categories, jurors, games, evaluations, votes] = await Promise.all([
    tx.juryCriterion.findMany({ where: { eventId }, orderBy: { sortOrder: "asc" } }),
    tx.awardCategory.findMany({ where: { eventId }, orderBy: { sortOrder: "asc" }, include: { awards: { include: { game: { select: { title: true } } }, orderBy: { place: "asc" } } } }),
    tx.eventMember.findMany({ where: { eventId, role: "JURY" }, orderBy: { createdAt: "asc" }, select: { title: true, user: { select: { id: true, firstName: true, lastName: true, email: true } } } }),
    tx.game.findMany({
      where: { eventId, finalSubmissionId: { not: null } },
      orderBy: { title: "asc" },
      select: {
        id: true, slug: true, title: true, status: true,
        team: { select: { name: true, logoUrl: true, members: { select: { userId: true } } } },
        finalSubmission: { select: { version: true, createdAt: true } },
      },
    }),
    tx.juryEvaluation.findMany({ where: { eventId }, select: { id: true, gameId: true, jurorId: true, status: true, submittedAt: true, updatedAt: true, feedback: true, privateNote: true, scores: { select: { criterionId: true, score: true } } } }),
    tx.publicVote.groupBy({ by: ["gameId"], where: { eventId }, _count: true }),
  ]);
  const rules = criteria.map(toRule);
  const jurorIds = jurors.map((j) => j.user.id);
  const gameIds = new Set(games.map((g) => g.id));
  // Yalnızca hâlâ jüri olan kişilerin, teslimi olan oyunlara verdiği ONAYLI değerlendirmeler sayılır.
  const submitted = evaluations.filter((e) => e.status === "SUBMITTED" && jurorIds.includes(e.jurorId) && gameIds.has(e.gameId));
  const voteCount = new Map(votes.map((v) => [v.gameId, v._count]));
  const missing = missingEvaluations(jurorIds, games.map((g) => ({ id: g.id, memberIds: g.team.members.map((m) => m.userId) })), new Set(submitted.map((e) => pairKey(e.gameId, e.jurorId))));
  const aggregates = aggregate(rules, submitted.map((e) => ({ gameId: e.gameId, jurorId: e.jurorId, scores: scoreMap(e.scores) })));
  const ranking = rankGames(rules, aggregates.map((a) => {
    const g = games.find((x) => x.id === a.gameId)!;
    return { ...a, votes: voteCount.get(a.gameId) ?? 0, submittedAt: g.finalSubmission!.createdAt };
  }));
  return { criteria, rules, categories, jurors, games, evaluations, voteCount, missing, aggregates, ranking };
}

/** Organizatör panosu: yapılandırma, jüri ilerlemesi (eksik değerlendirme takibi), sıralama ön izlemesi. */
export async function getJuryBoard(user: CurrentUser, eventId: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const [event, data, results] = await Promise.all([
    db.event.findUniqueOrThrow({ where: { id: eventId }, select: { id: true, name: true, slug: true, jamEnd: true, resultsAt: true, resultsFinalizedAt: true, voteStartsAt: true, voteEndsAt: true } }),
    loadScoring(db, eventId),
    db.gameResult.findMany({ where: { eventId }, orderBy: [{ rank: "asc" }, { finalScore: "desc" }] }),
  ]);
  return {
    event, ...data, results,
    voteState: voteState(event), visible: resultsVisible(event), blocked: evaluationBlockReason(event),
    lockedBySubmissions: data.evaluations.filter((e) => e.status === "SUBMITTED").length,
  };
}

/**
 * Sonuçları kesinleştirir: nihai puanlar, sıralama ve ödüller o anki ONAYLI değerlendirmelerden
 * hesaplanıp kalıcı olarak yazılır. Kesinleşen sonuç, açıklama zamanı (resultsAt) gelene kadar gizlidir.
 */
export async function finalizeResults(user: CurrentUser, eventId: string, opts: { allowIncomplete: boolean; note?: string }, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  return db.$transaction(
    async (tx) => {
      const event = await lockEvent(tx, eventId);
      if (event.resultsFinalizedAt) throw new AppError("Sonuçlar zaten kesinleştirildi.");
      const now = new Date();
      if (!event.jamEnd || now <= event.jamEnd) throw new AppError("Teslim süresi dolmadan sonuçlar kesinleştirilemez.");
      const s = await loadScoring(tx, eventId);
      const criteriaError = validateCriteria(s.rules);
      if (criteriaError) throw new AppError(`Jüri kriterleri geçersiz: ${criteriaError}`);
      if (s.games.length === 0) throw new AppError("Teslim edilmiş oyun yok.");
      if (s.jurors.length === 0) throw new AppError("Bu etkinliğe jüri üyesi atanmadı.");
      if (s.categories.some((c) => c.kind === "PUBLIC_VOTE") && ["before", "open"].includes(voteState(event, now))) {
        throw new AppError("Halk oylaması bitmeden sonuçlar kesinleştirilemez.");
      }
      if (s.missing.length > 0 && !opts.allowIncomplete) {
        throw new AppError(`${s.missing.length} değerlendirme eksik. Jüri üyeleri tamamlayınca tekrar deneyin ya da gerekçe yazarak eksiklerle kesinleştirin.`);
      }
      if (s.missing.length > 0 && !opts.note) throw new AppError("Eksik değerlendirmeyle kesinleştirmek için gerekçe yazın.");
      const unscored = s.games.filter((g) => !s.aggregates.some((a) => a.gameId === g.id));
      if (unscored.length > 0) throw new AppError(`Onaylı değerlendirmesi olmayan oyun var: ${unscored.map((g) => g.title).join(", ")}. Her oyun en az bir jüri üyesince değerlendirilmeli.`);

      await tx.gameResult.deleteMany({ where: { eventId } });
      await tx.gameResult.createMany({
        data: s.ranking.map((r) => ({
          eventId, gameId: r.gameId, rank: r.rank, finalScore: new Prisma.Decimal(r.finalScore), jurorCount: r.jurorCount, voteCount: r.votes, tieBreak: r.tieBreak,
          breakdown: s.rules.map((c) => ({ criterionId: c.id, name: c.name, weight: c.weight, percent: r.byCriterion[c.id] ?? 0 })),
        })),
      });
      // Hesaplanan ödüller yeniden yazılır; elle verilen özel ödüller korunur.
      await tx.award.deleteMany({ where: { category: { eventId, kind: { not: "SPECIAL" } } } });
      const awards: Prisma.AwardCreateManyInput[] = [];
      for (const c of s.categories) {
        if (c.kind === "RANKING") for (const r of s.ranking.filter((x) => x.rank <= c.places)) awards.push({ categoryId: c.id, gameId: r.gameId, place: r.rank, value: new Prisma.Decimal(r.finalScore) });
        if (c.kind === "CRITERION" && c.criterionId) for (const w of criterionWinners(s.aggregates, c.criterionId)) awards.push({ categoryId: c.id, gameId: w.gameId, place: 1, value: new Prisma.Decimal(w.value) });
        if (c.kind === "PUBLIC_VOTE") for (const w of voteWinners([...s.voteCount].map(([gameId, votes]) => ({ gameId, votes })))) awards.push({ categoryId: c.id, gameId: w.gameId, place: 1, value: new Prisma.Decimal(w.value) });
      }
      if (awards.length) await tx.award.createMany({ data: awards });
      await tx.event.update({ where: { id: eventId }, data: { resultsFinalizedAt: now, resultsFinalizedById: user.id } });
      await audit({ actorId: user.id, action: "results.finalize", entity: "Event", entityId: eventId, ip, meta: { games: s.ranking.length, missing: s.missing.length, note: opts.note ?? null } }, tx);
      return { games: s.ranking.length, awards: awards.length, visibleAt: event.resultsAt };
    },
    { timeout: 20_000 },
  );
}

/** Kesinleştirme yalnızca sonuçlar AÇIKLANMADAN önce, gerekçeyle geri alınabilir. */
export async function unfinalizeResults(user: CurrentUser, eventId: string, reason: string, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  await db.$transaction(async (tx) => {
    const event = await lockEvent(tx, eventId);
    if (!event.resultsFinalizedAt) throw new AppError("Sonuçlar kesinleştirilmemiş.");
    if (resultsVisible(event)) throw new AppError("Açıklanmış sonuçlar geri alınamaz.");
    await tx.gameResult.deleteMany({ where: { eventId } });
    await tx.award.deleteMany({ where: { category: { eventId, kind: { not: "SPECIAL" } } } });
    await tx.event.update({ where: { id: eventId }, data: { resultsFinalizedAt: null, resultsFinalizedById: null } });
    await audit({ actorId: user.id, action: "results.unfinalize", entity: "Event", entityId: eventId, ip, meta: { reason } }, tx);
  });
}

/** Özel ödülü (ör. Jüri Özel Ödülü) organizatör gerekçeyle verir; sonuçlar açıklanana kadar değiştirilebilir. */
export async function setSpecialAward(user: CurrentUser, categoryId: string, gameId: string | null, note: string | undefined, ip: string) {
  const category = await db.awardCategory.findUnique({ where: { id: categoryId }, select: { id: true, eventId: true, kind: true, name: true } });
  if (!category || !hasEventRole(user, category.eventId, ["ORGANIZER"])) throw new NotFoundError("Ödül kategorisi bulunamadı.");
  if (category.kind !== "SPECIAL") throw new AppError("Bu kategorinin kazananı otomatik hesaplanır.");
  if (gameId) {
    const game = await db.game.findFirst({ where: { id: gameId, eventId: category.eventId, finalSubmissionId: { not: null } }, select: { id: true } });
    if (!game) throw new AppError("Oyun bu etkinliğe ait değil ya da teslimi yok.");
    if (!note) throw new AppError("Özel ödül için gerekçe yazın.");
  }
  await db.$transaction(async (tx) => {
    const event = await lockEvent(tx, category.eventId);
    if (resultsVisible(event)) throw new AppError("Açıklanmış sonuçlar değiştirilemez.");
    await tx.award.deleteMany({ where: { categoryId } });
    if (gameId) await tx.award.create({ data: { categoryId, gameId, place: 1, note } });
    await audit({ actorId: user.id, action: "award.special", entity: "AwardCategory", entityId: categoryId, ip, meta: { gameId, note: note ?? null } }, tx);
  });
}

/** Onaylanmamış değerlendirmesi olan jüri üyeleri ve kaçar oyunun beklediği (hatırlatmalar için). */
export async function missingByJuror(eventId: string) {
  const s = await loadScoring(db, eventId);
  const counts = new Map<string, number>();
  for (const m of s.missing) counts.set(m.jurorId, (counts.get(m.jurorId) ?? 0) + 1);
  return s.jurors.filter((j) => counts.has(j.user.id)).map((j) => ({ user: { id: j.user.id, email: j.user.email, firstName: j.user.firstName }, count: counts.get(j.user.id)! }));
}

/** Değerlendirmesi eksik jüri üyelerine hatırlatma e-postası. */
export async function remindJurors(user: CurrentUser, eventId: string, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId }, select: { name: true, jamEnd: true, resultsAt: true, resultsFinalizedAt: true } });
  const blocked = evaluationBlockReason(event);
  if (blocked) throw new AppError(blocked);
  const pending = await missingByJuror(eventId);
  const deadline = event.resultsAt ? fmtDate(event.resultsAt, true) : "yakında";
  for (const j of pending) {
    await notify({ userIds: [j.user.id], eventId, kind: "jury", title: `${event.name}: ${j.count} oyun değerlendirmeni bekliyor`, body: `Sonuç açıklama: ${deadline}`, href: "/panel/juri" });
  }
  await sendMailMany("reminder_jury", eventId, pending.map((j) => ({ to: j.user.email, vars: { ad: j.user.firstName, etkinlik: event.name, adet: String(j.count), son_tarih: deadline, link: appUrl("/panel/juri") } })));
  await audit({ actorId: user.id, action: "jury.remind", entity: "Event", entityId: eventId, ip, meta: { jurors: pending.length } });
  return pending.length;
}

// ─────────────────────────── Halkın favorisi oylaması ───────────────────────────

const VOTE_CHANGES_PER_WINDOW = 10;
const VOTE_WINDOW_MS = 15 * 60 * 1000;

/**
 * Oy kullanma / oyu değiştirme. Kötüye kullanıma karşı:
 *  - yalnızca e-postası doğrulanmış, etkin hesaplar oy kullanır (hesap açmak üniversite e-postası gerektirir);
 *  - (etkinlik, kullanıcı) tekil kısıtı: bir hesap bir etkinlikte TEK oya sahiptir, tekrar oy "değiştirme"dir;
 *  - kişi kendi takımının oyununa oy veremez; yalnızca yayınlanmış oyunlara, yalnızca oylama penceresinde oy verilir;
 *  - kısa sürede çok sayıda oy değiştirme sınırlandırılır.
 * Oy tek bir INSERT … ON CONFLICT ifadesiyle yazılır; eş zamanlı isteklerde mükerrer satır oluşamaz (kabul testi 24).
 */
export async function castVote(user: CurrentUser, gameId: string, ip: string) {
  if (!user.isActive || !user.emailVerifiedAt) throw new ForbiddenError("Oy kullanmak için e-posta adresinizi doğrulayın.");
  const game = await db.game.findFirst({ where: { id: gameId, status: "PUBLISHED" }, select: { id: true, eventId: true, team: { select: { members: { select: { userId: true } } } } } });
  if (!game) throw new NotFoundError("Oyun bulunamadı.");
  if (hasConflict(user.id, game.team.members.map((m) => m.userId))) throw new AppError("Kendi takımınızın oyununa oy veremezsiniz.");
  const recent = await db.auditLog.count({ where: { action: "vote.cast", actorId: user.id, createdAt: { gte: new Date(Date.now() - VOTE_WINDOW_MS) } } });
  if (recent >= VOTE_CHANGES_PER_WINDOW) throw new AppError("Kısa sürede çok fazla oy değiştirdiniz. Lütfen biraz sonra tekrar deneyin.", 429);

  await db.$transaction(async (tx) => {
    // Paylaşımlı kilit: oylar birbirini bekletmez, ama kesinleştirme (özel kilit) sürerken oy yazılamaz.
    const event = await lockEvent(tx, game.eventId, "SHARE");
    const state = voteState(event);
    if (state !== "open") throw new AppError(state === "before" ? "Oylama henüz başlamadı." : state === "closed" ? "Oylama sona erdi." : "Bu etkinlikte halk oylaması yok.");
    await tx.$executeRaw`
      INSERT INTO "PublicVote" ("id", "eventId", "userId", "gameId", "createdAt", "updatedAt")
      VALUES (${randomUUID()}, ${game.eventId}, ${user.id}, ${gameId}, now(), now())
      ON CONFLICT ("eventId", "userId") DO UPDATE SET "gameId" = EXCLUDED."gameId", "updatedAt" = now()`;
    await audit({ actorId: user.id, action: "vote.cast", entity: "Game", entityId: gameId, ip }, tx);
  });
}

export async function retractVote(user: CurrentUser, eventId: string, ip: string) {
  await db.$transaction(async (tx) => {
    const event = await lockEvent(tx, eventId, "SHARE");
    if (voteState(event) !== "open") throw new AppError("Oylama açık değil; oy geri alınamaz.");
    const removed = await tx.publicVote.deleteMany({ where: { eventId, userId: user.id } });
    if (removed.count) await audit({ actorId: user.id, action: "vote.retract", entity: "Event", entityId: eventId, ip }, tx);
  });
}

/** Oyun sayfasındaki oy kutusu için durum. Oy SAYILARI sonuçlar açıklanana kadar kimseye gösterilmez. */
export async function getVoteBox(user: CurrentUser | null, game: { id: string; eventId: string }) {
  const event = await db.event.findUniqueOrThrow({ where: { id: game.eventId }, select: { voteStartsAt: true, voteEndsAt: true, resultsFinalizedAt: true, resultsAt: true } });
  const state = voteState(event);
  // Oylama yoksa ya da sonuçlar açıklandıysa kutu gösterilmez (kazanan zaten ödüllerde görünür).
  if (state === "unscheduled" || resultsVisible(event)) return null;
  const [mine, isMember] = user
    ? await Promise.all([
        db.publicVote.findUnique({ where: { eventId_userId: { eventId: game.eventId, userId: user.id } }, select: { gameId: true, game: { select: { title: true } } } }),
        db.teamMember.findFirst({ where: { userId: user.id, team: { game: { id: game.id } } }, select: { id: true } }),
      ])
    : [null, null];
  return {
    state, startsAt: event.voteStartsAt!, endsAt: event.voteEndsAt!,
    votedThis: mine?.gameId === game.id, votedOther: mine && mine.gameId !== game.id ? mine.game.title : null,
    ownGame: !!isMember, signedIn: !!user, verified: !!user?.emailVerifiedAt,
  };
}

// ─────────────────────────── Sonuçların okunması ───────────────────────────

/**
 * Herkese açık sonuçlar. Kesinleşmemiş ya da açıklama zamanı gelmemiş etkinlik için `null` döner:
 * sonuçlar erken okunamaz. Kişisel veri içermez.
 */
export async function getPublicResults(eventId: string, now = new Date()) {
  const event = await db.event.findUnique({ where: { id: eventId }, select: { resultsAt: true, resultsFinalizedAt: true } });
  if (!event || !resultsVisible(event, now)) return null;
  const game = { select: { id: true, slug: true, title: true, status: true, genre: true, team: { select: { name: true, logoUrl: true } }, images: { where: { kind: "COVER" as const }, select: { fileId: true }, take: 1 } } };
  const [results, categories] = await Promise.all([
    db.gameResult.findMany({ where: { eventId }, orderBy: [{ rank: "asc" }, { finalScore: "desc" }], select: { rank: true, finalScore: true, jurorCount: true, voteCount: true, tieBreak: true, breakdown: true, game } }),
    db.awardCategory.findMany({
      where: { eventId, awards: { some: {} } },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true, description: true, kind: true, awards: { orderBy: { place: "asc" }, select: { place: true, value: true, note: true, game } } },
    }),
  ]);
  return { finalizedAt: event.resultsFinalizedAt!, results, categories };
}

/** Açıklanmış sonuçlardaki ödüller, oyun kimliğine göre (oyun kartları ve oyun sayfası için). */
export async function publicAwardsByGame(gameIds: string[], now = new Date()) {
  const out = new Map<string, { category: string; kind: AwardKind; place: number }[]>();
  if (gameIds.length === 0) return out;
  const awards = await db.award.findMany({
    where: { gameId: { in: gameIds }, category: { event: { resultsFinalizedAt: { not: null }, OR: [{ resultsAt: null }, { resultsAt: { lte: now } }] } } },
    orderBy: [{ category: { sortOrder: "asc" } }, { place: "asc" }],
    select: { gameId: true, place: true, category: { select: { name: true, kind: true } } },
  });
  for (const a of awards) out.set(a.gameId, [...(out.get(a.gameId) ?? []), { category: a.category.name, kind: a.category.kind, place: a.place }]);
  return out;
}

/**
 * Takımın kendi sonucu ve jüri geri bildirimleri. Takım üyeleri sonuçlar açıklandıktan sonra görür;
 * geri bildirimler jüri üyesinin adı olmadan gösterilir.
 */
export async function getTeamResult(user: CurrentUser, teamId: string) {
  const scope = await teamScope(user, teamId);
  if (!scope) return null;
  const event = await db.event.findUniqueOrThrow({ where: { id: scope.team.eventId }, select: { resultsAt: true, resultsFinalizedAt: true } });
  if (!resultsVisible(event)) return { visible: false as const, resultsAt: event.resultsAt, finalized: !!event.resultsFinalizedAt };
  const game = await db.game.findUnique({
    where: { teamId },
    select: {
      result: true,
      awards: { orderBy: { place: "asc" }, select: { place: true, note: true, category: { select: { name: true, kind: true } } } },
      evaluations: { where: { status: "SUBMITTED" }, orderBy: { submittedAt: "asc" }, select: { feedback: true } },
      event: { select: { slug: true, _count: { select: { gameResults: true } } } },
    },
  });
  if (!game?.result) return { visible: true as const, result: null };
  return {
    visible: true as const, result: game.result, awards: game.awards, totalGames: game.event._count.gameResults, eventSlug: game.event.slug,
    feedback: game.evaluations.map((e) => e.feedback).filter((f): f is string => !!f),
  };
}
