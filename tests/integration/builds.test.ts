/**
 * Oyun dosyası ve görsel yükleme, yalıtılmış oynatma — gerçek veritabanı ve disk üzerinde.
 */
import { existsSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { GET as playRoute } from "@/app/play/[token]/[...path]/route";
import { deleteMedia } from "@/lib/files";
import { isSameOrigin } from "@/lib/http";
import { addGameImage, getPublishedGame, mediaForViewer, removeGameImage, saveGame, setPublished, submitVersion } from "@/server/services/jam";
import { DAY, IP, createFactory, db } from "../support/factory";

const f = createFactory("bd");
const HOUR = 3_600_000;
const GAMES_DIR = path.join(process.cwd(), "storage", "games");
let eventId = "";
let teamId = "";
const id: Record<string, string> = {};

const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
const GOOD = { "index.html": "<!doctype html><title>Oyun</title><script src='js/game.js'></script>", "js/game.js": "console.log('oyun')", "assets/veri.json": "{}" };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(32).fill(0)]);
const image = (bytes: Uint8Array | string, name = "gorsel.png") => new File([bytes as BlobPart], name, { type: "image/png" });
const play = (token: string, ...segments: string[]) =>
  playRoute(new Request(`http://localhost/play/${token}/${segments.join("/")}`), { params: Promise.resolve({ token, path: segments }) });
const tmpDirs = () => (existsSync(GAMES_DIR) ? readdirSync(GAMES_DIR).filter((d) => d.startsWith("tmp-")) : []);
const submissionCount = () => db.gameSubmission.count({ where: { game: { teamId } } });

beforeAll(async () => {
  eventId = await f.event("derleme", { jamStart: new Date(Date.now() - HOUR), jamEnd: new Date(Date.now() + DAY) });
  id.org = await f.user("org");
  id.outsider = await f.user("outsider");
  await f.member(eventId, id.org, "ORGANIZER");
  id.p1 = await f.participant(eventId, "p1", "PROGRAMMER");
  id.d1 = await f.participant(eventId, "d1", "DESIGNER");
  id.other = await f.participant(eventId, "other", "PROGRAMMER");
  teamId = (await db.team.create({ data: { eventId, name: "Derleme Takımı", members: { create: [{ eventId, userId: id.p1, category: "PROGRAMMER" }, { eventId, userId: id.d1, category: "DESIGNER" }] } } })).id;
  await db.team.create({ data: { eventId, name: "Diğer Takım", members: { create: [{ eventId, userId: id.other, category: "PROGRAMMER" }] } } });
  await saveGame(await f.as(id.p1), teamId, { title: `Derleme Oyunu ${f.run}`, description: "Entegrasyon testi için örnek oyun kaydı.", credits: [] }, IP);
});

afterAll(async () => {
  const subs = await db.gameSubmission.findMany({ where: { game: { eventId } }, select: { id: true } });
  for (const s of subs) await rm(path.join(GAMES_DIR, s.id), { recursive: true, force: true });
  const images = await db.gameImage.findMany({ where: { game: { eventId } }, select: { file: { select: { storedName: true } } } });
  for (const im of images) await deleteMedia(im.file.storedName);
  await db.game.deleteMany({ where: { eventId } });
  await f.cleanup();
});

describe("HTML5 derleme yükleme", () => {
  it("dosya da bağlantı da yoksa teslim reddedilir", async () => {
    await expect(submitVersion(await f.as(id.p1), teamId, {}, IP)).rejects.toThrow(/yükleyin ya da indirme bağlantısı/);
  });
  it("geçerli derleme açılır, sürüm oynanabilir olur", async () => {
    expect(await submitVersion(await f.as(id.p1), teamId, { build: zip(GOOD), notes: "ilk derleme" }, IP)).toBe(1);
    const sub = await db.gameSubmission.findFirstOrThrow({ where: { game: { teamId }, version: 1 } });
    expect(sub.playToken).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(sub.buildFiles).toBe(3);
    expect(existsSync(path.join(GAMES_DIR, sub.id, "index.html"))).toBe(true);
    expect(existsSync(path.join(GAMES_DIR, sub.id, "js", "game.js"))).toBe(true);
    expect(tmpDirs()).toEqual([]);
  });
  it("üst klasörlü zip'te klasör atılır", async () => {
    await submitVersion(await f.as(id.d1), teamId, { build: zip({ "oyun/index.html": "<p>v2</p>", "oyun/a.js": "1" }) }, IP);
    const sub = await db.gameSubmission.findFirstOrThrow({ where: { game: { teamId }, version: 2 } });
    expect(existsSync(path.join(GAMES_DIR, sub.id, "index.html"))).toBe(true);
  });

  const rejected: [string, Uint8Array, RegExp][] = [
    ["çalıştırılabilir dosya (.exe)", zip({ ...GOOD, "kur.exe": "MZ" }), /İzin verilmeyen dosya türü/],
    ["sunucu betiği (.php)", zip({ ...GOOD, "arka-kapi.php": "<?php system($_GET['c']); ?>" }), /İzin verilmeyen dosya türü/],
    ["dizin dışına çıkan yol (zip slip)", zip({ ...GOOD, "../../../kotu.js": "x" }), /Güvenli olmayan dosya yolu/],
    ["gizli dosya", zip({ ...GOOD, ".env": "SIR=1" }), /Güvenli olmayan dosya yolu/],
    ["index.html içermeyen zip", zip({ "oyun.html": "<p>x</p>" }), /index\.html/],
    ["zip olmayan dosya", strToU8("bu bir zip değil, yalnızca adı zip"), /geçerli bir zip değil/],
    ["bozuk zip", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8]), /okunamadı|boş|açılamadı/],
  ];
  it.each(rejected)("19 — %s reddedilir; kayıt da dosya da oluşmaz", async (_label, bytes, message) => {
    const before = await submissionCount();
    await expect(submitVersion(await f.as(id.p1), teamId, { build: bytes }, IP)).rejects.toThrow(message);
    expect(await submissionCount()).toBe(before);
    expect(tmpDirs()).toEqual([]);
  });
  it("takım dışından biri derleme yükleyemez", async () => {
    await expect(submitVersion(await f.as(id.other), teamId, { build: zip(GOOD) }, IP)).rejects.toThrow(/bulunamadı/);
    await expect(submitVersion(await f.as(id.org), teamId, { build: zip(GOOD) }, IP)).rejects.toThrow(/takım üyeleri/);
  });
});

