import "server-only";
import { Prisma, type AttendanceStatus, type MaterialKind, type TrainerRole } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { assertEventRole, hasEventRole } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { randomToken } from "@/lib/crypto";
import { appUrl } from "@/lib/email";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { fmtDate } from "@/lib/event-phase";
import { absenceLevel, arrivalStatus, attendanceRate, earningAmount, missedCount, resolveRate, verifyQrCode, type AttStatus } from "@/lib/training-rules";
import { sendMailMany } from "./mailer";
import { notify } from "./notifications";

// ─────────────────────────── Yetki ───────────────────────────

export type TrainingAccess = { organizer: boolean; trainer: boolean; participant: boolean };

/**
 * Eğitime erişim düzeyi. organizer: etkinliğin organizatörü; trainer: bu eğitime atanmış
 * eğitmen/yardımcı; participant: katılımı onaylanmış katılımcı. Hiçbiri değilse erişim yok.
 */
export async function trainingAccess(user: CurrentUser, training: { id: string; eventId: string }): Promise<TrainingAccess> {
  const organizer = hasEventRole(user, training.eventId, ["ORGANIZER"]);
  const trainer = !!(await db.trainingInstructor.findUnique({ where: { trainingId_userId: { trainingId: training.id, userId: user.id } }, select: { id: true } }));
  const participant = user.memberships.some((m) => m.eventId === training.eventId && m.role === "PARTICIPANT");
  return { organizer, trainer, participant };
}

async function loadTraining(id: string) {
  const t = await db.training.findUnique({ where: { id } });
  if (!t) throw new NotFoundError("Eğitim bulunamadı.");
  return t;
}
async function requireManage(user: CurrentUser, id: string, organizerOnly = false) {
  const t = await loadTraining(id);
  const a = await trainingAccess(user, t);
  if (!(a.organizer || (!organizerOnly && a.trainer))) throw new ForbiddenError();
  return { t, a };
}

/** Kullanıcının görebildiği etkinlikler (herhangi bir rolü olan) — eğitim takvimi için. */
export function eventsWithRole(user: CurrentUser) {
  return db.event.findMany({
    where: user.isSystemAdmin ? {} : { id: { in: [...new Set(user.memberships.map((m) => m.eventId))] } },
    select: { id: true, name: true },
    orderBy: { applicationStart: "desc" },
  });
}

// ─────────────────────────── Eğitim planlama ───────────────────────────

export type TrainingInput = { title: string; description?: string; location: string; startsAt: Date; plannedMinutes: number };

export async function createTraining(user: CurrentUser, eventId: string, input: TrainingInput, ip: string) {
  if (!hasEventRole(user, eventId, ["ORGANIZER"])) throw new ForbiddenError();
  const t = await db.training.create({ data: { ...input, description: input.description ?? null, eventId, qrSecret: randomToken(32) } });
  await audit({ actorId: user.id, action: "training.create", entity: "Training", entityId: t.id, ip });
  return t;
}

export async function updateTraining(user: CurrentUser, id: string, input: TrainingInput, ip: string) {
  const { t } = await requireManage(user, id, true);
  await db.training.update({ where: { id }, data: { ...input, description: input.description ?? null } });
  await audit({ actorId: user.id, action: "training.update", entity: "Training", entityId: id, ip });

  // Program değişikliği bildirimi: zaman veya konum değiştiyse katılımcılar ve eğitmenler bilgilendirilir.
  if (t.startsAt.getTime() !== input.startsAt.getTime() || t.location !== input.location) {
    const people = await db.user.findMany({
      where: {
        isActive: true,
        OR: [{ memberships: { some: { eventId: t.eventId, role: "PARTICIPANT" } } }, { trainingRoles: { some: { trainingId: id } } }],
      },
      select: { id: true, email: true, firstName: true },
    });
    await notify({ userIds: people.map((p) => p.id), eventId: t.eventId, kind: "training", title: `Program değişikliği: ${input.title}`, body: `${fmtDate(input.startsAt, true)} · ${input.location}`, href: `/panel/egitimler/${id}` });
    await sendMailMany("training_changed", t.eventId, people.map((p) => ({
      to: p.email, vars: { ad: p.firstName, egitim: input.title, zaman: fmtDate(input.startsAt, true), konum: input.location, link: appUrl(`/panel/egitimler/${id}`) },
    })));
  }
}

