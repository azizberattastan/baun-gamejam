/**
 * Jüri değerlendirmesi, halk oylaması ve sonuçlar için demo verisi (tamamı sentetik).
 * Puan ve sıralama hesapları uygulamanın kendi kural modülüyle yapılır; elle yazılmış sonuç yoktur.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { DEFAULT_AWARD_CATEGORIES, DEFAULT_JURY_CRITERIA } from "../src/lib/jury-defaults";
import { aggregate, criterionWinners, rankGames, voteWinners, type JuryCriterionRule } from "../src/lib/jury-rules";

const CRITERIA = DEFAULT_JURY_CRITERIA;
const CATEGORIES = DEFAULT_AWARD_CATEGORIES;
const FEEDBACK = [
  "Ana mekanik ilk saniyeden anlaşılıyor ve tek tuşla bu kadar çeşitlilik çıkarmanız etkileyici. Zorluk eğrisi biraz sert başlıyor; ilk otuz saniyeyi yumuşatırsanız oyuncu daha uzun kalır.",
  "Tema oyunun merkezine iyi yerleşmiş. Görsel dil tutarlı, renk paleti okunaklı. Ses efektleri eksik kaldığı için geri bildirim zayıflıyor; çarpışma ve skor anlarına ses eklemenizi öneririm.",
  "Kısa sürede cilalı bir iş çıkmış. Yeniden başlatma akışı hızlı, bu da tekrar oynamayı teşvik ediyor. Daha fazla engel türü ve küçük bir ilerleme hissi oyunu bir üst seviyeye taşır.",
  "Fikir özgün ama oyuncuya yeterince anlatılmıyor; ilk ekrana küçük bir öğretici eklemek büyük fark yaratır. Teknik olarak sorunsuz çalıştı, tebrikler.",
];

/** Kriterler ve ödül kategorileri (yoksa eklenir). */
export async function seedJurySetup(db: PrismaClient, eventId: string) {
  if ((await db.juryCriterion.count({ where: { eventId } })) === 0) {
    await db.juryCriterion.createMany({ data: CRITERIA.map((c, i) => ({ ...c, eventId, sortOrder: i })) });
  }
  if ((await db.awardCategory.count({ where: { eventId } })) === 0) {
    const criteria = await db.juryCriterion.findMany({ where: { eventId } });
    for (const [i, c] of CATEGORIES.entries()) {
      await db.awardCategory.create({
        data: { eventId, name: c.name, description: c.description, kind: c.kind, places: c.places ?? 1, sortOrder: i, criterionId: c.criterion ? (criteria.find((x) => x.name === c.criterion)?.id ?? null) : null },
      });
    }
  }
}

const toRule = (c: { id: string; name: string; weight: Prisma.Decimal; minScore: number; maxScore: number }): JuryCriterionRule => ({ id: c.id, name: c.name, weight: Number(c.weight), minScore: c.minScore, maxScore: c.maxScore });

/**
 * Jüri değerlendirmeleri. `plan(jüri sırası, oyun sırası)` her çift için durumu verir.
 * Puanlar tekrarlanabilir bir formülle üretilir (her çalıştırmada aynı sonuç).
 */
export async function seedEvaluations(db: PrismaClient, eventId: string, jurorIds: string[], plan: (juror: number, game: number) => "SUBMITTED" | "DRAFT" | null, when: Date) {
  if ((await db.juryEvaluation.count({ where: { eventId } })) > 0) return 0;
  const criteria = await db.juryCriterion.findMany({ where: { eventId }, orderBy: { sortOrder: "asc" } });
  const games = await db.game.findMany({ where: { eventId, finalSubmissionId: { not: null } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, finalSubmissionId: true } });
  const quality = [0.86, 0.74, 0.66, 0.58, 0.5, 0.45, 0.4, 0.35]; // oyun sırasına göre genel düzey
  let n = 0;
  for (const [gi, g] of games.entries()) {
    for (const [ji, jurorId] of jurorIds.entries()) {
      const status = plan(ji, gi);
      if (!status) continue;
      const wobble = (ci: number) => (((gi * 7 + ji * 5 + ci * 3) % 5) - 2) * 0.06; // −0.12 … +0.12
      const scored = status === "DRAFT" ? criteria.slice(0, 2) : criteria; // taslakta yalnızca ilk iki kriter puanlı
      await db.juryEvaluation.create({
        data: {
          eventId, gameId: g.id, jurorId, submissionId: g.finalSubmissionId, status,
          submittedAt: status === "SUBMITTED" ? new Date(when.getTime() + (gi * 3 + ji) * 600_000) : null,
          feedback: status === "SUBMITTED" ? FEEDBACK[(gi + ji) % FEEDBACK.length] : null,
          scores: {
            create: scored.map((c, ci) => {
              const q = Math.min(1, Math.max(0, (quality[gi] ?? 0.4) + wobble(ci)));
              return { criterionId: c.id, score: Math.round(c.minScore + q * (c.maxScore - c.minScore)) };
            }),
          },
        },
      });
      n++;
    }
  }
  return n;
}

