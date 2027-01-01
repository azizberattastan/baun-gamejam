/**
 * Kritik kabul testleri 05, 06, 07 ve 21 — gerçek veritabanında.
 *   05  Geçici kimlik bilgisi yeniden kullanılamaz.
 *   06  Başkasının transkriptine erişim engellenir.
 *   07  Yetkisiz etkinliğe erişim engellenir.
 *   21  GitHub kesintisinde sistem çalışmaya devam eder.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { verifyPassword } from "@/lib/auth/password";
import { sha256 } from "@/lib/crypto";
import { getCertificateBoard } from "@/server/services/certificates";
import { consumeToken, issueToken, setPasswordWithToken, verifyEmailWithToken } from "@/server/services/credentials";
import { addMember, saveCriteria, updateGeneral } from "@/server/services/event-admin";
import { listSponsorsAdmin } from "@/server/services/event-content";
import { getPublicEventBySlug } from "@/server/services/events";
import { privateFileFor } from "@/server/services/file-access";
import { fetchGithubSummary } from "@/server/services/github";
import { listTemplates } from "@/server/services/mailer";
import { moderationQueue } from "@/server/services/media";
import { getSelectionBoard } from "@/server/services/selection";
import { listEarnings, trainingAccess } from "@/server/services/training";
import { DAY, IP, createFactory, db } from "../support/factory";

const f = createFactory("kt");
const id: Record<string, string> = {};
const as = (k: string) => f.as(id[k]);
let eventA = "", eventB = "", draft = "", draftSlug = "";
const NEW_PASSWORD = "Yeni-Sifre-2027";

beforeAll(async () => {
  eventA = await f.event("a");
  eventB = await f.event("b");
  draft = await f.event("taslak", { status: "DRAFT" });
  draftSlug = (await db.event.findUniqueOrThrow({ where: { id: draft } })).slug;
  for (const k of ["orgA", "orgB", "admin", "owner", "peer", "trainerA", "juryA"]) id[k] = await f.user(k);
  await db.user.update({ where: { id: id.admin }, data: { isSystemAdmin: true } });
  await f.member(eventA, id.orgA, "ORGANIZER");
  await f.member(draft, id.orgA, "ORGANIZER");
  await f.member(eventB, id.orgB, "ORGANIZER");
  await f.member(eventA, id.trainerA, "INSTRUCTOR");
  await f.member(eventA, id.juryA, "JURY");
  id.partA = await f.participant(eventA, "partA", "PROGRAMMER");
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await f.cleanup();
});

describe("kabul testi 05 — geçici kimlik bilgisi yeniden kullanılamaz", () => {
  it("organizatörün eklediği yeni ekip üyesi aktivasyon bağlantısıyla şifresini bir kez belirler", async () => {
    const email = `${f.run}.yeni@balikesir.edu.tr`;
    await addMember(await as("orgA"), eventA, { email, firstName: "Yeni", lastName: "Eğitmen", role: "INSTRUCTOR" }, IP);
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    id.invited = user.id;
    expect(user.mustChangePassword).toBe(true);
    // Veritabanında bağlantının kendisi değil, yalnızca özeti durur; e-postadaki bağlantı özetle eşleşir.
    const mail = await db.emailOutbox.findFirstOrThrow({ where: { to: email, template: "activation" } });
    const token = mail.body.match(/token=([A-Za-z0-9_-]+)/)![1];
    const row = await db.authToken.findUniqueOrThrow({ where: { tokenHash: sha256(token) } });
    expect(row).toMatchObject({ type: "ACTIVATION", usedAt: null });
    expect(JSON.stringify(row)).not.toContain(token);

    expect(await setPasswordWithToken(token, NEW_PASSWORD, IP)).toBe(true);
    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.mustChangePassword).toBe(false);
    expect(after.emailVerifiedAt).not.toBeNull();
    expect(await verifyPassword(NEW_PASSWORD, after.passwordHash)).toBe(true);

    // Aynı bağlantı ikinci kez kullanılamaz: şifre DEĞİŞMEZ.
    expect(await setPasswordWithToken(token, "Saldirgan-Sifre-1", IP)).toBe(false);
    const again = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(await verifyPassword(NEW_PASSWORD, again.passwordHash)).toBe(true);
    expect(await verifyPassword("Saldirgan-Sifre-1", again.passwordHash)).toBe(false);
    await db.emailOutbox.deleteMany({ where: { to: email } });
    await db.user.delete({ where: { id: user.id } });
  });

  it("aynı bağlantıyla eş zamanlı iki istekten yalnızca biri başarılı olur", async () => {
    const token = await issueToken(id.peer, "PASSWORD_RESET", 60_000);
    const results = await Promise.all([consumeToken(token, "PASSWORD_RESET"), consumeToken(token, "PASSWORD_RESET"), consumeToken(token, "PASSWORD_RESET")]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("süresi dolmuş, yanlış türde ya da uydurma bağlantı kabul edilmez", async () => {
    const expired = await issueToken(id.peer, "PASSWORD_RESET", -1000);
    expect(await setPasswordWithToken(expired, NEW_PASSWORD, IP)).toBe(false);
    const verify = await issueToken(id.peer, "EMAIL_VERIFY", 60_000);
    // E-posta doğrulama bağlantısıyla şifre belirlenemez
    expect(await setPasswordWithToken(verify, NEW_PASSWORD, IP)).toBe(false);
    expect(await verifyEmailWithToken(verify, IP)).toBe(true);
    expect(await verifyEmailWithToken(verify, IP)).toBe(false);
    expect(await setPasswordWithToken("a".repeat(43), NEW_PASSWORD, IP)).toBe(false);
    expect(await setPasswordWithToken("", NEW_PASSWORD, IP)).toBe(false);
  });

  it("yeni bağlantı istenince eskisi geçersiz olur; başarılı sıfırlama açık oturumları kapatır", async () => {
    const first = await issueToken(id.peer, "PASSWORD_RESET", 60_000);
    const second = await issueToken(id.peer, "PASSWORD_RESET", 60_000);
    await db.session.create({ data: { id: sha256(`${f.run}-eski-oturum`), userId: id.peer, expiresAt: new Date(Date.now() + DAY) } });
    expect(await setPasswordWithToken(first, NEW_PASSWORD, IP)).toBe(false);
    expect(await setPasswordWithToken(second, NEW_PASSWORD, IP)).toBe(true);
    expect((await db.session.findUniqueOrThrow({ where: { id: sha256(`${f.run}-eski-oturum`) } })).revokedAt).not.toBeNull();
  });

  it("pasif hesabın bağlantısı şifre belirlemez", async () => {
    const token = await issueToken(id.peer, "PASSWORD_RESET", 60_000);
    await db.user.update({ where: { id: id.peer }, data: { isActive: false } });
    expect(await setPasswordWithToken(token, "Baska-Sifre-2027", IP)).toBe(false);
    await db.user.update({ where: { id: id.peer }, data: { isActive: true } });
  });
});

describe("kabul testi 06 — başkasının transkriptine erişim engellenir", () => {
  let fileId = "";
  beforeAll(async () => {
    const appId = await f.application(eventA, id.owner);
    fileId = (await db.application.findUniqueOrThrow({ where: { id: appId } })).transcriptFileId;
  });

  it("sahibi, etkinliğin organizatörü ve sistem yöneticisi açabilir", async () => {
    expect((await privateFileFor(await as("owner"), fileId))?.viaOwnership).toBe(true);
    expect((await privateFileFor(await as("orgA"), fileId))?.viaOwnership).toBe(false);
    expect(await privateFileFor(await as("admin"), fileId)).not.toBeNull();
  });

  it("başka öğrenci, başka etkinliğin organizatörü, aynı etkinliğin eğitmeni/jürisi/katılımcısı ve ziyaretçi açamaz", async () => {
    for (const k of ["peer", "orgB", "trainerA", "juryA", "partA"]) expect(await privateFileFor(await as(k), fileId), k).toBeNull();
    expect(await privateFileFor(null, fileId)).toBeNull();
  });

  it("var olmayan dosya ile yetkisiz dosya aynı yanıtı verir (varlık sızdırılmaz)", async () => {
    const missing = await privateFileFor(await as("peer"), "yokboylebirdosya000000000");
    const forbidden = await privateFileFor(await as("peer"), fileId);
    expect(missing).toBeNull();
    expect(forbidden).toBeNull();
  });

  it("transkript olmayan dosyalar bu yoldan sunulmaz; içeriği silinmiş dosya kimseye sunulmaz", async () => {
    const other = await db.storedFile.create({ data: { ownerId: id.owner, kind: "media", originalName: "f.webp", storedName: `${f.run}-m.webp`, mimeType: "image/webp", size: 1, sha256: "x" } });
    expect(await privateFileFor(await as("owner"), other.id)).toBeNull();
    await db.storedFile.update({ where: { id: fileId }, data: { purgedAt: new Date() } });
    expect(await privateFileFor(await as("owner"), fileId)).toBeNull();
    expect(await privateFileFor(await as("admin"), fileId)).toBeNull();
    await db.storedFile.update({ where: { id: fileId }, data: { purgedAt: null } });
  });
});

describe("kabul testi 07 — yetkisiz etkinliğe erişim engellenir", () => {
  it("başka etkinliğin organizatörü bu etkinliğin yönetim verilerini okuyamaz", async () => {
    const intruder = await as("orgB");
    await expect(getSelectionBoard(intruder, eventA)).rejects.toThrow();
    // Hakediş listesi organizatör olmayana yalnızca KENDİ kayıtlarını verir: başkasının etkinliğinde boş döner.
    expect(await listEarnings(intruder, eventA)).toEqual({ organizer: false, rows: [] });
    await expect(listSponsorsAdmin(intruder, eventA)).rejects.toThrow("yetkiniz yok");
    await expect(getCertificateBoard(intruder, eventA, "PARTICIPANT")).rejects.toThrow();
    await expect(moderationQueue(intruder, eventA)).rejects.toThrow();
    await expect(listTemplates(intruder, eventA)).rejects.toThrow();
  });

  it("başka etkinliğin organizatörü bu etkinliği değiştiremez", async () => {
    const intruder = await as("orgB");
    const before = await db.event.findUniqueOrThrow({ where: { id: eventA } });
    await expect(updateGeneral(intruder, eventA, { name: "Ele geçirildi", year: 2030, description: "x".repeat(20), location: "y", contactEmail: "z@example.com", status: "ARCHIVED" }, IP)).rejects.toThrow("yetkiniz yok");
    await expect(saveCriteria(intruder, eventA, [{ name: "Sahte", weight: 100, maxScore: 10 }], IP)).rejects.toThrow("yetkiniz yok");
    await expect(addMember(intruder, eventA, { email: `${f.run}.orgB@ogr.balikesir.edu.tr`, role: "ORGANIZER" }, IP)).rejects.toThrow("yetkiniz yok");
    const after = await db.event.findUniqueOrThrow({ where: { id: eventA } });
    expect(after).toMatchObject({ name: before.name, status: before.status });
    expect(await db.eventMember.count({ where: { eventId: eventA, userId: id.orgB } })).toBe(0);
  });

  it("eğitmen, jüri ve katılımcı rolleri organizatör işlemlerini yapamaz", async () => {
    for (const k of ["trainerA", "juryA", "partA"]) {
      await expect(getSelectionBoard(await as(k), eventA), k).rejects.toThrow();
      await expect(listSponsorsAdmin(await as(k), eventA), k).rejects.toThrow("yetkiniz yok");
    }
  });

  it("bir etkinliğin katılımcısı başka etkinliğin eğitimine erişemez", async () => {
    const t = await db.training.create({ data: { eventId: eventB, title: "B eğitimi", location: "Lab", startsAt: new Date(Date.now() + DAY), plannedMinutes: 60, qrSecret: "x" } });
    expect(await trainingAccess(await as("partA"), t)).toEqual({ organizer: false, trainer: false, participant: false });
    expect(await trainingAccess(await as("trainerA"), t)).toEqual({ organizer: false, trainer: false, participant: false });
    expect((await trainingAccess(await as("orgB"), t)).organizer).toBe(true);
  });

  it("taslak etkinlik ziyaretçiye ve başka organizatöre görünmez; kendi organizatörü ön izler", async () => {
    expect(await getPublicEventBySlug(draftSlug)).toBeNull();
    expect(await getPublicEventBySlug(draftSlug, [eventB])).toBeNull();
    expect(await getPublicEventBySlug(draftSlug, [])).toBeNull();
    expect((await getPublicEventBySlug(draftSlug, [draft]))?.id).toBe(draft);
  });

  it("sistem yöneticisi tüm etkinliklere erişir", async () => {
    await expect(getSelectionBoard(await as("admin"), eventA)).resolves.toBeTruthy();
    await expect(listSponsorsAdmin(await as("admin"), eventB)).resolves.toEqual([]);
  });
});

describe("kabul testi 21 — GitHub kesintisinde sistem çalışır", () => {
  const profile = "https://github.com/arda-yildiz";
  afterEach(() => vi.unstubAllGlobals());

  it("bağlantı hatası, zaman aşımı, 5xx ve hız sınırı yanıtında hata fırlatmaz; özet yerine null döner", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    await expect(fetchGithubSummary(profile)).resolves.toBeNull();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("The operation was aborted due to timeout", "TimeoutError")));
    await expect(fetchGithubSummary(profile)).resolves.toBeNull();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Service Unavailable", { status: 503 })));
    await expect(fetchGithubSummary(profile)).resolves.toBeNull();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"message":"API rate limit exceeded"}', { status: 403 })));
    await expect(fetchGithubSummary(profile)).resolves.toBeNull();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>bozuk yanıt</html>", { status: 200 })));
    await expect(fetchGithubSummary(profile)).resolves.toBeNull();
  });

  it("GitHub yokken aday seçim panosu ve başvuru verisi normal çalışır", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    const board = await getSelectionBoard(await as("orgA"), eventA);
    expect(board).toBeTruthy();
    expect(await db.application.count({ where: { eventId: eventA } })).toBeGreaterThan(0);
  });

  it("GitHub çalışırken özet üretilir; yalnızca github.com profil adresi için istek atılır (SSRF engeli)", async () => {
    const spy = vi.fn(async (url: string) =>
      new Response(JSON.stringify(String(url).includes("/repos")
        ? [{ name: "jam-oyunu", stargazers_count: 3, language: "C#", fork: false }, { name: "catal", stargazers_count: 9, language: "Go", fork: true }]
        : { login: "arda-yildiz", name: "Arda", public_repos: 4, followers: 2, created_at: "2023-01-01T00:00:00Z" }), { status: 200 }));
    vi.stubGlobal("fetch", spy);
    const s = await fetchGithubSummary(profile);
    expect(s).toMatchObject({ login: "arda-yildiz", publicRepos: 4, topLanguages: ["C#"] });
    expect(s!.recentRepos.map((r) => r.name)).toEqual(["jam-oyunu"]);
    expect(spy.mock.calls.every(([u]) => String(u).startsWith("https://api.github.com/users/arda-yildiz"))).toBe(true);

    spy.mockClear();
    for (const bad of ["http://169.254.169.254/latest/meta-data", "https://github.com.evil.io/arda", "https://github.com/arda/../../admin", "https://evil.io/?x=github.com/arda", "javascript:alert(1)", null]) {
      expect(await fetchGithubSummary(bad)).toBeNull();
    }
    expect(spy).not.toHaveBeenCalled();
  });
});
