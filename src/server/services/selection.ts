import "server-only";
import { Prisma, type ApplicantCategory, type ApplicationStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { appUrl } from "@/lib/email";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { assertEventRole } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { fmtDate } from "@/lib/event-phase";
import { finalScore, priorityBonus, rank, suggest, weightedScore } from "@/lib/scoring";
import { sendMail } from "./mailer";
import { notify } from "./notifications";

/** Kontenjanı dolduran durumlar: davet edilmiş (onay bekleyen) ve onaylamış adaylar. */
export const SEAT_STATUSES: ApplicationStatus[] = ["ACCEPTED", "CONFIRMED"];
const DECIDABLE: ApplicationStatus[] = ["SUBMITTED", "UNDER_REVIEW", "WAITLISTED", "REJECTED", "EXPIRED", "DECLINED"];

async function loadEventRules(eventId: string) {
  const e = await db.event.findUnique({
    where: { id: eventId },
    select: {
      id: true, name: true, slug: true, quotaProgrammer: true, quotaDesigner: true, confirmDays: true,
      priorityClassYears: true, priorityClassBonus: true, priorityRejectedBonus: true,
      criteria: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!e) throw new NotFoundError("Etkinlik bulunamadı.");
  return e;
}

/** Önceki etkinliklerde reddedilmiş başvuru sayıları (öğrenci no → adet). Mevcut etkinlik hariç. */
async function previousRejections(eventId: string, studentNos: string[]) {
  if (studentNos.length === 0) return new Map<string, number>();
  const rows = await db.application.groupBy({
    by: ["studentNo"],
    where: { studentNo: { in: studentNos }, status: "REJECTED", NOT: { eventId } },
    _count: true,
  });
  return new Map(rows.map((r) => [r.studentNo, r._count]));
}

/** Bir başvurunun toplam puanını yeniden hesaplar ve saklar (sunucu tarafı sıralama için). */
export async function recomputeTotal(applicationId: string, tx: Prisma.TransactionClient | typeof db = db) {
  const app = await tx.application.findUniqueOrThrow({
    where: { id: applicationId },
    select: { id: true, eventId: true, studentNo: true, classYear: true, scores: { select: { criterionId: true, organizerId: true, score: true } } },
  });
  const e = await loadEventRules(app.eventId);
  const prev = (await previousRejections(app.eventId, [app.studentNo])).get(app.studentNo) ?? 0;
  const base = weightedScore(e.criteria.map((c) => ({ id: c.id, weight: Number(c.weight), maxScore: c.maxScore })), app.scores);
  const bonus = priorityBonus(
    { classYears: e.priorityClassYears, classBonus: Number(e.priorityClassBonus), rejectedBonus: Number(e.priorityRejectedBonus) },
    { classYear: app.classYear, previousRejections: prev },
  );
  const total = finalScore(base, bonus);
  await tx.application.update({ where: { id: app.id }, data: { totalScore: total === null ? null : new Prisma.Decimal(total) } });
  return total;
}

/**
 * Organizatörün bağımsız puanları. Her organizatör yalnızca kendi satırlarını yazar
 * (benzersiz anahtar: başvuru + kriter + organizatör); başkasının puanı değiştirilemez.
 */
export async function saveScores(user: CurrentUser, applicationId: string, scores: Record<string, number>, ip: string) {
  const app = await db.application.findUnique({ where: { id: applicationId }, select: { id: true, eventId: true, status: true } });
  if (!app) throw new NotFoundError();
  assertEventRole(user, app.eventId, ["ORGANIZER"]);
  const e = await loadEventRules(app.eventId);

  const rows = e.criteria.flatMap((c) => {
    const v = scores[c.id];
    if (v === undefined || Number.isNaN(v)) return [];
    if (!Number.isInteger(v) || v < 0 || v > c.maxScore) throw new AppError(`"${c.name}" puanı 0 ile ${c.maxScore} arasında tam sayı olmalı.`);
    return [{ criterionId: c.id, score: v }];
  });
  if (rows.length === 0) throw new AppError("En az bir kriter için puan girin.");

  await db.$transaction(async (tx) => {
    for (const r of rows) {
      await tx.applicationScore.upsert({
        where: { applicationId_criterionId_organizerId: { applicationId, criterionId: r.criterionId, organizerId: user.id } },
        update: { score: r.score },
        create: { applicationId, criterionId: r.criterionId, organizerId: user.id, score: r.score },
      });
    }
    if (app.status === "SUBMITTED") await tx.application.update({ where: { id: applicationId }, data: { status: "UNDER_REVIEW" } });
    await audit({ actorId: user.id, action: "application.score", entity: "Application", entityId: applicationId, ip }, tx);
  });
  return recomputeTotal(applicationId);
}

export async function addNote(user: CurrentUser, applicationId: string, body: string) {
  const app = await db.application.findUnique({ where: { id: applicationId }, select: { eventId: true } });
  if (!app) throw new NotFoundError();
  assertEventRole(user, app.eventId, ["ORGANIZER"]);
  await db.applicationNote.create({ data: { applicationId, authorId: user.id, body } });
}

/** Seçim ekranı verisi: kategori bazında sıralı liste, öneri ve kontenjan durumu. */
export async function getSelectionBoard(user: CurrentUser, eventId: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  await expireInvitations(eventId);
  const e = await loadEventRules(eventId);
  const apps = await db.application.findMany({
    where: { eventId, status: { not: "WITHDRAWN" } },
    select: {
      id: true, fullName: true, studentNo: true, classYear: true, gpa: true, category: true, status: true, createdAt: true,
      totalScore: true, manualOverride: true, decisionReason: true, confirmDeadline: true,
      department: { select: { name: true } },
      scores: { select: { organizerId: true } },
    },
  });
  const prev = await previousRejections(eventId, apps.map((a) => a.studentNo));

  const build = (category: ApplicantCategory, quota: number) => {
    const list = apps.filter((a) => a.category === category);
    const seated = list.filter((a) => SEAT_STATUSES.includes(a.status)).length;
    // Öneri yalnızca henüz karar verilmemiş adaylar arasında, kalan kontenjana göre yapılır.
    const open = rank(
      list
        .filter((a) => ["SUBMITTED", "UNDER_REVIEW", "WAITLISTED"].includes(a.status))
        .map((a) => ({ ...a, total: a.totalScore === null ? null : Number(a.totalScore), gpa: Number(a.gpa) })),
    );
    const suggestion = suggest(open, Math.max(0, quota - seated));
    const ranked = rank(list.map((a) => ({ ...a, total: a.totalScore === null ? null : Number(a.totalScore), gpa: Number(a.gpa) })));
    return {
      category, quota, seated, free: Math.max(0, quota - seated),
      rows: ranked.map((a, i) => ({
        id: a.id, rank: i + 1, fullName: a.fullName, studentNo: a.studentNo, classYear: a.classYear, gpa: a.gpa, department: a.department.name,
        total: a.total, status: a.status, manualOverride: a.manualOverride, decisionReason: a.decisionReason, confirmDeadline: a.confirmDeadline,
        reviewers: new Set(a.scores.map((s) => s.organizerId)).size,
        priorityClass: e.priorityClassYears.includes(a.classYear),
        previousRejections: prev.get(a.studentNo) ?? 0,
        suggestion: suggestion.get(a.id) ?? null,
      })),
    };
  };
  return { event: e, boards: [build("PROGRAMMER", e.quotaProgrammer), build("DESIGNER", e.quotaDesigner)] };
}

export type Decision = "ACCEPT" | "WAITLIST" | "REJECT";

/**
 * Karar verme.
 * KABUL kritik bölümdür: etkinlik satırı `FOR UPDATE` ile kilitlenir, kontenjan kilit altında
 * sayılır. Son kontenjan için iki organizatör aynı anda "kabul" dese bile ikincisi kilidi
 * bekler, sayımı güncel görür ve reddedilir (kabul testi 02).
 * E-posta transaction dışında kuyruğa yazılır; gönderim hatası kabul kaydını bozmaz (kabul testi 04).
 */
export async function decide(user: CurrentUser, applicationId: string, decision: Decision, reason: string | undefined, ip: string) {
  const target = await db.application.findUnique({ where: { id: applicationId }, select: { eventId: true } });
  if (!target) throw new NotFoundError();
  assertEventRole(user, target.eventId, ["ORGANIZER"]);
  if (decision === "REJECT" && !reason) throw new AppError("Ret kararı için gerekçe yazmalısınız.");

  const result = await db.$transaction(async (tx) => {
    // Etkinlik satırını kilitle: aynı etkinlikteki kararlar sıraya girer.
    await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${target.eventId} FOR UPDATE`;
    const app = await tx.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: { id: true, status: true, category: true, eventId: true, userId: true, fullName: true, email: true, user: { select: { firstName: true } } },
    });
    if (!DECIDABLE.includes(app.status)) throw new AppError("Bu başvuru için karar artık değiştirilemez.");
    const event = await tx.event.findUniqueOrThrow({
      where: { id: app.eventId },
      select: { name: true, slug: true, quotaProgrammer: true, quotaDesigner: true, confirmDays: true },
    });

    let confirmDeadline: Date | null = null;
    if (decision === "ACCEPT") {
      const quota = app.category === "PROGRAMMER" ? event.quotaProgrammer : event.quotaDesigner;
      const seated = await tx.application.count({ where: { eventId: app.eventId, category: app.category, status: { in: SEAT_STATUSES } } });
      if (seated >= quota) throw new AppError("Bu kategoride kontenjan dolu. Önce bir yer açılmalı veya kontenjan artırılmalı.");
      confirmDeadline = new Date(Date.now() + event.confirmDays * 24 * 60 * 60 * 1000);
    }

    const status: ApplicationStatus = decision === "ACCEPT" ? "ACCEPTED" : decision === "WAITLIST" ? "WAITLISTED" : "REJECTED";
    await tx.application.update({
      where: { id: app.id },
      data: {
        status, confirmDeadline, respondedAt: null,
        decisionReason: reason ?? null, manualOverride: !!reason,
        decidedById: user.id, decidedAt: new Date(),
      },
    });
    await audit(
      { actorId: user.id, action: `application.${decision.toLowerCase()}`, entity: "Application", entityId: app.id, ip, meta: { from: app.status, reason: reason ?? null } },
      tx,
    );
    return { app, event, status, confirmDeadline };
  });

  const { app, event, status, confirmDeadline } = result;
  const vars = { ad: app.user.firstName, etkinlik: event.name, son_tarih: fmtDate(confirmDeadline, true), link: appUrl("/panel") };
  const key = status === "ACCEPTED" ? "application_accepted" : status === "WAITLISTED" ? "application_waitlisted" : "application_rejected";
  await sendMail(key, { to: app.email, eventId: app.eventId, vars });
  await notify({
    userIds: [app.userId], eventId: app.eventId, kind: "application", href: "/panel",
    title: `${event.name}: başvuru sonucun belli oldu`,
    body: status === "ACCEPTED" ? `Kabul edildin! ${fmtDate(confirmDeadline, true)} tarihine kadar katılımını onayla.` : status === "WAITLISTED" ? "Yedek listeye alındın." : "Başvurun bu dönem kabul edilemedi.",
  });
  return status;
}

/** Sıralamaya göre toplu uygulama: önerilen asiller kabul, önerilen yedekler yedek. */
export async function applySuggestions(user: CurrentUser, eventId: string, ip: string) {
  const { boards } = await getSelectionBoard(user, eventId);
  let accepted = 0, waitlisted = 0;
  for (const b of boards) {
    for (const row of b.rows) {
      if (!["SUBMITTED", "UNDER_REVIEW"].includes(row.status)) continue;
      if (row.suggestion === "PRIMARY") {
        await decide(user, row.id, "ACCEPT", undefined, ip);
        accepted++;
      } else if (row.suggestion === "RESERVE") {
        await decide(user, row.id, "WAITLIST", undefined, ip);
        waitlisted++;
      }
    }
  }
  return { accepted, waitlisted };
}

/** Onay süresi dolan davetleri EXPIRED yapar (seçim ekranı ve panel açılışında tembel çalışır). */
export async function expireInvitations(eventId?: string) {
  const res = await db.application.updateMany({
    where: { status: "ACCEPTED", confirmDeadline: { lt: new Date() }, ...(eventId ? { eventId } : {}) },
    data: { status: "EXPIRED" },
  });
  return res.count;
}

/** Boş kontenjan için sıradaki (en yüksek puanlı) yedek adayı davet eder. */
export async function inviteNextReserve(user: CurrentUser, eventId: string, category: ApplicantCategory, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const next = await db.application.findFirst({
    where: { eventId, category, status: "WAITLISTED" },
    orderBy: [{ totalScore: { sort: "desc", nulls: "last" } }, { gpa: "desc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  if (!next) throw new AppError("Yedek listede davet edilecek aday yok.");
  await decide(user, next.id, "ACCEPT", undefined, ip);
  return next.id;
}

/**
 * Katılımcının daveti yanıtlaması. Yalnızca başvuru sahibi, yalnızca süresi içinde.
 * Koşullu güncelleme (status = ACCEPTED) ile çift tıklama/yarış durumunda tek yanıt geçerli olur.
 */
export async function respondInvitation(user: CurrentUser, applicationId: string, accept: boolean, ip: string) {
  const app = await db.application.findUnique({
    where: { id: applicationId },
    select: { id: true, userId: true, eventId: true, status: true, confirmDeadline: true },
  });
  if (!app || app.userId !== user.id) throw new ForbiddenError();
  if (app.status !== "ACCEPTED") throw new AppError("Yanıt bekleyen bir davetiniz yok.");
  if (app.confirmDeadline && app.confirmDeadline < new Date()) {
    await expireInvitations(app.eventId);
    throw new AppError("Onay süresi dolduğu için davet geçersiz oldu.");
  }

  await db.$transaction(async (tx) => {
    const res = await tx.application.updateMany({
      where: { id: app.id, status: "ACCEPTED" },
      data: { status: accept ? "CONFIRMED" : "DECLINED", respondedAt: new Date() },
    });
    if (res.count !== 1) throw new AppError("Davet zaten yanıtlanmış.");
    if (accept) {
      await tx.eventMember.upsert({
        where: { eventId_userId_role: { eventId: app.eventId, userId: user.id, role: "PARTICIPANT" } },
        update: {},
        create: { eventId: app.eventId, userId: user.id, role: "PARTICIPANT", isPublic: false },
      });
    }
    await audit({ actorId: user.id, action: accept ? "invitation.confirm" : "invitation.decline", entity: "Application", entityId: app.id, ip }, tx);
  });
}
