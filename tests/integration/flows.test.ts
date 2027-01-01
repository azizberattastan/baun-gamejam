/**
 * Kritik kabul senaryoları — servis katmanı gerçek veritabanına karşı.
 * Her çalıştırmada kendi sentetik verisini oluşturur ve sonunda temizler.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma, PrismaClient, type EventRole } from "@prisma/client";
import type { CurrentUser } from "@/lib/auth/session";
import { db as appDb } from "@/lib/db";
import { qrCode } from "@/lib/training-rules";
import { saveCriteria, saveTheme } from "@/server/services/event-admin";
import { revealedJamTheme } from "@/server/services/events";
import { decide, recomputeTotal, respondInvitation, saveScores } from "@/server/services/selection";
import {
  adjustEarning, advanceEarning, approveDuration, assignInstructor, checkInWithQr, createTraining, listEarnings,
  markAttendance, openQr, reportDuration, saveRate,
} from "@/server/services/training";

const db = new PrismaClient();
const RUN = `it${Date.now()}`;
const IP = "127.0.0.1";
const DAY = 86_400_000;

type Ctx = { users: Record<string, CurrentUser>; eventId: string; oldEventId: string; apps: Record<string, string>; criteria: string[] };
const ctx = {} as Ctx;

async function makeUser(key: string, extra: Partial<{ studentNo: string }> = {}) {
  const u = await db.user.create({
    data: { email: `${RUN}.${key}@ogr.balikesir.edu.tr`, firstName: key, lastName: "Test", passwordHash: "x", emailVerifiedAt: new Date(), ...extra },
  });
  return u.id;
}
/** Servislerin beklediği oturum kullanıcısı; roller her seferinde veritabanından okunur. */
async function asUser(id: string): Promise<CurrentUser> {
  const u = await db.user.findUniqueOrThrow({
    where: { id },
    select: {
      id: true, email: true, firstName: true, lastName: true, phone: true, studentNo: true, isSystemAdmin: true, isActive: true,
      mustChangePassword: true, emailVerifiedAt: true, memberships: { select: { eventId: true, role: true } },
    },
  });
  return u;
}
async function makeEvent(slug: string, data: Partial<Prisma.EventUncheckedCreateInput> = {}) {
  const e = await db.event.create({
    data: {
      slug: `${RUN}-${slug}`, name: `Test ${slug}`, year: 2030, description: "entegrasyon testi", location: "Lab", contactEmail: "t@example.com",
      status: "PUBLISHED", applicationStart: new Date(Date.now() - DAY), applicationEnd: new Date(Date.now() + DAY),
      quotaProgrammer: 1, quotaDesigner: 1, ...data,
    },
  });
  return e.id;
}
async function makeApplication(eventId: string, userId: string, studentNo: string, over: Partial<Prisma.ApplicationUncheckedCreateInput> = {}) {
  const fac = await db.faculty.findFirstOrThrow({ include: { departments: true } });
  const file = await db.storedFile.create({
    data: { ownerId: userId, kind: "transcript", originalName: "t.pdf", storedName: `${RUN}-${Math.random().toString(36).slice(2)}.pdf`, mimeType: "application/pdf", size: 10, sha256: "x" },
  });
  const a = await db.application.create({
    data: {
      eventId, userId, fullName: "Test Aday", studentNo, phone: "05550000000", email: `${studentNo}@ogr.balikesir.edu.tr`,
      facultyId: fac.id, departmentId: fac.departments[0].id, classYear: 4, gpa: new Prisma.Decimal("3.00"), category: "PROGRAMMER",
      transcriptFileId: file.id, ...over,
    },
  });
  return a.id;
}
const member = (eventId: string, userId: string, role: EventRole) => db.eventMember.create({ data: { eventId, userId, role } });