describe("23 — HTML5 oyun yalıtılmış sunulur", () => {
  let token = "";
  beforeAll(async () => {
    token = (await db.gameSubmission.findFirstOrThrow({ where: { game: { teamId }, version: 1 } })).playToken!;
  });
  it("dosyalar sandbox CSP ile, çerez gerektirmeden sunulur", async () => {
    const res = await play(token, "index.html");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/html/);
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toMatch(/^sandbox allow-scripts/);
    // Aynı kökene erişim, form, açılır pencere ve üst pencere yönlendirme izinleri VERİLMEZ
    expect(csp).not.toMatch(/allow-same-origin|allow-forms|allow-popups|allow-top-navigation/);
    expect(csp).toContain("connect-src 'self' data: blob:"); // yalnızca kendi dosyaları: dış sunucuya veri gönderemez
    expect(csp).not.toMatch(/https?:|\*/);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await res.text()).toContain("js/game.js");
  });
  it("alt klasördeki dosya doğru türle sunulur", async () => {
    const res = await play(token, "js", "game.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/javascript/);
    expect(res.headers.get("content-security-policy")).toMatch(/^sandbox/);
  });
  it("derleme klasörünün dışına çıkılamaz; bilinmeyen anahtar ve olmayan dosya 404 döner", async () => {
    for (const segments of [["..", "..", "private", "x.pdf"], ["%2e%2e", "%2e%2e", "media", "a.png"], ["js", "..", "..", "index.html"], ["a%2f..%2f..%2findex.html"], ["yok.js"], ["index.exe"]]) {
      const res = await play(token, ...segments);
      expect(res.status, segments.join("/")).toBe(404);
      expect(res.headers.get("content-security-policy")).toBe("sandbox");
    }
    expect((await play("x".repeat(43), "index.html")).status).toBe(404);
    expect((await play("../../etc", "index.html")).status).toBe(404);
  });
  it("başka sürümün dosyası o sürümün anahtarı olmadan okunamaz", async () => {
    const v2 = await db.gameSubmission.findFirstOrThrow({ where: { game: { teamId }, version: 2 } });
    expect(v2.playToken).not.toBe(token);
    expect((await play(token, "a.js")).status).toBe(404); // a.js yalnızca v2'de var
    expect((await play(v2.playToken!, "a.js")).status).toBe(200);
  });
});