/** Halk oyları: verilen dağılıma göre, oyunun kendi takım üyeleri dışındaki doğrulanmış hesaplardan. */
export async function seedVotes(db: PrismaClient, eventId: string, shares: number[], when: Date) {
  if ((await db.publicVote.count({ where: { eventId } })) > 0) return 0;
  const games = await db.game.findMany({ where: { eventId, status: "PUBLISHED" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } });
  const voters = await db.user.findMany({
    where: { emailVerifiedAt: { not: null }, email: { endsWith: "@ogr.balikesir.edu.tr" }, teamMemberships: { none: { eventId } } },
    orderBy: { email: "asc" }, select: { id: true }, take: shares.reduce((a, b) => a + b, 0),
  });
  let i = 0;
  const data: Prisma.PublicVoteCreateManyInput[] = [];
  for (const [gi, g] of games.entries()) {
    for (let k = 0; k < (shares[gi] ?? 0) && i < voters.length; k++, i++) {
      const at = new Date(when.getTime() + i * 420_000);
      data.push({ eventId, userId: voters[i].id, gameId: g.id, createdAt: at, updatedAt: at });
    }
  }
  await db.publicVote.createMany({ data });
  return data.length;
}

/** Sonuçları kesinleştirir: nihai puan, sıra ve ödüller onaylı değerlendirmelerden hesaplanıp yazılır. */
export async function seedFinalResults(db: PrismaClient, eventId: string, organizerId: string, finalizedAt: Date, special: { gameIndex: number; note: string }) {
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId }, select: { resultsFinalizedAt: true } });
  if (event.resultsFinalizedAt) return false;
  const [criteria, categories, games, evaluations, votes] = await Promise.all([
    db.juryCriterion.findMany({ where: { eventId }, orderBy: { sortOrder: "asc" } }),
    db.awardCategory.findMany({ where: { eventId } }),
    db.game.findMany({ where: { eventId, finalSubmissionId: { not: null } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, finalSubmission: { select: { createdAt: true } } } }),
    db.juryEvaluation.findMany({ where: { eventId, status: "SUBMITTED" }, select: { gameId: true, jurorId: true, scores: { select: { criterionId: true, score: true } } } }),
    db.publicVote.groupBy({ by: ["gameId"], where: { eventId }, _count: true }),
  ]);
  if (evaluations.length === 0) return false;
  const rules = criteria.map(toRule);
  const voteCount = new Map(votes.map((v) => [v.gameId, v._count]));
  const aggregates = aggregate(rules, evaluations.map((e) => ({ gameId: e.gameId, jurorId: e.jurorId, scores: Object.fromEntries(e.scores.map((s) => [s.criterionId, s.score])) })));
  const ranking = rankGames(rules, aggregates.map((a) => ({ ...a, votes: voteCount.get(a.gameId) ?? 0, submittedAt: games.find((g) => g.id === a.gameId)!.finalSubmission!.createdAt })));

  await db.$transaction(async (tx) => {
    await tx.gameResult.createMany({
      data: ranking.map((r) => ({
        eventId, gameId: r.gameId, rank: r.rank, finalScore: new Prisma.Decimal(r.finalScore), jurorCount: r.jurorCount, voteCount: r.votes, tieBreak: r.tieBreak,
        breakdown: rules.map((c) => ({ criterionId: c.id, name: c.name, weight: c.weight, percent: r.byCriterion[c.id] ?? 0 })), createdAt: finalizedAt,
      })),
    });
    const awards: Prisma.AwardCreateManyInput[] = [];
    for (const c of categories) {
      if (c.kind === "RANKING") for (const r of ranking.filter((x) => x.rank <= c.places)) awards.push({ categoryId: c.id, gameId: r.gameId, place: r.rank, value: new Prisma.Decimal(r.finalScore) });
      if (c.kind === "CRITERION" && c.criterionId) for (const w of criterionWinners(aggregates, c.criterionId)) awards.push({ categoryId: c.id, gameId: w.gameId, place: 1, value: new Prisma.Decimal(w.value) });
      if (c.kind === "PUBLIC_VOTE") for (const w of voteWinners([...voteCount].map(([gameId, n]) => ({ gameId, votes: n })))) awards.push({ categoryId: c.id, gameId: w.gameId, place: 1, value: new Prisma.Decimal(w.value) });
      if (c.kind === "SPECIAL" && games[special.gameIndex]) awards.push({ categoryId: c.id, gameId: games[special.gameIndex].id, place: 1, note: special.note });
    }
    await tx.award.createMany({ data: awards.map((a) => ({ ...a, createdAt: finalizedAt })) });
    await tx.event.update({ where: { id: eventId }, data: { resultsFinalizedAt: finalizedAt, resultsFinalizedById: organizerId } });
  });
  return true;
}