export async function deleteTraining(user: CurrentUser, id: string, ip: string) {
  const { t } = await requireManage(user, id, true);
  if (t.durationApprovedAt) throw new AppError("Süresi onaylanmış (hakedişi oluşmuş) eğitim silinemez.");
  await db.training.delete({ where: { id } });
  await audit({ actorId: user.id, action: "training.delete", entity: "Training", entityId: id, ip, meta: { title: t.title } });
}

/** Eğitmen/yardımcı atama. Kişi etkinlikte ilgili role sahip olmalıdır. */
export async function assignInstructor(user: CurrentUser, id: string, input: { userId: string; role: TrainerRole; hourlyRate: number | null }, ip: string) {
  const { t } = await requireManage(user, id, true);
  const member = await db.eventMember.findFirst({ where: { eventId: t.eventId, userId: input.userId, role: input.role } });
  if (!member) throw new AppError("Bu kişi etkinlikte seçilen role sahip değil. Önce etkinlik ekibine ekleyin.");
  await db.trainingInstructor.upsert({
    where: { trainingId_userId: { trainingId: id, userId: input.userId } },
    update: { role: input.role, hourlyRate: input.hourlyRate === null ? null : new Prisma.Decimal(input.hourlyRate) },
    create: { trainingId: id, userId: input.userId, role: input.role, hourlyRate: input.hourlyRate === null ? null : new Prisma.Decimal(input.hourlyRate) },
  });
  await audit({ actorId: user.id, action: "training.assign", entity: "Training", entityId: id, ip, meta: { userId: input.userId, role: input.role } });
}

export async function unassignInstructor(user: CurrentUser, id: string, assignmentId: string, ip: string) {
  await requireManage(user, id, true);
  const a = await db.trainingInstructor.findUnique({ where: { id: assignmentId } });
  if (!a || a.trainingId !== id) throw new AppError("Atama bulunamadı.");
  if (await db.earning.findUnique({ where: { trainingId_userId: { trainingId: id, userId: a.userId } } })) {
    throw new AppError("Bu kişinin bu eğitim için hakedişi oluşmuş; atama kaldırılamaz.");
  }
  await db.trainingInstructor.delete({ where: { id: assignmentId } });
  await audit({ actorId: user.id, action: "training.unassign", entity: "Training", entityId: id, ip, meta: { userId: a.userId } });
}

// ─────────────────────────── Materyal, soru-cevap, değerlendirme ───────────────────────────

export async function addMaterial(user: CurrentUser, id: string, input: { kind: MaterialKind; title: string; url?: string; body?: string }) {
  await requireManage(user, id);
  if (!input.url && !input.body) throw new AppError("Bağlantı ya da not metni girin.");
  await db.trainingMaterial.create({ data: { trainingId: id, authorId: user.id, kind: input.kind, title: input.title, url: input.url ?? null, body: input.body ?? null } });
}

export async function removeMaterial(user: CurrentUser, id: string, materialId: string) {
  const { a } = await requireManage(user, id);
  const m = await db.trainingMaterial.findUnique({ where: { id: materialId } });
  if (!m || m.trainingId !== id) throw new AppError("Materyal bulunamadı.");
  if (!a.organizer && m.authorId !== user.id) throw new ForbiddenError("Yalnızca kendi eklediğiniz materyali silebilirsiniz.");
  await db.trainingMaterial.delete({ where: { id: materialId } });
}

export async function askQuestion(user: CurrentUser, id: string, body: string) {
  const t = await loadTraining(id);
  const a = await trainingAccess(user, t);
  if (!a.participant) throw new ForbiddenError("Yalnızca katılımcılar soru sorabilir.");
  await db.trainingQuestion.create({ data: { trainingId: id, authorId: user.id, body } });
}

export async function answerQuestion(user: CurrentUser, id: string, questionId: string, answer: string) {
  await requireManage(user, id);
  const q = await db.trainingQuestion.findUnique({ where: { id: questionId } });
  if (!q || q.trainingId !== id) throw new AppError("Soru bulunamadı.");
  await db.trainingQuestion.update({ where: { id: questionId }, data: { answer, answeredById: user.id, answeredAt: new Date() } });
}