beforeAll(async () => {
  const ids: Record<string, string> = {};
  for (const k of ["org1", "org2", "trainer1", "trainer2", "outsider"]) ids[k] = await makeUser(k);
  for (const [k, no] of [["stu1", "1"], ["stu2", "2"], ["stu3", "3"]]) ids[k] = await makeUser(k, { studentNo: `${RUN}${no}` });

  ctx.oldEventId = await makeEvent("eski", { status: "ARCHIVED" });
  ctx.eventId = await makeEvent("yeni", { jamTheme: "Gizli Tema", themeRevealAt: new Date(Date.now() + DAY) });
  for (const k of ["org1", "org2"]) await member(ctx.eventId, ids[k], "ORGANIZER");
  await member(ctx.eventId, ids.trainer1, "INSTRUCTOR");
  await member(ctx.eventId, ids.trainer2, "ASSISTANT_INSTRUCTOR");
  const crit = await Promise.all([
    db.evaluationCriterion.create({ data: { eventId: ctx.eventId, name: "Teknik", weight: 60, maxScore: 10, sortOrder: 0 } }),
    db.evaluationCriterion.create({ data: { eventId: ctx.eventId, name: "Motivasyon", weight: 40, maxScore: 10, sortOrder: 1 } }),
  ]);
  ctx.criteria = crit.map((c) => c.id);

  ctx.apps = {
    stu1: await makeApplication(ctx.eventId, ids.stu1, `${RUN}1`),
    stu2: await makeApplication(ctx.eventId, ids.stu2, `${RUN}2`),
    // stu3 önceki etkinlikte reddedilmiş, yenisine de başvurmuş
    stu3old: await makeApplication(ctx.oldEventId, ids.stu3, `${RUN}3`, { status: "REJECTED" }),
    stu3: await makeApplication(ctx.eventId, ids.stu3, `${RUN}3`, { category: "DESIGNER" }),
  };
  ctx.users = Object.fromEntries(await Promise.all(Object.entries(ids).map(async ([k, id]) => [k, await asUser(id)])));
});

