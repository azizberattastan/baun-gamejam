/**
 * Sertifika ve belgeler — gerçek veritabanında: koşullar, tek geçerli belge, iptal, doğrulama, yetki, otomatik verme.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defaultTemplate, type CertificateKindKey, type CertificateTemplateData } from "@/lib/certificate-rules";
import {
  certificatePdf, getCertificateBoard, issueEligible, issueOne, listMyCertificates, previewPdf, revokeCertificate, runAutoIssue, saveCertificateTemplate, verifyCertificate,
} from "@/server/services/certificates";
import { createEvent } from "@/server/services/event-admin";
import { DAY, IP, createFactory, db } from "../support/factory";

const f = createFactory("ct");
const VERIFY_IP = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.7`;
let eventId = "";
const id: Record<string, string> = {};
const cert: Record<string, { id: string; number: string }> = {};
const as = (k: string) => f.as(id[k]);
const save = async (kind: CertificateKindKey, over: Partial<CertificateTemplateData>, who = "org") => saveCertificateTemplate(await as(who), eventId, kind, { ...defaultTemplate(kind), ...over }, IP);
const board = async (kind: CertificateKindKey) => getCertificateBoard(await as("org"), eventId, kind);
const active = (kind: CertificateKindKey) => db.certificate.findMany({ where: { eventId, kind, revokedAt: null }, orderBy: { recipientName: "asc" } });

beforeAll(async () => {
  const ago = (d: number) => new Date(Date.now() - d * DAY);
  eventId = await f.event("belge", { applicationStart: ago(60), applicationEnd: ago(40), trainingStart: ago(30), trainingEnd: ago(20), jamStart: ago(10), jamEnd: ago(8), resultsAt: new Date(Date.now() + DAY), attendanceThreshold: 80 });
  for (const k of ["org", "otherOrg", "jury", "idleJury", "trainer", "assistant", "outsider"]) id[k] = await f.user(k);
  await f.member(eventId, id.org, "ORGANIZER");
  await f.member(await f.event("baska"), id.otherOrg, "ORGANIZER");
  for (const k of ["jury", "idleJury"]) await f.member(eventId, id[k], "JURY");
  await f.member(eventId, id.trainer, "INSTRUCTOR");
  await f.member(eventId, id.assistant, "ASSISTANT_INSTRUCTOR");
  for (const k of ["p1", "p2", "p3"]) id[k] = await f.participant(eventId, k, "PROGRAMMER");
  // İki eğitim: p1 ikisine, p2 birine katıldı (%50), p3 hiçbirine katılmadı
  for (const n of [1, 2]) {
    const t = await db.training.create({ data: { eventId, title: `Eğitim ${n}`, location: "Lab", startsAt: ago(30 - n), plannedMinutes: 90, actualMinutes: n === 1 ? 120 : null, durationApprovedAt: n === 1 ? new Date() : null, qrSecret: "x",
      instructors: { create: [{ userId: id.trainer, role: "INSTRUCTOR" }, ...(n === 1 ? [{ userId: id.assistant, role: "ASSISTANT_INSTRUCTOR" as const }] : [])] } } });
    await db.attendanceRecord.createMany({ data: [{ trainingId: t.id, userId: id.p1, status: "PRESENT", method: "manual" }, ...(n === 1 ? [{ trainingId: t.id, userId: id.p2, status: "PRESENT" as const, method: "manual" }] : [])] });
  }
  const team = await db.team.create({ data: { eventId, name: "Belge Takımı", members: { create: ["p1", "p2"].map((k) => ({ eventId, userId: id[k], category: "PROGRAMMER" as const })) } } });
  const game = await db.game.create({ data: { eventId, teamId: team.id, slug: `${f.run}-oyun`, title: "Belge Oyunu", description: "Entegrasyon testi oyunu.", status: "PUBLISHED" } });
  const sub = await db.gameSubmission.create({ data: { gameId: game.id, version: 1, submittedById: id.p1, downloadUrl: "https://example.com/o.zip" } });
  await db.game.update({ where: { id: game.id }, data: { finalSubmissionId: sub.id } });
  await db.juryEvaluation.create({ data: { eventId, gameId: game.id, jurorId: id.jury, status: "SUBMITTED", submittedAt: new Date() } });
  const cat = await db.awardCategory.create({ data: { eventId, name: "Şampiyonlar", kind: "RANKING", places: 3 } });
  id.award = (await db.award.create({ data: { categoryId: cat.id, gameId: game.id, place: 1 } })).id;
});

afterAll(async () => {
  await db.auditLog.deleteMany({ where: { OR: [{ ip: VERIFY_IP }, { entityId: eventId }] } });
  await db.emailOutbox.deleteMany({ where: { eventId } });
  await db.game.deleteMany({ where: { eventId } });
  await f.cleanup();
});

describe("şablon ve yetki", () => {
  it("şablonu, panoyu ve belge vermeyi yalnızca etkinliğin organizatörü kullanır", async () => {
    for (const k of ["p1", "jury", "trainer", "outsider", "otherOrg"]) {
      const u = await as(k);
      await expect(save("PARTICIPANT", {}, k), k).rejects.toThrow(/yetkiniz yok/);
      await expect(getCertificateBoard(u, eventId, "PARTICIPANT"), k).rejects.toThrow(/yetkiniz yok/);
      await expect(issueEligible(u, eventId, "PARTICIPANT", IP), k).rejects.toThrow(/yetkiniz yok/);
      await expect(issueOne(u, eventId, "PARTICIPANT", id.p1, "", "kendime", IP), k).rejects.toThrow(/yetkiniz yok/);
      await expect(previewPdf(u, eventId, "PARTICIPANT"), k).rejects.toThrow(/yetkiniz yok/);
    }
    expect(await db.certificate.count({ where: { eventId } })).toBe(0);
  });
  it("geçersiz şablon kaydedilmez", async () => {
    await expect(save("PARTICIPANT", { body: "{{odul}} kazandığı için bu belge verilmiştir." })).rejects.toThrow(/bilinmeyen değişken/);
    await expect(save("PARTICIPANT", { minAttendance: Number.NaN })).rejects.toThrow(/0 ile 100/);
    expect(await db.certificateTemplate.count({ where: { eventId } })).toBe(0);
  });
});

describe("koşullara göre belge verme", () => {
  it("katılım belgesi yalnızca devam eşiğini sağlayana verilir; nedenler gösterilir", async () => {
    const b = await board("PARTICIPANT");
    expect(b.eligible.map((c) => c.userId)).toEqual([id.p1]);
    expect(b.others.map((c) => c.reason).sort()).toEqual(["Devam oranı %0; en az %80 gerekiyor.", "Devam oranı %50; en az %80 gerekiyor."]);
    expect(await issueEligible(await as("org"), eventId, "PARTICIPANT", IP)).toBe(1);
    const [c] = await active("PARTICIPANT");
    expect(c).toMatchObject({ userId: id.p1, recipientName: "p1 Test", issuedById: id.org, title: "Katılım Belgesi" });
    expect(c.body).toContain("%100 devam oranıyla");
    expect(c.number).toMatch(/^BGJ30-/);
    cert.p1 = c;
    expect(await db.notification.count({ where: { userId: id.p1, kind: "certificate" } })).toBe(1);
    expect(await db.emailOutbox.count({ where: { eventId, template: "certificate_issued" } })).toBe(1);
  });
  it("aynı kişiye ikinci geçerli belge verilemez; eş zamanlı istekler tek belge üretir", async () => {
    const org = await as("org");
    expect(await issueEligible(org, eventId, "PARTICIPANT", IP)).toBe(0);
    await expect(issueOne(org, eventId, "PARTICIPANT", id.p1, "", undefined, IP)).rejects.toThrow(/zaten var/);
    const r = await Promise.all([issueEligible(org, eventId, "JURY", IP), issueEligible(org, eventId, "JURY", IP), issueEligible(org, eventId, "JURY", IP)]);
    expect(r.reduce((a, b) => a + b, 0)).toBe(1);
    expect((await active("JURY")).map((c) => c.userId)).toEqual([id.jury]); // değerlendirme yapmayan jüri üyesi almaz
  });
  it("eğitmen ve yardımcı eğitmen belgesi: süre onaylandıysa gerçekleşen, yoksa planlanan süreden", async () => {
    const org = await as("org");
    await issueEligible(org, eventId, "INSTRUCTOR", IP);
    await issueEligible(org, eventId, "ASSISTANT_INSTRUCTOR", IP);
    expect((await active("INSTRUCTOR")).map((c) => [c.userId, c.body.includes("2 eğitimde toplam 3,5 saat")])).toEqual([[id.trainer, true]]); // 120 + 90 dk
    expect((await active("ASSISTANT_INSTRUCTOR")).map((c) => [c.userId, c.body.includes("1 eğitimde, toplam 2 saat")])).toEqual([[id.assistant, true]]);
  });
  it("koşulu sağlamayana yalnızca gerekçeyle istisna yapılır", async () => {
    const org = await as("org");
    await expect(issueOne(org, eventId, "PARTICIPANT", id.p2, "", undefined, IP)).rejects.toThrow(/%50; en az %80.*gerekçe yazın/);
    await expect(issueOne(org, eventId, "PARTICIPANT", id.outsider, "", "tanıdık", IP)).rejects.toThrow(/bulunamadı/); // etkinlikte olmayan kişi
    cert.p2 = await issueOne(org, eventId, "PARTICIPANT", id.p2, "", "Sağlık raporu sonradan iletildi", IP);
    expect((await db.certificate.findUniqueOrThrow({ where: { id: cert.p2.id } })).overrideNote).toBe("Sağlık raporu sonradan iletildi");
  });
  it("ödül belgesi sonuçlar açıklanmadan verilemez, kazananlar panoda da görünmez", async () => {
    const org = await as("org");
    expect((await board("AWARD")).eligible).toEqual([]);
    expect(await issueEligible(org, eventId, "AWARD", IP)).toBe(0);
    await expect(issueOne(org, eventId, "AWARD", id.p1, id.award, "erken", IP)).rejects.toThrow(/bulunamadı/);
    await db.event.update({ where: { id: eventId }, data: { resultsFinalizedAt: new Date(), resultsAt: new Date(Date.now() - 1000) } });
    expect(await issueEligible(org, eventId, "AWARD", IP)).toBe(2); // takımın iki üyesi
    const c = await active("AWARD");
    expect(c.map((x) => x.userId).sort()).toEqual([id.p1, id.p2].sort());
    expect(c[0].body).toContain("“Belge Oyunu” oyunuyla “Şampiyonlar – Birincilik”");
  });
});

describe("22 — iptal edilen belge geçersizdir", () => {
  it("geçerli belge doğrulanır; yalnızca belgede yazan bilgiler döner", async () => {
    const r = await verifyCertificate(cert.p1.number.toLowerCase().replace(/-/g, " "), VERIFY_IP);
    expect(r).toMatchObject({ status: "valid", recipientName: "p1 Test", title: "Katılım Belgesi", number: cert.p1.number });
    expect(JSON.stringify(r)).not.toMatch(/@|studentNo|userId/);
    expect(JSON.stringify(r)).not.toContain(id.p1);
  });
  it("iptali yalnızca organizatör, gerekçeyle yapar", async () => {
    for (const k of ["p1", "jury", "otherOrg"]) await expect(revokeCertificate(await as(k), cert.p1.id, "geçerli bir gerekçe", IP), k).rejects.toThrow(/bulunamadı/);
    await expect(revokeCertificate(await as("org"), cert.p1.id, "  x ", IP)).rejects.toThrow(/gerekçesi/);
    expect(await verifyCertificate(cert.p1.number, VERIFY_IP)).toMatchObject({ status: "valid" });
  });
  it("iptal sonrası doğrulama geçersiz der, ad ve gerekçe sızmaz; sahibi PDF'i indiremez", async () => {
    const org = await as("org");
    await revokeCertificate(org, cert.p1.id, "Ad yanlış yazılmış", IP);
    const r = await verifyCertificate(cert.p1.number, VERIFY_IP);
    expect(r.status).toBe("revoked");
    expect(JSON.stringify(r)).not.toMatch(/p1 Test|yanlış yazılmış/);
    await expect(certificatePdf(await as("p1"), cert.p1.id)).rejects.toThrow(/iptal edildi/);
    expect((await certificatePdf(org, cert.p1.id)).pdf.subarray(0, 5).toString()).toBe("%PDF-");
    await expect(revokeCertificate(org, cert.p1.id, "ikinci kez iptal", IP)).rejects.toThrow(/zaten iptal/);
    expect(await db.auditLog.findFirst({ where: { action: "certificate.revoke", entityId: cert.p1.id } })).toMatchObject({ meta: { reason: "Ad yanlış yazılmış" } });
  });
  it("iptal edilen belge toplu/otomatik verilmez; elle, yeni numarayla yeniden verilir ve eskisi geçersiz kalır", async () => {
    const org = await as("org");
    expect(await issueEligible(org, eventId, "PARTICIPANT", IP)).toBe(0);
    expect((await board("PARTICIPANT")).others.find((c) => c.userId === id.p1)).toMatchObject({ reason: null, wasRevoked: true });
    const fresh = await issueOne(org, eventId, "PARTICIPANT", id.p1, "", undefined, IP);
    expect(fresh.number).not.toBe(cert.p1.number);
    expect((await verifyCertificate(fresh.number, VERIFY_IP)).status).toBe("valid");
    expect((await verifyCertificate(cert.p1.number, VERIFY_IP)).status).toBe("revoked");
    const mine = await listMyCertificates(await as("p1")); // geçmiş belgeler iptal edileniyle birlikte görünür
    expect(mine.filter((c) => c.title === "Katılım Belgesi").map((c) => !!c.revokedAt)).toEqual([false, true]);
    cert.p1 = fresh;
  });
  it("biçimi bozuk numara ayrı, olmayan numara ayrı sonuç verir; numara taraması engellenir", async () => {
    expect(await verifyCertificate("BGJ30-0000-0000-000X", VERIFY_IP)).toEqual({ status: "invalid_format" });
    const missing = "BGJ30-0000-0000-000Y"; // denetim simgesi: 30 mod 32 → Y
    for (let i = 0; i < 20; i++) expect((await verifyCertificate(missing, VERIFY_IP)).status).toBe("not_found");
    expect(await verifyCertificate(missing, VERIFY_IP)).toEqual({ status: "rate_limited" });
    expect((await verifyCertificate(cert.p1.number, "10.255.255.1")).status).toBe("valid"); // başka adres etkilenmez
  });
});

describe("PDF erişimi ve değişmezlik", () => {
  it("PDF'i yalnızca sahibi ve organizatör alır (IDOR)", async () => {
    for (const k of ["p2", "jury", "outsider", "otherOrg"]) await expect(certificatePdf(await as(k), cert.p1.id), k).rejects.toThrow(/bulunamadı/);
    const { pdf, filename } = await certificatePdf(await as("p1"), cert.p1.id);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(filename).toBe(`belge-${cert.p1.number}.pdf`);
    expect((pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length).toBe(1); // tek sayfa
  });
  it("şablon ya da kişinin adı sonradan değişse de verilmiş belge değişmez", async () => {
    const before = await db.certificate.findUniqueOrThrow({ where: { id: cert.p1.id } });
    await save("PARTICIPANT", { title: "Yeni Başlık", design: "classic", signer1Name: "Yeni İmza" });
    await db.user.update({ where: { id: id.p1 }, data: { firstName: "Değişti" } });
    expect(await db.certificate.findUniqueOrThrow({ where: { id: cert.p1.id } })).toEqual(before);
    expect((await previewPdf(await as("org"), eventId, "PARTICIPANT")).pdf.length).toBeGreaterThan(5000);
  });
  it("şablon koşulları etkilidir: kapalı tür verilmez, oyun teslimi şartı aranır", async () => {
    await save("PARTICIPANT", { enabled: false });
    await expect(issueEligible(await as("org"), eventId, "PARTICIPANT", IP)).rejects.toThrow(/kapalı/);
    await save("PARTICIPANT", { minAttendance: 0, requireSubmission: true });
    expect((await board("PARTICIPANT")).others.map((c) => [c.userId, c.reason])).toEqual([[id.p3, "Takımı oyun teslim etmedi."]]);
  });
});

describe("otomatik verme", () => {
  it("yalnızca açıkken çalışır; tekrar ve eş zamanlı çalışmada mükerrer belge ve e-posta üretmez", async () => {
    await save("PARTICIPANT", { minAttendance: 0 });
    expect(await runAutoIssue(new Date(), eventId)).toBe(0); // autoIssue kapalı
    await save("PARTICIPANT", { minAttendance: 0, autoIssue: true });
    const mails = await db.emailOutbox.count({ where: { eventId, template: "certificate_issued" } });
    const [a, b] = await Promise.all([runAutoIssue(new Date(), eventId), runAutoIssue(new Date(), eventId)]);
    expect(a + b).toBe(1);
    expect(await runAutoIssue(new Date(), eventId)).toBe(0);
    expect(await db.emailOutbox.count({ where: { eventId, template: "certificate_issued" } })).toBe(mails + 1);
    expect(await db.certificate.findFirst({ where: { eventId, userId: id.p3 } })).toMatchObject({ issuedById: null, revokedAt: null });
  });
  it("otomatik görev iptal edilen belgeyi geri getirmez", async () => {
    const c = await db.certificate.findFirstOrThrow({ where: { eventId, userId: id.p3 } });
    await revokeCertificate(await as("org"), c.id, "Yanlışlıkla verildi", IP);
    expect(await runAutoIssue(new Date(), eventId)).toBe(0);
    expect(await db.certificate.count({ where: { eventId, userId: id.p3, revokedAt: null } })).toBe(0);
  });
  it("etkinlik kopyalanınca şablonlar da kopyalanır, otomatik verme kapalı başlar", async () => {
    const copy = await createEvent(await as("org"), { name: `Kopya ${f.run}`, year: 2031, copyFromId: eventId }, IP);
    try {
      expect(await db.certificateTemplate.findMany({ where: { eventId: copy.id } })).toMatchObject([{ kind: "PARTICIPANT", minAttendance: 0, autoIssue: false }]);
    } finally {
      await db.event.delete({ where: { id: copy.id } });
    }
  });
});