export async function rateTraining(user: CurrentUser, id: string, rating: number, comment?: string) {
  const t = await loadTraining(id);
  const a = await trainingAccess(user, t);
  if (!a.participant) throw new ForbiddenError("Yalnızca katılımcılar değerlendirme yapabilir.");
  if (t.startsAt > new Date()) throw new AppError("Eğitim başlamadan değerlendirme yapılamaz.");
  await db.trainingRating.upsert({
    where: { trainingId_userId: { trainingId: id, userId: user.id } },
    update: { rating, comment: comment ?? null },
    create: { trainingId: id, userId: user.id, rating, comment: comment ?? null },
  });
}

// ─────────────────────────── Süre ve hakediş ───────────────────────────

/** Gerçekleşen süreyi eğitmen veya organizatör girer; onaylandıktan sonra buradan değiştirilemez. */
export async function reportDuration(user: CurrentUser, id: string, minutes: number, ip: string) {
  const { t } = await requireManage(user, id);
  if (t.durationApprovedAt) throw new AppError("Süre onaylandı. Değişiklik için hakediş düzeltmesi yapılmalı.");
  await db.training.update({ where: { id }, data: { actualMinutes: minutes } });
  await audit({ actorId: user.id, action: "training.duration_report", entity: "Training", entityId: id, ip, meta: { minutes } });
}

/**
 * Organizatör gerçekleşen süreyi onaylar; atanmış herkes için hakediş otomatik oluşur.
 * Saat ücreti o anki tarifeden KOPYALANIR: tarife sonradan değişse de bu hakediş değişmez (kabul testi 16).
 */
export async function approveDuration(user: CurrentUser, id: string, ip: string) {
  const { t } = await requireManage(user, id, true);
  if (t.actualMinutes === null) throw new AppError("Önce gerçekleşen süre girilmeli.");
  if (t.durationApprovedAt) throw new AppError("Süre zaten onaylanmış.");

  const assignments = await db.trainingInstructor.findMany({ where: { trainingId: id } });
  if (assignments.length === 0) throw new AppError("Bu eğitime atanmış eğitmen yok.");
  const rates = await db.feeRate.findMany({ where: { eventId: t.eventId } });

  await db.$transaction(async (tx) => {
    // Koşullu güncelleme: iki organizatör aynı anda onaylasa da hakedişler bir kez oluşur.
    const res = await tx.training.updateMany({ where: { id, durationApprovedAt: null }, data: { durationApprovedAt: new Date(), durationApprovedById: user.id } });
    if (res.count !== 1) throw new AppError("Süre zaten onaylanmış.");
    for (const a of assignments) {
      const rate = resolveRate({
        trainingRate: a.hourlyRate === null ? null : Number(a.hourlyRate),
        personRate: numOrNull(rates.find((r) => r.userId === a.userId && r.role === a.role)?.hourlyRate),
        roleRate: numOrNull(rates.find((r) => r.userId === null && r.role === a.role)?.hourlyRate),
      });
      await tx.earning.create({
        data: {
          trainingId: id, userId: a.userId, role: a.role, minutes: t.actualMinutes!,
          hourlyRate: new Prisma.Decimal(rate), amount: new Prisma.Decimal(earningAmount(t.actualMinutes!, rate)),
        },
      });
    }
    await audit({ actorId: user.id, action: "training.duration_approve", entity: "Training", entityId: id, ip, meta: { minutes: t.actualMinutes } }, tx);
  });
}
const numOrNull = (d: Prisma.Decimal | null | undefined) => (d === null || d === undefined ? null : Number(d));

export async function saveRate(user: CurrentUser, eventId: string, input: { userId: string | null; role: TrainerRole; hourlyRate: number }, ip: string) {
  if (!hasEventRole(user, eventId, ["ORGANIZER"])) throw new ForbiddenError();
  if (input.userId && !(await db.eventMember.findFirst({ where: { eventId, userId: input.userId, role: input.role } }))) {
    throw new AppError("Bu kişi etkinlikte seçilen role sahip değil.");
  }
  const existing = await db.feeRate.findFirst({ where: { eventId, userId: input.userId, role: input.role } });
  if (existing) await db.feeRate.update({ where: { id: existing.id }, data: { hourlyRate: new Prisma.Decimal(input.hourlyRate) } });
  else await db.feeRate.create({ data: { eventId, userId: input.userId, role: input.role, hourlyRate: new Prisma.Decimal(input.hourlyRate) } });
  // Ücret verisi hassastır; değişiklik denetim kaydına yazılır.
  await audit({ actorId: user.id, action: "fee.rate_set", entity: "Event", entityId: eventId, ip, meta: { userId: input.userId, role: input.role, hourlyRate: input.hourlyRate } });
}