afterAll(async () => {
  const events = [ctx.eventId, ctx.oldEventId].filter(Boolean);
  const userIds = Object.values(ctx.users ?? {}).map((u) => u.id);
  await db.earning.deleteMany({ where: { training: { eventId: { in: events } } } });
  await db.application.deleteMany({ where: { eventId: { in: events } } });
  await db.storedFile.deleteMany({ where: { ownerId: { in: userIds } } });
  await db.event.deleteMany({ where: { id: { in: events } } });
  await db.emailOutbox.deleteMany({ where: { to: { startsWith: RUN } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
  await appDb.$disconnect(); // sıradaki test dosyası bağlanabilsin (yerel veritabanı tek bağlantılı)
});

describe("başvuru bütünlüğü", () => {
  it("01 — aynı kullanıcının ikinci başvurusu veritabanında reddedilir", async () => {
    await expect(makeApplication(ctx.eventId, ctx.users.stu1.id, `${RUN}99`)).rejects.toMatchObject({ code: "P2002" });
  });
  it("01 — aynı öğrenci numarasıyla başka hesaptan başvuru reddedilir", async () => {
    await expect(makeApplication(ctx.eventId, ctx.users.outsider.id, `${RUN}1`)).rejects.toMatchObject({ code: "P2002" });
  });
});

describe("puanlama ve yetki", () => {
  it("organizatör olmayan puan veremez", async () => {
    await expect(saveScores(ctx.users.outsider, ctx.apps.stu1, { [ctx.criteria[0]]: 5 }, IP)).rejects.toThrow(/yetki/i);
    await expect(saveScores(ctx.users.stu2, ctx.apps.stu1, { [ctx.criteria[0]]: 10 }, IP)).rejects.toThrow(/yetki/i);
  });
  it("14 — bir organizatörün puanı diğerinin puanını değiştirmez; toplam ortalamadan hesaplanır", async () => {
    await saveScores(ctx.users.org1, ctx.apps.stu1, { [ctx.criteria[0]]: 10, [ctx.criteria[1]]: 10 }, IP);
    const total = await saveScores(ctx.users.org2, ctx.apps.stu1, { [ctx.criteria[0]]: 6, [ctx.criteria[1]]: 10 }, IP);
    const rows = await db.applicationScore.findMany({ where: { applicationId: ctx.apps.stu1, criterionId: ctx.criteria[0] } });
    expect(rows.find((r) => r.organizerId === ctx.users.org1.id)?.score).toBe(10);
    expect(rows.find((r) => r.organizerId === ctx.users.org2.id)?.score).toBe(6);
    expect(total).toBe(88); // (8/10×60) + (10/10×40); 4. sınıf: öncelik yok
  });
  it("aralık dışı puan reddedilir", async () => {
    await expect(saveScores(ctx.users.org1, ctx.apps.stu2, { [ctx.criteria[0]]: 11 }, IP)).rejects.toThrow(/0 ile 10/);
  });
  it("03 — önceki yıl reddedilen aday tanınır ve öncelik puanı alır", async () => {
    await saveScores(ctx.users.org1, ctx.apps.stu3, { [ctx.criteria[0]]: 5, [ctx.criteria[1]]: 5 }, IP);
    expect(await recomputeTotal(ctx.apps.stu3)).toBe(55); // 50 + önceki ret bonusu 5
  });
  it("15 — toplamı 100 olmayan ağırlıklar reddedilir, mevcut kriterler değişmez", async () => {
    const [a, b] = ctx.criteria;
    await expect(
      saveCriteria(ctx.users.org1, ctx.eventId, [{ id: a, name: "Teknik", weight: 70, maxScore: 10 }, { id: b, name: "Motivasyon", weight: 40, maxScore: 10 }], IP),
    ).rejects.toThrow(/100/);
    expect(Number((await db.evaluationCriterion.findUniqueOrThrow({ where: { id: a } })).weight)).toBe(60);
  });
});

describe("kabul ve kontenjan", () => {
  it("02 — son kontenjan için eş zamanlı iki kabulden yalnızca biri başarılı olur", async () => {
    await saveScores(ctx.users.org1, ctx.apps.stu2, { [ctx.criteria[0]]: 7, [ctx.criteria[1]]: 7 }, IP);
    const results = await Promise.allSettled([
      decide(ctx.users.org1, ctx.apps.stu1, "ACCEPT", undefined, IP),
      decide(ctx.users.org2, ctx.apps.stu2, "ACCEPT", undefined, IP),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(rejected.reason.message)).toMatch(/kontenjan dolu/i);
    const seated = await db.application.count({ where: { eventId: ctx.eventId, category: "PROGRAMMER", status: { in: ["ACCEPTED", "CONFIRMED"] } } });
    expect(seated).toBe(1); // kota: 1
  });
  it("04 — kabul kaydı e-posta kuyruğundan bağımsız kalıcıdır", async () => {
    const accepted = await db.application.findFirstOrThrow({ where: { eventId: ctx.eventId, category: "PROGRAMMER", status: "ACCEPTED" } });
    expect(accepted.confirmDeadline!.getTime()).toBeGreaterThan(Date.now());
    const mail = await db.emailOutbox.findFirst({ where: { to: accepted.email, template: "application_accepted" } });
    expect(mail).not.toBeNull(); // gönderim başarısız olsa da satır kuyrukta kalır ve yeniden denenir
  });
  it("gerekçesiz ret reddedilir", async () => {
    await expect(decide(ctx.users.org1, ctx.apps.stu3, "REJECT", undefined, IP)).rejects.toThrow(/gerekçe/i);
  });
  it("başkasının davetine yanıt verilemez; davet yalnızca bir kez yanıtlanır", async () => {
    const accepted = await db.application.findFirstOrThrow({ where: { eventId: ctx.eventId, status: "ACCEPTED" } });
    const owner = Object.values(ctx.users).find((u) => u.id === accepted.userId)!;
    await expect(respondInvitation(ctx.users.outsider, accepted.id, true, IP)).rejects.toThrow(/yetki/i);
    await respondInvitation(owner, accepted.id, true, IP);
    await expect(respondInvitation(owner, accepted.id, false, IP)).rejects.toThrow(/davet/i);
    expect((await asUser(owner.id)).memberships.some((m) => m.eventId === ctx.eventId && m.role === "PARTICIPANT")).toBe(true);
  });
});

describe("tema", () => {
  it("11 — yarışma teması açıklanma zamanından önce okunamaz", async () => {
    expect(await revealedJamTheme(ctx.eventId)).toBeNull();
    expect(await revealedJamTheme(ctx.eventId, new Date(Date.now() + 2 * DAY))).toBe("Gizli Tema");
  });
  it("20 — yeni görsel tema eskisini silmez veya değiştirmez", async () => {
    const t = { backgroundStyle: "grid", fontFamily: "chakra" };
    await saveTheme(ctx.users.org1, ctx.eventId, { primaryColor: "#111111", accentColor: "#222222", ...t }, IP);
    await saveTheme(ctx.users.org1, ctx.eventId, { primaryColor: "#333333", accentColor: "#444444", ...t }, IP);
    const themes = await db.eventTheme.findMany({ where: { eventId: ctx.eventId }, orderBy: { version: "asc" } });
    expect(themes.map((x) => x.primaryColor)).toEqual(["#111111", "#333333"]);
    expect((await db.event.findUniqueOrThrow({ where: { id: ctx.eventId } })).activeThemeId).toBe(themes[1].id);
  });
});

describe("eğitim, yoklama ve hakediş", () => {
  let trainingId = "";
  let participant: CurrentUser;
  let secret = "";

  beforeAll(async () => {
    const confirmed = await db.application.findFirstOrThrow({ where: { eventId: ctx.eventId, status: "CONFIRMED" } });
    participant = await asUser(confirmed.userId);
    const t = await createTraining(ctx.users.org1, ctx.eventId, { title: "Test eğitimi", location: "Lab", startsAt: new Date(Date.now() - 5 * 60_000), plannedMinutes: 90 }, IP);
    trainingId = t.id;
    secret = t.qrSecret;
    await assignInstructor(ctx.users.org1, trainingId, { userId: ctx.users.trainer1.id, role: "INSTRUCTOR", hourlyRate: null }, IP);
    await assignInstructor(ctx.users.org1, trainingId, { userId: ctx.users.trainer2.id, role: "ASSISTANT_INSTRUCTOR", hourlyRate: null }, IP);
    await saveRate(ctx.users.org1, ctx.eventId, { userId: null, role: "INSTRUCTOR", hourlyRate: 600 }, IP);
    await saveRate(ctx.users.org1, ctx.eventId, { userId: null, role: "ASSISTANT_INSTRUCTOR", hourlyRate: 300 }, IP);
  });

  it("yetkisiz kullanıcı eğitim oluşturamaz, yoklama alamaz", async () => {
    await expect(createTraining(participant, ctx.eventId, { title: "x", location: "y", startsAt: new Date(), plannedMinutes: 30 }, IP)).rejects.toThrow(/yetki/i);
    await expect(markAttendance(participant, trainingId, [{ userId: participant.id, status: "PRESENT" }], undefined, IP)).rejects.toThrow(/yetki/i);
  });

  it("08 — QR oturumu kapalıyken ve süresi dolmuş kodla yoklama reddedilir", async () => {
    await expect(checkInWithQr(participant, trainingId, qrCode(secret, trainingId), IP)).rejects.toThrow(/açık değil/);
    await openQr(ctx.users.trainer1, trainingId, 10, IP);
    await expect(checkInWithQr(participant, trainingId, qrCode(secret, trainingId, Date.now() - 5 * 60_000), IP)).rejects.toThrow(/süresi dolmuş/);
    await expect(checkInWithQr(participant, trainingId, "uydurma-kod-123456789", IP)).rejects.toThrow(/süresi dolmuş/);
  });
  it("katılımcı olmayan QR ile yoklamaya giremez", async () => {
    await expect(checkInWithQr(ctx.users.outsider, trainingId, qrCode(secret, trainingId), IP)).rejects.toThrow(/katılımcı/i);
  });
  it("09 — geçerli QR ile yoklama alınır; ikinci okutma (eş zamanlı dahil) reddedilir", async () => {
    const code = qrCode(secret, trainingId);
    const results = await Promise.allSettled([checkInWithQr(participant, trainingId, code, IP), checkInWithQr(participant, trainingId, code, IP)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expect(checkInWithQr(participant, trainingId, qrCode(secret, trainingId), IP)).rejects.toThrow(/zaten alınmış/);
    expect(await db.attendanceRecord.count({ where: { trainingId, userId: participant.id } })).toBe(1);
  });
  it("yoklama değişikliği gerekçe ister ve geçmişe yazılır", async () => {
    await expect(markAttendance(ctx.users.trainer1, trainingId, [{ userId: participant.id, status: "EXCUSED" }], undefined, IP)).rejects.toThrow(/gerekçe/i);
    await markAttendance(ctx.users.trainer1, trainingId, [{ userId: participant.id, status: "EXCUSED" }], "Rapor", IP);
    const rec = await db.attendanceRecord.findFirstOrThrow({ where: { trainingId, userId: participant.id }, include: { changes: true } });
    expect(rec.status).toBe("EXCUSED");
    expect(rec.changes).toHaveLength(2);
    expect(rec.changes.some((c) => c.reason === "Rapor" && c.oldStatus === "PRESENT")).toBe(true);
  });

  it("hakediş onaylanan süre üzerinden otomatik hesaplanır; süreyi yalnızca organizatör onaylar", async () => {
    await reportDuration(ctx.users.trainer1, trainingId, 80, IP);
    await expect(approveDuration(ctx.users.trainer1, trainingId, IP)).rejects.toThrow(/yetki/i);
    await approveDuration(ctx.users.org1, trainingId, IP);
    await expect(approveDuration(ctx.users.org2, trainingId, IP)).rejects.toThrow(/zaten onaylanmış/);
    const rows = await db.earning.findMany({ where: { trainingId } });
    expect(rows).toHaveLength(2);
    expect(Number(rows.find((r) => r.userId === ctx.users.trainer1.id)!.amount)).toBe(800); // 80 dk × 600
    expect(Number(rows.find((r) => r.userId === ctx.users.trainer2.id)!.amount)).toBe(400); // 80 dk × 300
  });
  it("16 — tarife değişince onaylı hakediş korunur", async () => {
    await saveRate(ctx.users.org1, ctx.eventId, { userId: null, role: "INSTRUCTOR", hourlyRate: 1000 }, IP);
    const e = await db.earning.findFirstOrThrow({ where: { trainingId, userId: ctx.users.trainer1.id } });
    expect(Number(e.hourlyRate)).toBe(600);
    expect(Number(e.amount)).toBe(800);
  });
  it("18 — eğitmen yalnızca kendi hakedişini görür; başkasının ücreti okunamaz", async () => {
    const mine = await listEarnings(ctx.users.trainer1, ctx.eventId);
    expect(mine.organizer).toBe(false);
    expect(mine.rows).toHaveLength(1);
    expect(mine.rows.every((r) => r.userId === ctx.users.trainer1.id)).toBe(true);
    expect((await listEarnings(participant, ctx.eventId)).rows).toHaveLength(0);
    expect((await listEarnings(ctx.users.org1, ctx.eventId)).rows).toHaveLength(2);
  });
  it("17 — süre düzeltmesi yalnızca organizatörce, gerekçeyle yapılır ve denetim kaydı oluşur", async () => {
    const e = await db.earning.findFirstOrThrow({ where: { trainingId, userId: ctx.users.trainer1.id } });
    await expect(adjustEarning(ctx.users.trainer1, e.id, 120, "kendi lehime", IP)).rejects.toThrow(/bulunamadı/);
    await adjustEarning(ctx.users.org1, e.id, 90, "Eğitim uzadı", IP);
    const after = await db.earning.findUniqueOrThrow({ where: { id: e.id }, include: { adjustments: true } });
    expect(Number(after.amount)).toBe(900); // onay anındaki 600 ₺/saat ile, yeni tarifeyle değil
    expect(after.adjustments).toMatchObject([{ oldMinutes: 80, newMinutes: 90, reason: "Eğitim uzadı", actorId: ctx.users.org1.id }]);
    expect(await db.auditLog.count({ where: { action: "earning.adjust", entityId: e.id } })).toBe(1);
  });
  it("ödeme sırası zorunludur ve ödenen hakediş düzeltilemez", async () => {
    const e = await db.earning.findFirstOrThrow({ where: { trainingId, userId: ctx.users.trainer1.id } });
    await expect(advanceEarning(ctx.users.org1, e.id, "PAID", undefined, null, IP)).rejects.toThrow(/onaylanmış/);
    await advanceEarning(ctx.users.org1, e.id, "APPROVED", undefined, null, IP);
    await advanceEarning(ctx.users.org1, e.id, "PAID", "Dekont 1", null, IP);
    await expect(adjustEarning(ctx.users.org1, e.id, 60, "geç düzeltme", IP)).rejects.toThrow(/ödenmiş/i);
  });
});
