/**
 * Etkinlik içerikleri — sponsor, SSS, tema (logo/kapak/düzen), öğrenci doğrulama ve devamsızlık uyarıları.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { readLayout } from "@/lib/event-layout";
import { saveTheme } from "@/server/services/event-admin";
import { deleteFaq, deleteSponsor, listSponsorsAdmin, saveFaq, saveSponsor, setStudentVerified, type SponsorInput } from "@/server/services/event-content";
import { getPublicEventBySlug } from "@/server/services/events";
import { runAbsenceWarnings, sendAbsenceWarnings } from "@/server/services/training";
import { DAY, IP, createFactory, db } from "../support/factory";

const f = createFactory("ec");
const id: Record<string, string> = {};
const as = (k: string) => f.as(id[k]);
let eventId = "", otherEvent = "", slug = "";
const sponsor = (over: Partial<SponsorInput> = {}): SponsorInput => ({ name: "Piksel Yazılım", tier: "Altın", url: "https://piksel.example", sortOrder: 1, isPublic: true, cashAmount: 15731.37, inKindNote: null, inKindValue: null, ...over });
const theme = { primaryColor: "#ff0066", accentColor: "#00ffaa", backgroundStyle: "stars", fontFamily: "pixel" };
const png = async (w = 64, h = 64) => new File([new Uint8Array(await sharp({ create: { width: w, height: h, channels: 3, background: "#7c3aed" } }).png().toBuffer())], "logo.png", { type: "image/png" });
const brandIds: string[] = [];

beforeAll(async () => {
  eventId = await f.event("icerik", { attendanceThreshold: 80 });
  otherEvent = await f.event("diger");
  slug = (await db.event.findUniqueOrThrow({ where: { id: eventId } })).slug;
  for (const k of ["org", "otherOrg", "student"]) id[k] = await f.user(k);
  await f.member(eventId, id.org, "ORGANIZER");
  await f.member(otherEvent, id.otherOrg, "ORGANIZER");
  const t = await db.eventTheme.create({ data: { eventId, version: 1 } });
  await db.event.update({ where: { id: eventId }, data: { activeThemeId: t.id } });
});

afterAll(async () => {
  await db.event.updateMany({ where: { id: { in: [eventId, otherEvent] } }, data: { activeThemeId: null } });
  await db.storedFile.deleteMany({ where: { id: { in: brandIds } } }).catch(() => {});
  await f.cleanup();
});

describe("sponsorlar", () => {
  let sponsorId = "";

  it("organizatör sponsor ekler; rolü olmayan ve başka etkinliğin organizatörü ekleyemez", async () => {
    await expect(saveSponsor(await as("student"), eventId, null, sponsor(), null, false, IP)).rejects.toThrow("yetkiniz yok");
    await expect(saveSponsor(await as("otherOrg"), eventId, null, sponsor(), null, false, IP)).rejects.toThrow("yetkiniz yok");
    sponsorId = await saveSponsor(await as("org"), eventId, null, sponsor(), await png(), false, IP);
    const row = await db.sponsor.findUniqueOrThrow({ where: { id: sponsorId } });
    expect(Number(row.cashAmount)).toBe(15731.37);
    expect(row.logoFileId).toBeTruthy();
    brandIds.push(row.logoFileId!);
    const file = await db.storedFile.findUniqueOrThrow({ where: { id: row.logoFileId! } });
    expect(file).toMatchObject({ kind: "brand", visibility: "PUBLIC", mimeType: "image/webp" });
  });

  it("geçersiz girdi reddedilir", async () => {
    const org = await as("org");
    await expect(saveSponsor(org, eventId, null, sponsor({ url: "javascript:alert(1)" }), null, false, IP)).rejects.toThrow("https://");
    await expect(saveSponsor(org, eventId, null, sponsor({ name: "A" }), null, false, IP)).rejects.toThrow("Sponsor adı");
    await expect(saveSponsor(org, eventId, null, sponsor({ inKindValue: 500 }), null, false, IP)).rejects.toThrow("Ayni desteğin");
    const fake = new File([new TextEncoder().encode("<svg onload=alert(1)>")], "logo.png", { type: "image/png" });
    await expect(saveSponsor(org, eventId, null, sponsor({ name: "Sahte Logo" }), fake, false, IP)).rejects.toThrow();
    expect(await db.sponsor.count({ where: { eventId } })).toBe(1);
  });

  it("başka etkinliğin organizatörü kendi etkinliği üzerinden bu sponsoru değiştiremez ya da silemez", async () => {
    await expect(saveSponsor(await as("otherOrg"), otherEvent, sponsorId, sponsor({ name: "Ele Geçirildi" }), null, false, IP)).rejects.toThrow("Sponsor bulunamadı");
    await expect(deleteSponsor(await as("otherOrg"), otherEvent, sponsorId, IP)).rejects.toThrow("Sponsor bulunamadı");
    expect((await db.sponsor.findUniqueOrThrow({ where: { id: sponsorId } })).name).toBe("Piksel Yazılım");
  });

  it("destek tutarları genel etkinlik sayfasına sızmaz; gizli sponsor listelenmez", async () => {
    await saveSponsor(await as("org"), eventId, null, sponsor({ name: "Gizli Destekçi", isPublic: false, cashAmount: 999 }), null, false, IP);
    const pub = await getPublicEventBySlug(slug);
    expect(pub!.sponsors.map((s) => s.name)).toEqual(["Piksel Yazılım"]);
    // Ayırt edici tutar: rastgele kimlik ya da zaman damgasıyla çakışmaz
    expect(JSON.stringify(pub)).not.toContain("15731");
    expect(Object.keys(pub!.sponsors[0])).not.toContain("cashAmount");
    // organizatör panelinde ikisi de, tutarlarıyla görünür
    expect((await listSponsorsAdmin(await as("org"), eventId)).length).toBe(2);
    await expect(listSponsorsAdmin(await as("student"), eventId)).rejects.toThrow("yetkiniz yok");
  });

  it("güncelleme logoyu korur; istenirse kaldırır", async () => {
    await saveSponsor(await as("org"), eventId, sponsorId, sponsor({ tier: "Ana Sponsor", cashAmount: 20000 }), null, false, IP);
    let row = await db.sponsor.findUniqueOrThrow({ where: { id: sponsorId } });
    expect(row).toMatchObject({ tier: "Ana Sponsor" });
    expect(row.logoFileId).toBeTruthy();
    await saveSponsor(await as("org"), eventId, sponsorId, sponsor({ tier: "Ana Sponsor" }), null, true, IP);
    row = await db.sponsor.findUniqueOrThrow({ where: { id: sponsorId } });
    expect(row.logoFileId).toBeNull();
  });
});

describe("sık sorulan sorular", () => {
  it("ekleme, güncelleme, silme ve etkinlik sınırı", async () => {
    const org = await as("org");
    await expect(saveFaq(org, eventId, null, { question: "Geçerli bir soru mu?", answer: "x", sortOrder: 0 }, IP)).rejects.toThrow("Cevap");
    await expect(saveFaq(org, eventId, null, { question: "Kısa", answer: "Yeterince uzun bir cevap.", sortOrder: 0 }, IP)).rejects.toThrow("Soru 5 ile 200");
    const faqId = await saveFaq(org, eventId, null, { question: "Deneyim şart mı?", answer: "Hayır, eğitim kampı seni hazırlar.", sortOrder: 2 }, IP);
    await expect(saveFaq(await as("otherOrg"), otherEvent, faqId, { question: "Değiştirildi mi?", answer: "Evet değişti.", sortOrder: 0 }, IP)).rejects.toThrow("Soru bulunamadı");
    await expect(deleteFaq(await as("otherOrg"), otherEvent, faqId, IP)).rejects.toThrow("Soru bulunamadı");
    await saveFaq(org, eventId, faqId, { question: "Deneyim şart mı?", answer: "Şart değil.", sortOrder: 1 }, IP);
    expect((await getPublicEventBySlug(slug))!.faqs.map((q) => q.answer)).toEqual(["Şart değil."]);
    await deleteFaq(org, eventId, faqId, IP);
    expect(await db.faqItem.count({ where: { eventId } })).toBe(0);
  });
});

describe("tema: logo, kapak ve sayfa düzeni", () => {
  it("yeni sürüm logo ve düzeni kaydeder; sonraki sürüm değiştirilmeyenleri devralır", async () => {
    const org = await as("org");
    await saveTheme(org, eventId, theme, IP, { logo: await png(), cover: await png(1200, 400), layout: readLayout({ order: ["sponsors", "faq"], hidden: ["rules"] }) });
    const v2 = (await db.event.findUniqueOrThrow({ where: { id: eventId }, include: { activeTheme: true } })).activeTheme!;
    brandIds.push(v2.logoFileId!, v2.coverFileId!);
    expect(v2.version).toBe(2);
    expect(readLayout(v2.layout).order[0]).toBe("sponsors");
    expect(readLayout(v2.layout).hidden).toEqual(["rules"]);

    await saveTheme(org, eventId, { ...theme, primaryColor: "#123456" }, IP, { removeCover: true });
    const v3 = (await db.event.findUniqueOrThrow({ where: { id: eventId }, include: { activeTheme: true } })).activeTheme!;
    expect(v3).toMatchObject({ version: 3, primaryColor: "#123456", logoFileId: v2.logoFileId, coverFileId: null });
    expect(readLayout(v3.layout)).toEqual(readLayout(v2.layout));
    // eski sürüm olduğu gibi duruyor (geçmiş temalar korunur)
    const old = await db.eventTheme.findUniqueOrThrow({ where: { id: v2.id } });
    expect(old).toMatchObject({ primaryColor: "#ff0066", coverFileId: v2.coverFileId });
  });

  it("görsel olmayan dosya reddedilir ve tema sürümü oluşmaz", async () => {
    const before = await db.eventTheme.count({ where: { eventId } });
    const html = new File([new TextEncoder().encode("<html><script>alert(1)</script></html>")], "kapak.png", { type: "image/png" });
    await expect(saveTheme(await as("org"), eventId, theme, IP, { cover: html })).rejects.toThrow();
    expect(await db.eventTheme.count({ where: { eventId } })).toBe(before);
  });

  it("başka etkinliğin organizatörü temayı değiştiremez", async () => {
    await expect(saveTheme(await as("otherOrg"), eventId, theme, IP)).rejects.toThrow("yetkiniz yok");
  });
});

describe("öğrenci durumunun doğrulanması", () => {
  it("yalnızca etkinliğin organizatörü işaretler; başkasına başvurunun varlığı da söylenmez", async () => {
    const appId = await f.application(eventId, id.student);
    await expect(setStudentVerified(await as("otherOrg"), appId, true, IP)).rejects.toThrow("Başvuru bulunamadı");
    await expect(setStudentVerified(await as("student"), appId, true, IP)).rejects.toThrow("Başvuru bulunamadı");
    expect((await db.application.findUniqueOrThrow({ where: { id: appId } })).studentVerified).toBe(false);
    await setStudentVerified(await as("org"), appId, true, IP);
    expect((await db.application.findUniqueOrThrow({ where: { id: appId } })).studentVerified).toBe(true);
    expect(await db.auditLog.count({ where: { action: "application.student_verify", entityId: appId, actorId: id.org } })).toBe(1);
    await setStudentVerified(await as("org"), appId, false, IP);
    expect((await db.application.findUniqueOrThrow({ where: { id: appId } })).studentVerified).toBe(false);
  });
});

describe("devamsızlık uyarıları", () => {
  const warnings = (userId: string) => db.notification.findMany({ where: { userId, kind: "attendance" }, orderBy: { createdAt: "asc" } });
  let trainings: string[] = [];

  beforeAll(async () => {
    for (const k of ["full", "low", "excused"]) id[k] = await f.participant(eventId, k, "PROGRAMMER");
    const ago = (h: number) => new Date(Date.now() - h * 3_600_000);
    // 4 eğitim planlı: 3'ü tamamlandı, 1'i gelecekte
    const starts = [ago(72), ago(48), ago(24), new Date(Date.now() + DAY)];
    trainings = [];
    for (const [i, startsAt] of starts.entries()) {
      trainings.push((await db.training.create({ data: { eventId, title: `Eğitim ${i + 1}`, location: "Lab", startsAt, plannedMinutes: 60, qrSecret: "x" } })).id);
    }
    const rec = (userId: string, n: number, status: "PRESENT" | "EXCUSED") => ({ trainingId: trainings[n], userId, status, method: "manual" });
    await db.attendanceRecord.createMany({ data: [
      rec(id.full, 0, "PRESENT"), rec(id.full, 1, "PRESENT"), rec(id.full, 2, "PRESENT"),
      rec(id.low, 0, "PRESENT"), rec(id.low, 1, "PRESENT"),
      rec(id.excused, 0, "EXCUSED"), rec(id.excused, 1, "EXCUSED"), rec(id.excused, 2, "EXCUSED"),
    ] });
  });

  it("koşulun altındaki 'altında', bir devamsızlık hakkı kalmayan 'sınırda' uyarısı alır", async () => {
    expect(await runAbsenceWarnings(new Date(), eventId)).toBe(3);
    expect((await warnings(id.low)).map((n) => n.title)).toEqual([expect.stringContaining("devam koşulunun altındasın")]);
    expect((await warnings(id.full)).map((n) => n.title)).toEqual([expect.stringContaining("devamsızlık sınırındasın")]);
    // Tüm devamsızlıkları mazeretli olan kişi koşulun altında DEĞİLDİR; yalnızca sıradaki eğitim için uyarılır.
    expect((await warnings(id.excused)).map((n) => n.title)).toEqual([expect.stringContaining("devamsızlık sınırındasın")]);
    const mails = await db.emailOutbox.findMany({ where: { eventId, template: "attendance_warning" } });
    expect(mails).toHaveLength(3);
    expect(mails.find((m) => m.to.includes(".low@"))?.body).toContain("%66.7");
  });

  it("aynı durum için ikinci kez uyarı gitmez", async () => {
    expect(await runAbsenceWarnings(new Date(), eventId)).toBe(0);
    expect(await sendAbsenceWarnings(await as("org"), eventId, IP)).toBe(0);
    expect(await db.emailOutbox.count({ where: { eventId, template: "attendance_warning" } })).toBe(3);
  });

  it("yeni bir devamsızlık yeni uyarı üretir", async () => {
    // 4. eğitim de tamamlandı; "low" ona da katılmadı, "full" katıldı, "excused" yine mazeretli
    await db.training.update({ where: { id: trainings[3] }, data: { startsAt: new Date(Date.now() - 5 * 3_600_000) } });
    await db.attendanceRecord.createMany({ data: [
      { trainingId: trainings[3], userId: id.full, status: "PRESENT", method: "manual" },
      { trainingId: trainings[3], userId: id.excused, status: "EXCUSED", method: "manual" },
    ] });
    expect(await runAbsenceWarnings(new Date(), eventId)).toBe(1);
    expect(await warnings(id.low)).toHaveLength(2);
    expect(await warnings(id.full)).toHaveLength(1);
    expect(await warnings(id.excused)).toHaveLength(1);
  });

  it("uyarıyı elle yalnızca organizatör tetikler", async () => {
    await expect(sendAbsenceWarnings(await as("student"), eventId, IP)).rejects.toThrow("yetkiniz yok");
    await expect(sendAbsenceWarnings(await as("otherOrg"), eventId, IP)).rejects.toThrow("yetkiniz yok");
  });
});