async function loadEarningForOrganizer(user: CurrentUser, earningId: string) {
  const e = await db.earning.findUnique({ where: { id: earningId }, include: { training: { select: { eventId: true } } } });
  if (!e || !hasEventRole(user, e.training.eventId, ["ORGANIZER"])) throw new NotFoundError("Hakediş bulunamadı.");
  return e;
}

/** Durum geçişi: ödeme bekliyor → onaylandı → ödendi. Geri dönüş yok; ödeme tarihi ve açıklaması kaydedilir. */
export async function advanceEarning(user: CurrentUser, earningId: string, to: "APPROVED" | "PAID", note: string | undefined, paidAt: Date | null, ip: string) {
  const e = await loadEarningForOrganizer(user, earningId);
  const from = to === "APPROVED" ? "PENDING" : "APPROVED";
  const res = await db.earning.updateMany({
    where: { id: earningId, status: from },
    data: to === "APPROVED" ? { status: "APPROVED", approvedAt: new Date() } : { status: "PAID", paidAt: paidAt ?? new Date(), paymentNote: note ?? null },
  });
  if (res.count !== 1) throw new AppError(to === "PAID" ? "Yalnızca onaylanmış hakediş ödenebilir." : "Bu hakediş zaten onaylanmış.");
  await audit({ actorId: user.id, action: `earning.${to.toLowerCase()}`, entity: "Earning", entityId: e.id, ip, meta: { amount: Number(e.amount) } });
}

/** Süre düzeltmesi: gerekçe zorunlu, eski/yeni değerler kayıt altına alınır; ödenmiş hakediş düzeltilemez (kabul testi 17). */
export async function adjustEarning(user: CurrentUser, earningId: string, minutes: number, reason: string, ip: string) {
  const e = await loadEarningForOrganizer(user, earningId);
  if (e.status === "PAID") throw new AppError("Ödenmiş hakediş düzeltilemez.");
  if (minutes === e.minutes) throw new AppError("Yeni süre mevcut süreyle aynı.");
  const newAmount = earningAmount(minutes, Number(e.hourlyRate)); // ücret, onay anındaki kopyadan
  await db.$transaction(async (tx) => {
    await tx.earningAdjustment.create({
      data: { earningId, actorId: user.id, oldMinutes: e.minutes, newMinutes: minutes, oldAmount: e.amount, newAmount: new Prisma.Decimal(newAmount), reason },
    });
    await tx.earning.update({ where: { id: earningId }, data: { minutes, amount: new Prisma.Decimal(newAmount) } });
    await audit({ actorId: user.id, action: "earning.adjust", entity: "Earning", entityId: earningId, ip, meta: { from: e.minutes, to: minutes, reason } }, tx);
  });
}

/**
 * Hakediş listesi. Organizatör etkinliğin tümünü görür; diğer herkes YALNIZCA kendi hakedişini
 * (filtre sorguya gömülüdür — başka kişinin ücreti okunamaz, kabul testi 18).
 */
export async function listEarnings(user: CurrentUser, eventId: string) {
  const organizer = hasEventRole(user, eventId, ["ORGANIZER"]);
  const rows = await db.earning.findMany({
    where: { training: { eventId }, ...(organizer ? {} : { userId: user.id }) },
    orderBy: [{ training: { startsAt: "asc" } }],
    include: {
      user: { select: { firstName: true, lastName: true } },
      training: { select: { id: true, title: true, startsAt: true } },
      adjustments: { orderBy: { createdAt: "desc" } },
    },
  });
  return { organizer, rows };
}

// ─────────────────────────── Yoklama ───────────────────────────