describe("görsel yükleme", () => {
  it("19 — görsel gibi adlandırılmış zararlı içerik reddedilir", async () => {
    const p1 = await f.as(id.p1);
    await expect(addGameImage(p1, teamId, "COVER", image("<script>alert(1)</script>"), IP)).rejects.toThrow(/PNG, JPEG, GIF veya WebP/);
    await expect(addGameImage(p1, teamId, "COVER", image("<svg onload='alert(1)' xmlns='http://www.w3.org/2000/svg'/>", "logo.svg"), IP)).rejects.toThrow(/PNG, JPEG/);
    await expect(addGameImage(p1, teamId, "SCREENSHOT", image(new Uint8Array(5 * 1024 * 1024 + 1)), IP)).rejects.toThrow(/5 MB/);
    expect(await db.gameImage.count({ where: { game: { teamId } } })).toBe(0);
  });
  it("uzantı ve ad sunucuda üretilir; kullanıcının verdiği ad dosya yoluna girmez", async () => {
    await addGameImage(await f.as(id.p1), teamId, "COVER", image(PNG, "../../../kotu.php"), IP);
    const img = await db.gameImage.findFirstOrThrow({ where: { game: { teamId } }, include: { file: true } });
    expect(img.file.storedName).toMatch(/^[A-Za-z0-9_-]+\.png$/);
    expect(img.file.mimeType).toBe("image/png");
    expect(img.file.originalName).not.toMatch(/[\\/]/);
  });
  it("kapak tektir: yenisi eskisinin yerini alır ve eski dosya silinir", async () => {
    const old = await db.gameImage.findFirstOrThrow({ where: { game: { teamId }, kind: "COVER" }, include: { file: true } });
    await addGameImage(await f.as(id.d1), teamId, "COVER", image(PNG), IP);
    const covers = await db.gameImage.findMany({ where: { game: { teamId }, kind: "COVER" } });
    expect(covers).toHaveLength(1);
    expect(covers[0].id).not.toBe(old.id);
    expect(existsSync(path.join(process.cwd(), "storage", "media", old.file.storedName))).toBe(false);
  });
  it("en fazla 6 ekran görüntüsü eklenebilir; takım dışı ekleyemez ve silemez", async () => {
    const p1 = await f.as(id.p1);
    for (let i = 0; i < 6; i++) await addGameImage(p1, teamId, "SCREENSHOT", image(PNG), IP);
    await expect(addGameImage(p1, teamId, "SCREENSHOT", image(PNG), IP)).rejects.toThrow(/En fazla 6/);
    await expect(addGameImage(await f.as(id.other), teamId, "SCREENSHOT", image(PNG), IP)).rejects.toThrow(/bulunamadı/);
    const shot = await db.gameImage.findFirstOrThrow({ where: { game: { teamId }, kind: "SCREENSHOT" } });
    await expect(removeGameImage(await f.as(id.other), shot.id, IP)).rejects.toThrow(/bulunamadı/);
    await removeGameImage(p1, shot.id, IP);
    expect(await db.gameImage.count({ where: { game: { teamId }, kind: "SCREENSHOT" } })).toBe(5);
  });
  it("yayınlanmamış oyunun görselini yalnızca takım ve görevliler görür; yayınlanınca herkese açılır", async () => {
    const cover = await db.gameImage.findFirstOrThrow({ where: { game: { teamId }, kind: "COVER" } });
    expect(await mediaForViewer(null, cover.fileId)).toBeNull();
    expect(await mediaForViewer(await f.as(id.outsider), cover.fileId)).toBeNull();
    expect(await mediaForViewer(await f.as(id.other), cover.fileId)).toBeNull();
    expect(await mediaForViewer(await f.as(id.p1), cover.fileId)).toMatchObject({ isPublic: false, mimeType: "image/png" });
    expect(await mediaForViewer(await f.as(id.org), cover.fileId)).not.toBeNull();

    const game = await db.game.findUniqueOrThrow({ where: { teamId } });
    await setPublished(await f.as(id.org), game.id, true, IP);
    expect(await mediaForViewer(null, cover.fileId)).toMatchObject({ isPublic: true });
    const pub = (await getPublishedGame(game.slug))!;
    expect(pub.finalSubmission?.playToken).toBeTruthy();
    expect(pub.images.filter((i) => i.kind === "COVER")).toHaveLength(1);
  });
  it("oyun görseli olmayan dosyalar (ör. transkript) bu yoldan sunulmaz", async () => {
    const transcript = await db.storedFile.findFirstOrThrow({ where: { ownerId: id.p1, kind: "transcript" } });
    expect(await mediaForViewer(await f.as(id.p1), transcript.id)).toBeNull();
  });
});

describe("son tarih ve CSRF", () => {
  it("13 — süre dolduktan sonra derleme yüklenemez, görsel değiştirilemez; açılan dosyalar temizlenir", async () => {
    await db.event.update({ where: { id: eventId }, data: { jamStart: new Date(Date.now() - 2 * DAY), jamEnd: new Date(Date.now() - HOUR) } });
    const before = await submissionCount();
    await expect(submitVersion(await f.as(id.p1), teamId, { build: zip(GOOD) }, IP)).rejects.toThrow(/süresi doldu/);
    await expect(addGameImage(await f.as(id.p1), teamId, "SCREENSHOT", image(PNG), IP)).rejects.toThrow(/süresi doldu/);
    expect(await submissionCount()).toBe(before);
    expect(tmpDirs()).toEqual([]);
  });
  it("yükleme rotası yalnızca sitenin kendi kökeninden gelen isteği kabul eder", () => {
    const req = (headers: Record<string, string>) => new Request("http://localhost:3000/api/teams/x/build", { method: "POST", headers });
    expect(isSameOrigin(req({ origin: "http://localhost:3000", "x-forwarded-host": "localhost:3000" }))).toBe(true);
    expect(isSameOrigin(req({ origin: "https://kotu.example", "x-forwarded-host": "localhost:3000" }))).toBe(false);
    expect(isSameOrigin(req({ origin: "null", "x-forwarded-host": "localhost:3000" }))).toBe(false); // yalıtılmış oyun iframe'inden gelen istek
    expect(isSameOrigin(req({ "x-forwarded-host": "localhost:3000" }))).toBe(false);
  });
});
