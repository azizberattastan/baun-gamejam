/**
 * Raporlar ve dışa aktarım — gerçek veritabanında: yetki, sayıların doğruluğu, süzgeç, tekrar başvuru, karşılaştırma, dosya biçimleri.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { renderReportPdf } from "@/lib/report-pdf";
import { toCsv, toXlsx } from "@/lib/tabular";
import { REPORT_KEYS, comparisonSheet, getEventReport, getYearComparison, reportSheets } from "@/server/services/reports";
import { DAY, createFactory, db } from "../support/factory";

const f = createFactory("rp");
const id: Record<string, string> = {};
const as = (k: string) => f.as(id[k]);
let eventId = "", oldEvent = "", otherEvent = "";

beforeAll(async () => {
  const ago = (d: number) => new Date(Date.now() - d * DAY);
  oldEvent = await f.event("onceki", { status: "ARCHIVED", year: 2029, applicationStart: ago(400), applicationEnd: ago(380) });
  eventId = await f.event("rapor", { year: 2030, applicationStart: ago(10), applicationEnd: new Date(Date.now() + DAY), quotaProgrammer: 4, quotaDesigner: 2, attendanceThreshold: 80 });
  otherEvent = await f.event("baska");
  for (const k of ["org", "otherOrg", "trainer", "juror", "student"]) id[k] = await f.user(k);
  await f.member(eventId, id.org, "ORGANIZER");
  await f.member(oldEvent, id.org, "ORGANIZER");
  await f.member(otherEvent, id.otherOrg, "ORGANIZER");
  await f.member(eventId, id.trainer, "INSTRUCTOR");
  await f.member(eventId, id.juror, "JURY");

  // Başvurular: 3 programcı onaylı (katılımcı), 1 tasarımcı kabul, 1 ret, 1 yedek, 1 bekleyen
  for (const k of ["p1", "p2", "p3"]) id[k] = await f.participant(eventId, k, "PROGRAMMER");
  for (const [k, category, status] of [["d1", "DESIGNER", "ACCEPTED"], ["r1", "PROGRAMMER", "REJECTED"], ["w1", "DESIGNER", "WAITLISTED"], ["s1", "PROGRAMMER", "SUBMITTED"]] as const) {
    id[k] = await f.user(k);
    await f.application(eventId, id[k], { category, status });
  }
  // r1 ve p1 önceki etkinliğe de başvurmuş; r1 orada reddedilmişti
  await f.application(oldEvent, id.r1, { status: "REJECTED" });
  await f.application(oldEvent, id.p1, { status: "CONFIRMED" });
  await db.application.updateMany({ where: { eventId, userId: id.s1 }, data: { classYear: 1 } });

  // 2 eğitim yapıldı: p1 ikisine, p2 birine katıldı, p3 hiçbirine
  for (const n of [1, 2]) {
    const t = await db.training.create({ data: { eventId, title: `Eğitim ${n}`, location: "Lab", startsAt: ago(3 - n), plannedMinutes: 120, actualMinutes: n === 1 ? 90 : null, durationApprovedAt: n === 1 ? new Date() : null, qrSecret: "x" } });
    await db.attendanceRecord.createMany({ data: [{ trainingId: t.id, userId: id.p1, status: "PRESENT", method: "manual" }, ...(n === 1 ? [{ trainingId: t.id, userId: id.p2, status: "LATE" as const, method: "qr" }] : [])] });
    if (n === 1) await db.earning.create({ data: { trainingId: t.id, userId: id.trainer, role: "INSTRUCTOR", minutes: 90, hourlyRate: 600, amount: 900, status: "PAID" } });
  }
  const team = await db.team.create({ data: { eventId, name: "Rapor Takımı", members: { create: [{ eventId, userId: id.p1, category: "PROGRAMMER" }] } } });
  await db.team.create({ data: { eventId, name: "Teslim Etmeyenler" } });
  const game = await db.game.create({ data: { eventId, teamId: team.id, slug: `${f.run}-oyun`, title: "Rapor Oyunu", description: "Entegrasyon testi oyunu.", status: "PUBLISHED" } });
  const sub = await db.gameSubmission.create({ data: { gameId: game.id, version: 1, submittedById: id.p1, downloadUrl: "https://example.com/o.zip" } });
  await db.game.update({ where: { id: game.id }, data: { finalSubmissionId: sub.id } });
  await db.juryEvaluation.create({ data: { eventId, gameId: game.id, jurorId: id.juror, status: "SUBMITTED", submissionId: sub.id, submittedAt: new Date() } });
  const cat = await db.budgetCategory.create({ data: { eventId, kind: "EXPENSE", name: "Ödüller", planned: 1000 } });
  await db.budgetEntry.create({ data: { eventId, categoryId: cat.id, title: "Kupa", amount: 400, occurredAt: new Date(), createdById: id.org } });
});

afterAll(async () => {
  await db.game.deleteMany({ where: { eventId: { in: [eventId, oldEvent, otherEvent] } } });
  await f.cleanup();
});

describe("yetki", () => {
  it("raporu yalnızca etkinliğin organizatörü alır", async () => {
    for (const k of ["otherOrg", "trainer", "juror", "student", "p1"]) await expect(getEventReport(await as(k), eventId), k).rejects.toThrow("yetkiniz yok");
    await expect(getYearComparison(await as("student"))).rejects.toThrow("yetkiniz yok");
  });
  it("karşılaştırma yalnızca kullanıcının kendi etkinliklerini içerir", async () => {
    const mine = await getYearComparison(await as("org"));
    expect(mine.map((r) => r.id)).toEqual([oldEvent, eventId]);
    const theirs = await getYearComparison(await as("otherOrg"));
    expect(theirs.map((r) => r.id)).toEqual([otherEvent]);
  });
});

describe("etkinlik raporu", () => {
  it("başvuru sayıları kayıtlarla tutarlıdır", async () => {
    const a = (await getEventReport(await as("org"), eventId)).applications;
    expect(a).toMatchObject({ total: 7, accepted: 4, confirmed: 3, rejected: 1, waitlisted: 1, pending: 1, acceptanceRate: 57.1 });
    expect(a.byStatus.reduce((s, r) => s + r.value, 0)).toBe(7);
    expect(a.byCategory).toEqual([{ label: "Programcı", value: 5, accepted: 3, quota: 4 }, { label: "Tasarımcı", value: 2, accepted: 1, quota: 2 }]);
    expect(a.byClass).toEqual([{ label: "1. sınıf", value: 1 }, { label: "3. sınıf", value: 6 }]);
    expect(a.daily.reduce((s, d) => s + d.value, 0)).toBe(7);
  });

  it("tekrar başvuranları ve önceki yıllarda reddedilenleri tanır", async () => {
    const a = (await getEventReport(await as("org"), eventId)).applications;
    expect(a.repeat).toEqual({ again: 2, previouslyRejected: 1, first: 5 });
    // önceki etkinliğin kendi raporunda "tekrar" görünmez (sonraki başvurular geçmişe sayılmaz)
    expect((await getEventReport(await as("org"), oldEvent)).applications.repeat.again).toBe(0);
  });

  it("süzgeç sunucuda uygulanır", async () => {
    const org = await as("org");
    const d = (await getEventReport(org, eventId, { category: "DESIGNER" })).applications;
    expect(d).toMatchObject({ total: 2, accepted: 1 });
    const c1 = (await getEventReport(org, eventId, { classYear: 1 })).applications;
    expect(c1.total).toBe(1);
    expect((await getEventReport(org, eventId, { facultyId: "olmayanfakulte0000000000" })).applications.total).toBe(0);
  });

  it("devam, eğitim saati, hakediş, teslim ve jüri sayıları", async () => {
    const r = await getEventReport(await as("org"), eventId);
    expect(r.attendance).toMatchObject({ sessions: 2, planned: 2, below: 2, average: 50 });
    expect(r.attendance.people.map((p) => p.rate)).toEqual([0, 50, 100]);
    expect(r.attendance.buckets.map((b) => b.value)).toEqual([1, 1, 0, 1]);
    // yalnızca süresi onaylanan eğitim "gerçekleşen saat"e sayılır
    expect(r.attendance.hours).toMatchObject({ planned: 4, actual: 1.5 });
    expect(r.earnings.total).toBe(900);
    expect(r.earnings.perPerson).toEqual([expect.objectContaining({ role: "Eğitmen", hours: 1.5, amount: 900, paid: 900, pending: 0 })]);
    expect(r.teams).toMatchObject({ total: 2, submitted: 1, published: 1 });
    expect(r.jury).toMatchObject({ games: 1, expected: 1, approved: 1 });
    expect(r.budget.expense).toEqual({ planned: 1900, actual: 1300 });
  });
});

describe("dışa aktarım", () => {
  it("her rapor anahtarı tablo üretir; 'tam' hepsini içerir", async () => {
    const r = await getEventReport(await as("org"), eventId);
    for (const key of REPORT_KEYS) expect(reportSheets(r, key).length, key).toBeGreaterThan(0);
    const all = reportSheets(r, "tam");
    expect(all.length).toBe(REPORT_KEYS.filter((k) => k !== "tam").reduce((s, k) => s + reportSheets(r, k).length, 0));
    const summary = reportSheets(r, "basvuru")[0];
    expect(summary.rows.find((x) => x[0] === "Toplam başvuru")?.[1]).toBe(7);
  });

  it("Excel dosyası geçerli bir pakettir ve sayfaları içerir", async () => {
    const r = await getEventReport(await as("org"), eventId);
    const files = unzipSync(toXlsx(reportSheets(r, "tam")));
    const book = strFromU8(files["xl/workbook.xml"]);
    expect(book).toContain('name="Başvuru özeti"');
    expect(book).toContain('name="Katılımcı devamı"');
    expect(Object.keys(files).filter((n) => n.startsWith("xl/worksheets/")).length).toBe(reportSheets(r, "tam").length);
    expect(strFromU8(files["xl/worksheets/sheet1.xml"])).toContain("Toplam başvuru");
  });

  it("PDF ve CSV üretilir", async () => {
    const r = await getEventReport(await as("org"), eventId);
    const pdf = await renderReportPdf({ title: "Etkinlik maliyet raporu", subtitle: r.event.name, generatedAt: new Date(), tables: reportSheets(r, "tam"), highlights: [["Başvuru", "7"], ["Kabul", "4"]] });
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(4000);
    const sheet = reportSheets(r, "maliyet")[0];
    const csv = toCsv(sheet.columns, sheet.rows);
    expect(csv).toContain('"Ödüller";"Gider";1000;400;"Elle giriş"');
    expect(csv).toContain('"Eğitmen ücretleri";"Gider";900;900;"Otomatik"');
  });

  it("karşılaştırma tablosu her etkinlik için bir satır verir", async () => {
    const rows = await getYearComparison(await as("org"));
    const sheet = comparisonSheet(rows);
    expect(sheet.rows).toHaveLength(2);
    const current = rows.find((x) => x.id === eventId)!;
    expect(current).toMatchObject({ applications: 7, accepted: 4, participants: 3, quota: 6, teams: 2, games: 1, attendance: 50, expense: 1300 });
  });
});