export function participantsOf(eventId: string) {
  return db.user.findMany({
    where: { memberships: { some: { eventId, role: "PARTICIPANT" } } },
    select: { id: true, firstName: true, lastName: true, studentNo: true },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
}

/** Manuel yoklama. Mevcut kaydı değiştirmek gerekçe ister ve değişiklik geçmişine yazılır. */
export async function markAttendance(user: CurrentUser, id: string, entries: { userId: string; status: AttendanceStatus }[], reason: string | undefined, ip: string) {
  const { t } = await requireManage(user, id);
  const valid = new Set((await participantsOf(t.eventId)).map((p) => p.id));
  const existing = new Map((await db.attendanceRecord.findMany({ where: { trainingId: id } })).map((r) => [r.userId, r]));
  const changes = entries.filter((e) => valid.has(e.userId) && existing.get(e.userId)?.status !== e.status);
  if (changes.some((c) => existing.has(c.userId)) && !reason) throw new AppError("Mevcut yoklama kaydını değiştirmek için gerekçe yazmalısınız.");

  await db.$transaction(async (tx) => {
    for (const c of changes) {
      const old = existing.get(c.userId);
      const rec = old
        ? await tx.attendanceRecord.update({ where: { id: old.id }, data: { status: c.status, markedById: user.id } })
        : await tx.attendanceRecord.create({ data: { trainingId: id, userId: c.userId, status: c.status, method: "manual", markedById: user.id } });
      await tx.attendanceChange.create({ data: { recordId: rec.id, actorId: user.id, oldStatus: old?.status ?? null, newStatus: c.status, reason: old ? reason : null } });
    }
    if (changes.length) await audit({ actorId: user.id, action: "attendance.mark", entity: "Training", entityId: id, ip, meta: { count: changes.length } }, tx);
  });
  return changes.length;
}

export async function openQr(user: CurrentUser, id: string, minutes: number, ip: string) {
  await requireManage(user, id);
  await db.training.update({ where: { id }, data: { qrOpenUntil: minutes > 0 ? new Date(Date.now() + minutes * 60_000) : null } });
  await audit({ actorId: user.id, action: minutes > 0 ? "attendance.qr_open" : "attendance.qr_close", entity: "Training", entityId: id, ip });
}

/**
 * QR ile yoklama. Kod süreli ve tek oturuma özeldir; süresi dolmuş kod ve kapalı oturum reddedilir.
 * Mükerrer kayıt benzersiz indeksle engellenir (aynı anda iki istek gelse bile biri P2002 alır).
 */
export async function checkInWithQr(user: CurrentUser, id: string, code: string, ip: string) {
  const t = await loadTraining(id);
  const a = await trainingAccess(user, t);
  if (!a.participant) throw new ForbiddenError("Bu etkinliğin katılımcısı değilsiniz.");
  if (!t.qrOpenUntil || t.qrOpenUntil < new Date()) throw new AppError("QR yoklama şu an açık değil.");
  if (!verifyQrCode(t.qrSecret, t.id, code)) throw new AppError("QR kodun süresi dolmuş. Ekrandaki güncel kodu tekrar okut.");
  const e = await db.event.findUniqueOrThrow({ where: { id: t.eventId }, select: { lateAfterMinutes: true } });
  const status = arrivalStatus(t.startsAt, new Date(), e.lateAfterMinutes);
  try {
    await db.$transaction(async (tx) => {
      const rec = await tx.attendanceRecord.create({ data: { trainingId: id, userId: user.id, status, method: "qr" } });
      await tx.attendanceChange.create({ data: { recordId: rec.id, actorId: user.id, newStatus: status } });
      await audit({ actorId: user.id, action: "attendance.qr_checkin", entity: "Training", entityId: id, ip }, tx);
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new AppError("Bu eğitim için yoklaman zaten alınmış.");
    throw err;
  }
  return status;
}

/** Katılımcıların devam özeti. Sayılan oturumlar: başlamış veya yoklaması alınmış eğitimler. */
export async function attendanceSummary(eventId: string, onlyUserId?: string) {
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId }, select: { attendanceThreshold: true, lateCountsAsPresent: true } });
  const sessions = await db.training.findMany({
    where: { eventId, OR: [{ startsAt: { lte: new Date() } }, { attendance: { some: {} } }] },
    select: { id: true },
  });
  const ids = sessions.map((s) => s.id);
  const records = await db.attendanceRecord.findMany({
    where: { trainingId: { in: ids }, ...(onlyUserId ? { userId: onlyUserId } : {}) },
    select: { userId: true, status: true },
  });
  const people = (await participantsOf(eventId)).filter((p) => !onlyUserId || p.id === onlyUserId);
  return {
    threshold: event.attendanceThreshold, sessions: ids.length,
    rows: people.map((p) => {
      const mine = records.filter((r) => r.userId === p.id).map((r) => r.status as AttStatus);
      const rate = attendanceRate(ids.length, mine, event.lateCountsAsPresent);
      return {
        ...p, rate, ok: rate >= event.attendanceThreshold,
        present: mine.filter((s) => s === "PRESENT").length, late: mine.filter((s) => s === "LATE").length,
        excused: mine.filter((s) => s === "EXCUSED").length, absent: ids.length - mine.filter((s) => s !== "ABSENT").length,
      };
    }),
  };
}

// ─────────────────────────── Devamsızlık uyarıları ───────────────────────────

/** Eğitim bittikten bu kadar sonra oturum "tamamlandı" sayılır (yoklamanın girilmesi için pay). */
const ATTENDANCE_GRACE_MS = 30 * 60_000;

/**
 * Devam oranı koşulun altına düşen ("below") ya da bir devamsızlık daha yaparsa düşecek olan ("risk")
 * katılımcıları uyarır: uygulama içi bildirim + e-posta. Aynı kişi aynı devamsızlık sayısı için bir kez
 * uyarılır (bildirimin tekil anahtarı), bu yüzden görev tekrar tekrar çalışsa da mükerrer uyarı gitmez.
 */
export async function runAbsenceWarnings(now = new Date(), onlyEventId?: string) {
  const events = await db.event.findMany({
    where: { status: "PUBLISHED", trainings: { some: {} }, ...(onlyEventId ? { id: onlyEventId } : {}) },
    select: { id: true, name: true, attendanceThreshold: true, lateCountsAsPresent: true, trainings: { select: { id: true, startsAt: true, plannedMinutes: true } } },
  });
  let sent = 0;
  for (const e of events) {
    const held = e.trainings.filter((t) => t.startsAt.getTime() + t.plannedMinutes * 60_000 + ATTENDANCE_GRACE_MS <= now.getTime()).map((t) => t.id);
    if (held.length === 0) continue;
    const [people, records] = await Promise.all([
      db.user.findMany({ where: { isActive: true, memberships: { some: { eventId: e.id, role: "PARTICIPANT" } } }, select: { id: true, email: true, firstName: true } }),
      db.attendanceRecord.findMany({ where: { trainingId: { in: held } }, select: { userId: true, status: true } }),
    ]);
    for (const level of ["below", "risk"] as const) {
      const groups = new Map<number, typeof people>();
      const rates = new Map<string, number>();
      for (const p of people) {
        const statuses = records.filter((r) => r.userId === p.id).map((r) => r.status as AttStatus);
        if (absenceLevel({ held: held.length, planned: e.trainings.length, statuses, threshold: e.attendanceThreshold, lateCountsAsPresent: e.lateCountsAsPresent }) !== level) continue;
        const missed = missedCount(held.length, statuses, e.lateCountsAsPresent);
        groups.set(missed, [...(groups.get(missed) ?? []), p]);
        rates.set(p.id, attendanceRate(held.length, statuses, e.lateCountsAsPresent));
      }
      const summary = level === "below"
        ? `Devam oranın katılım belgesi için gereken %${e.attendanceThreshold} oranının altına düştü.`
        : `Bir eğitimi daha kaçırırsan devam oranın gereken %${e.attendanceThreshold} oranının altına düşecek.`;
      for (const [missed, group] of groups) {
        const fresh = new Set(await notify({
          userIds: group.map((p) => p.id), eventId: e.id, kind: "attendance", href: "/panel/egitimler",
          title: level === "below" ? `${e.name}: devam koşulunun altındasın` : `${e.name}: devamsızlık sınırındasın`,
          body: summary, dedupeKey: `absence:${e.id}:${level}:${missed}`,
        }));
        const targets = group.filter((p) => fresh.has(p.id));
        await sendMailMany("attendance_warning", e.id, targets.map((p) => ({
          to: p.email, vars: { ad: p.firstName, etkinlik: e.name, oran: String(rates.get(p.id)), esik: String(e.attendanceThreshold), durum: summary, link: appUrl("/panel/egitimler") },
        })));
        sent += targets.length;
      }
    }
  }
  return sent;
}

/** Organizatörün panelden elle tetiklemesi. */
export async function sendAbsenceWarnings(user: CurrentUser, eventId: string, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const n = await runAbsenceWarnings(new Date(), eventId);
  await audit({ actorId: user.id, action: "attendance.warn", entity: "Event", entityId: eventId, ip, meta: { sent: n } });
  return n;
}
