/**
 * Medya ve sosyal paylaşım — gerçek veritabanı ve disk üzerinde: görünürlük izinleri, dosya güvenliği,
 * görsel optimizasyonu, beğeni/yorum/etiket, şikâyet ve moderasyon.
 */
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteMediaFiles, readMedia, readMediaRange, thumbNameOf } from "@/lib/files";
import { MEDIA_LIMITS } from "@/lib/media-rules";
import {
  addComment, createPost, deleteAlbum, deleteComment, deletePost, fileForViewer, galleryFacets, getPost, listGallery, moderationQueue, removeOwnTag,
  reportContent, resolveReports, saveAlbum, toggleLike, updatePost, wallFeed, type NewPost,
} from "@/server/services/media";
import { IP, createFactory, db } from "../support/factory";

const f = createFactory("md");
const MEDIA_DIR = path.join(process.cwd(), "storage", "media");
let eventId = "";
let otherEventId = "";
let draftEventId = "";
const id: Record<string, string> = {};
const post: Record<string, string> = {};
const files = () => (existsSync(MEDIA_DIR) ? readdirSync(MEDIA_DIR).length : 0);

let PHOTO: Uint8Array; // 3000×2000 JPEG, EXIF içinde konum ve telif bilgisi var
let SMALL: Uint8Array;
const MP4 = (() => {
  const b = new Uint8Array(6000);
  b.set([0, 0, 0, 0x18, ...Buffer.from("ftypisom"), 0, 0, 2, 0, ...Buffer.from("isomiso2")]);
  for (let i = 32; i < b.length; i++) b[i] = i % 251;
  return b;
})();
const input = (over: Partial<NewPost> = {}): NewPost => ({ bytes: SMALL, originalName: "foto.jpg", caption: "Jam'den bir kare", visibility: "PUBLIC", ...over });
const share = async (who: string, over: Partial<NewPost> = {}, ev = eventId) => (await createPost(await f.as(id[who]), ev, input(over), IP)).id;
const as = (who: string | null) => (who ? f.as(id[who]) : Promise.resolve(null));
const canSee = async (who: string | null, key: string) => !!(await getPost(await as(who), post[key]));
const status = async (key: string) => (await db.mediaPost.findUniqueOrThrow({ where: { id: post[key] } })).status;

beforeAll(async () => {
  PHOTO = new Uint8Array(await sharp({ create: { width: 3000, height: 2000, channels: 3, background: { r: 30, g: 120, b: 200 } } })
    .jpeg({ quality: 80 }).withExif({ IFD0: { Copyright: "GIZLI-TELIF", Artist: "Gizli Kişi" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "39/1 38/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "27/1 53/1 0/1" } }).toBuffer());
  SMALL = new Uint8Array(await sharp({ create: { width: 320, height: 200, channels: 3, background: "#22c55e" } }).png().toBuffer());

  eventId = await f.event("medya");
  otherEventId = await f.event("baska");
  draftEventId = await f.event("taslak", { status: "DRAFT" });
  for (const k of ["org", "jury", "outsider", "otherMember", "draftOrg"]) id[k] = await f.user(k);
  id.unverified = await f.user("unverified", { emailVerifiedAt: null });
  await f.member(eventId, id.org, "ORGANIZER");
  await f.member(eventId, id.jury, "JURY");
  await f.member(eventId, id.unverified, "PARTICIPANT");
  await f.member(otherEventId, id.otherMember, "PARTICIPANT");
  await f.member(draftEventId, id.draftOrg, "ORGANIZER");
  for (const k of ["p1", "p2", "p3", "p4"]) id[k] = await f.participant(eventId, k, "PROGRAMMER");
  id.team = (await db.team.create({ data: { eventId, name: "Medya Takımı", members: { create: [{ eventId, userId: id.p3, category: "PROGRAMMER" }] } } })).id;
  id.otherTeam = (await db.team.create({ data: { eventId: otherEventId, name: "Başka Takım", members: { create: [{ eventId: otherEventId, userId: id.otherMember, category: "PROGRAMMER" }] } } })).id;
});

afterAll(async () => {
  const events = [eventId, otherEventId, draftEventId];
  const stored = await db.storedFile.findMany({ where: { mediaPost: { eventId: { in: events } } }, select: { id: true, storedName: true } });
  await db.mediaPost.deleteMany({ where: { eventId: { in: events } } });
  await db.storedFile.deleteMany({ where: { id: { in: stored.map((s) => s.id) } } });
  for (const s of stored) await deleteMediaFiles(s.storedName);
  await f.cleanup();
});

describe("paylaşım ve dosya güvenliği", () => {
  it("yalnızca etkinlikte rolü olan, e-postası doğrulanmış kişi paylaşır; taslak etkinlikte paylaşım yapılamaz", async () => {
    const before = files();
    await expect(share("outsider")).rejects.toThrow(/bulunamadı/);
    await expect(share("otherMember")).rejects.toThrow(/bulunamadı/);
    await expect(share("unverified")).rejects.toThrow(/doğrulayın/);
    await expect(share("draftOrg", {}, draftEventId)).rejects.toThrow(/bulunamadı/);
    expect(await db.mediaPost.count({ where: { eventId: { in: [eventId, draftEventId] } } })).toBe(0);
    expect(files()).toBe(before);
  });
  it("19 — görsel/video gibi adlandırılmış zararlı içerik reddedilir; diskte ve veritabanında iz kalmaz", async () => {
    const before = files();
    const bad: [string, Uint8Array, RegExp][] = [
      ["tatil.png", new TextEncoder().encode("<html><script>alert(document.cookie)</script></html>".padEnd(200)), /Yalnızca fotoğraf/],
      ["logo.svg", new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>".padEnd(200)), /Yalnızca fotoğraf/],
      ["kur.mp4", new TextEncoder().encode("MZ\x90\x00 sahte çalıştırılabilir".padEnd(200)), /Yalnızca fotoğraf/],
      ["bozuk.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(300).fill(7)]), /işlenemedi/],
      ["bos.jpg", new Uint8Array(0), /Dosya boş/],
    ];
    for (const [name, bytes, message] of bad) await expect(share("p1", { bytes, originalName: name }), name).rejects.toThrow(message);
    expect(await db.mediaPost.count({ where: { eventId } })).toBe(0);
    expect(await db.storedFile.count({ where: { ownerId: id.p1, kind: { in: ["media", "video"] } } })).toBe(0);
    expect(files()).toBe(before);
  });
  it("fotoğraf yeniden kodlanır: konum ve diğer üstveri silinir, küçültülür, küçük kopyası üretilir", async () => {
    expect((await sharp(PHOTO).metadata()).exif).toBeDefined(); // kaynak dosyada üstveri VAR
    post.pub = await share("p1", { bytes: PHOTO, originalName: "../../../etc/passwd.php.jpg", caption: "  Açılış töreni  " });
    const p = await db.mediaPost.findUniqueOrThrow({ where: { id: post.pub }, include: { file: true } });
    expect(p).toMatchObject({ kind: "PHOTO", caption: "Açılış töreni", width: 1920, height: 1280, visibility: "PUBLIC", status: "VISIBLE" });
    expect(p.file.storedName).toMatch(/^[A-Za-z0-9_-]+\.webp$/); // ad ve uzantı sunucuda üretildi
    expect(p.file.originalName).not.toMatch(/[\\/]/);
    expect(p.file).toMatchObject({ kind: "media", mimeType: "image/webp" });

    const stored = await readMedia(p.file.storedName);
    const meta = await sharp(stored).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 1920, height: 1280 });
    expect(meta.exif).toBeUndefined();
    expect(stored.includes(Buffer.from("GIZLI-TELIF"))).toBe(false);
    expect(stored.length).toBeLessThan(PHOTO.length);
    const thumb = await sharp(await readMedia(thumbNameOf(p.file.storedName))).metadata();
    expect(Math.max(thumb.width!, thumb.height!)).toBe(MEDIA_LIMITS.thumbEdge);
  });
  it("video türü içerikten doğrulanır ve parça parça okunabilir", async () => {
    post.video = await share("p2", { bytes: MP4, originalName: "klip.mov", caption: "Kısa klip" });
    const p = await db.mediaPost.findUniqueOrThrow({ where: { id: post.video }, include: { file: true } });
    expect(p.kind).toBe("VIDEO");
    expect(p.file).toMatchObject({ kind: "video", mimeType: "video/mp4", size: 6000 });
    expect(p.file.storedName).toMatch(/\.mp4$/); // uzantı kullanıcının verdiği ".mov" değil
    const part = await readMediaRange(p.file.storedName, 100, 199);
    expect(part).toHaveLength(100);
    expect(part[0]).toBe(100 % 251);
    expect(await fileForViewer(null, p.fileId)).toMatchObject({ kind: "video", isPublic: true });
  });
  it("açıklama uzunluğu ve etiket sayısı sınırlıdır", async () => {
    await expect(share("p1", { caption: "x".repeat(501) })).rejects.toThrow(/500 karakter/);
    await expect(share("p1", { tagUserIds: Array.from({ length: 13 }, (_, i) => `kullanici${i}aaaaaaaaaa`) })).rejects.toThrow(/en fazla 12 etiket/);
  });
});

describe("görünürlük izinleri", () => {
  it("etkinliğe özel paylaşımı ve DOSYASINI yalnızca etkinlik üyeleri görür", async () => {
    post.priv = await share("p1", { visibility: "EVENT", caption: "Sahne arkası" });
    const fileId = (await db.mediaPost.findUniqueOrThrow({ where: { id: post.priv } })).fileId;
    for (const who of [null, "outsider", "otherMember"]) {
      expect(await canSee(who, "priv"), String(who)).toBe(false);
      expect(await fileForViewer(await as(who), fileId), String(who)).toBeNull();
      expect((await listGallery(await as(who), { eventId })).items.map((i) => i.id), String(who)).not.toContain(post.priv);
    }
    for (const who of ["p2", "jury", "org"]) {
      expect(await canSee(who, "priv"), who).toBe(true);
      expect(await fileForViewer(await as(who), fileId), who).toMatchObject({ isPublic: false });
      expect((await listGallery(await as(who), { eventId })).items.map((i) => i.id), who).toContain(post.priv);
    }
  });
  it("herkese açık paylaşımı giriş yapmamış ziyaretçi de görür; yanıt kişisel veri içermez", async () => {
    const page = await listGallery(null, { eventId });
    expect(page.items.map((i) => i.id).sort()).toEqual([post.pub, post.video].sort());
    expect(page).toMatchObject({ total: 2, page: 1, pages: 1 });
    const json = JSON.stringify([page, await getPost(null, post.pub)]);
    expect(json).not.toContain("@ogr.balikesir.edu.tr");
    expect(json).not.toContain("storedName");
  });
  it("taslak etkinliğin medyası herkese açık işaretlense de dışarıya kapalıdır", async () => {
    const file = await db.storedFile.create({ data: { ownerId: id.draftOrg, kind: "media", originalName: "x.webp", storedName: `${f.run}taslak.webp`, mimeType: "image/webp", size: 1, sha256: "x" } });
    const p = await db.mediaPost.create({ data: { eventId: draftEventId, authorId: id.draftOrg, kind: "PHOTO", fileId: file.id, visibility: "PUBLIC" } });
    expect(await getPost(null, p.id)).toBeNull();
    expect(await getPost(await as("p1"), p.id)).toBeNull();
    expect(await fileForViewer(null, file.id)).toBeNull();
    expect((await listGallery(null)).items.map((i) => i.id)).not.toContain(p.id);
    expect(await getPost(await as("draftOrg"), p.id)).not.toBeNull(); // organizatörü ön izleyebilir
  });
  it("süzgeçler: tür, yıl ve albüm", async () => {
    expect((await listGallery(null, { eventId, kind: "VIDEO" })).items.map((i) => i.id)).toEqual([post.video]);
    expect((await listGallery(null, { eventId, year: new Date().getUTCFullYear() })).total).toBe(2);
    expect((await listGallery(null, { eventId, year: 1999 })).total).toBe(0);
    const facets = await galleryFacets(null);
    expect(facets.events.map((e) => e.id)).toContain(eventId);
    expect(facets.events.map((e) => e.id)).not.toContain(draftEventId);
    expect(facets.years).toContain(new Date().getUTCFullYear());
  });
  it("paylaşımı yalnızca sahibi düzenler", async () => {
    await expect(updatePost(await f.as(id.p2), post.priv, { caption: "ele geçirildi", visibility: "PUBLIC" }, IP)).rejects.toThrow(/bulunamadı/);
    await expect(updatePost(await f.as(id.org), post.priv, { caption: "organizatör", visibility: "PUBLIC" }, IP)).rejects.toThrow(/bulunamadı/);
    await updatePost(await f.as(id.p1), post.priv, { caption: "Sahne arkası (düzeltildi)", visibility: "EVENT" }, IP);
    expect(await db.mediaPost.findUniqueOrThrow({ where: { id: post.priv } })).toMatchObject({ caption: "Sahne arkası (düzeltildi)", visibility: "EVENT" });
  });
});

describe("etiket, beğeni ve yorum", () => {
  it("yalnızca aynı etkinliğin üyeleri ve takımları etiketlenebilir", async () => {
    await expect(share("p1", { tagUserIds: [id.otherMember] })).rejects.toThrow(/bu etkinliğin üyeleri/);
    await expect(share("p1", { tagUserIds: [id.outsider] })).rejects.toThrow(/bu etkinliğin üyeleri/);
    await expect(share("p1", { tagTeamIds: [id.otherTeam] })).rejects.toThrow(/bu etkinliğin takımları/);
  });
  it("etiketlenen kişiye ve takım üyelerine bildirim gider; kişi kendi etiketini kaldırabilir", async () => {
    post.tagged = await share("p1", { caption: "Takım fotoğrafı", tagUserIds: [id.p2, id.p1], tagTeamIds: [id.team] });
    const notified = (await db.notification.findMany({ where: { eventId, kind: "media", href: `/medya/${post.tagged}` }, select: { userId: true } })).map((n) => n.userId).sort();
    expect(notified).toEqual([id.p2, id.p3].sort()); // p2 kişi olarak, p3 takım üyesi olarak; paylaşan kendine bildirim almaz
    expect((await getPost(await as("p2"), post.tagged))?.can.untag).toBe(true);
    expect(await removeOwnTag(await f.as(id.p4), post.tagged)).toBe(0); // etiketli olmayan kişi başkasının etiketini kaldıramaz
    expect(await removeOwnTag(await f.as(id.p2), post.tagged)).toBe(1);
    const tags = (await getPost(await as("p1"), post.tagged))!.tags;
    expect(tags.map((t) => t.user?.id ?? t.team?.id).sort()).toEqual([id.p1, id.team].sort());
  });
  it("beğeni kişi başı tektir; eş zamanlı tıklamalar çift beğeni üretmez", async () => {
    const p2 = await f.as(id.p2);
    expect(await toggleLike(p2, post.pub)).toEqual({ liked: true, count: 1 });
    expect(await toggleLike(p2, post.pub)).toEqual({ liked: false, count: 0 });
    await Promise.allSettled([toggleLike(p2, post.pub), toggleLike(p2, post.pub), toggleLike(await f.as(id.p3), post.pub)]);
    const likes = await db.mediaLike.findMany({ where: { postId: post.pub }, select: { userId: true } });
    expect(new Set(likes.map((l) => l.userId)).size).toBe(likes.length); // aynı kişiden iki satır yok
    expect(likes.map((l) => l.userId)).toContain(id.p3);
  });
  it("göremediği paylaşımı beğenemez, yorumlayamaz; doğrulanmamış hesap etkileşemez", async () => {
    await expect(toggleLike(await f.as(id.outsider), post.priv)).rejects.toThrow(/bulunamadı/);
    await expect(addComment(await f.as(id.outsider), post.priv, "merhaba", IP)).rejects.toThrow(/bulunamadı/);
    await expect(toggleLike(await f.as(id.unverified), post.pub)).rejects.toThrow(/doğrulayın/);
    expect((await toggleLike(await f.as(id.outsider), post.pub)).liked).toBe(true); // herkese açık olanı beğenebilir
  });
  it("yorum eklenir, sahibine bildirilir; boş ve aşırı uzun yorum reddedilir", async () => {
    post.comment = await addComment(await f.as(id.p2), post.pub, "  Harika bir kare!  ", IP);
    expect((await db.mediaComment.findUniqueOrThrow({ where: { id: post.comment } })).body).toBe("Harika bir kare!");
    expect(await db.notification.count({ where: { userId: id.p1, kind: "media", title: { contains: "yorum yaptı" } } })).toBe(1);
    await expect(addComment(await f.as(id.p2), post.pub, "   ", IP)).rejects.toThrow(/boş olamaz/);
    await expect(addComment(await f.as(id.p2), post.pub, "x".repeat(501), IP)).rejects.toThrow(/500 karakter/);
    await addComment(await f.as(id.p1), post.pub, "Teşekkürler!", IP); // kendi paylaşımına yorum: bildirim üretmez
    expect(await db.notification.count({ where: { userId: id.p1, kind: "media", title: { contains: "yorum yaptı" } } })).toBe(1);
  });
  it("art arda çok hızlı yorum sınırlandırılır", async () => {
    const p4 = await f.as(id.p4);
    for (let i = 0; i < MEDIA_LIMITS.commentsPerMinute; i++) await addComment(p4, post.video, `yorum ${i}`, IP);
    await expect(addComment(p4, post.video, "bir tane daha", IP)).rejects.toThrow(/Çok hızlı/);
    expect(await db.mediaComment.count({ where: { postId: post.video, authorId: id.p4 } })).toBe(MEDIA_LIMITS.commentsPerMinute);
  });
  it("yorumu sahibi ya da organizatör siler; paylaşım sahibi ve diğerleri silemez", async () => {
    await expect(deleteComment(await f.as(id.p3), post.comment, IP)).rejects.toThrow(/bulunamadı/);
    await expect(deleteComment(await f.as(id.p1), post.comment, IP)).rejects.toThrow(/bulunamadı/); // p1 paylaşımın sahibi ama yorumun değil
    const mine = await addComment(await f.as(id.p3), post.pub, "silinecek yorum", IP);
    await deleteComment(await f.as(id.p3), mine, IP);
    const byOrg = await addComment(await f.as(id.p3), post.pub, "organizatör silecek", IP);
    await deleteComment(await f.as(id.org), byOrg, IP);
    expect(await db.mediaComment.count({ where: { id: { in: [mine, byOrg] } } })).toBe(0);
    expect(await db.mediaComment.count({ where: { id: post.comment } })).toBe(1);
  });
});

describe("şikâyet ve moderasyon", () => {
  it("kişi kendi içeriğini ve göremediği içeriği şikâyet edemez; aynı içerik bir kez bildirilir", async () => {
    await expect(reportContent(await f.as(id.p1), { postId: post.pub }, "SPAM", undefined, IP)).rejects.toThrow(/Kendi içeriğinizi/);
    await expect(reportContent(await f.as(id.outsider), { postId: post.priv }, "SPAM", undefined, IP)).rejects.toThrow(/bulunamadı/);
    expect(await reportContent(await f.as(id.p2), { postId: post.pub }, "PRIVACY", "İznim olmadan çekilmiş", IP)).toEqual({ autoHidden: false });
    await expect(reportContent(await f.as(id.p2), { postId: post.pub }, "SPAM", undefined, IP)).rejects.toThrow(/zaten bildirdiniz/);
    expect(await db.mediaReport.count({ where: { postId: post.pub } })).toBe(1);
    expect(await status("pub")).toBe("VISIBLE");
    expect(await db.notification.count({ where: { userId: id.org, kind: "media", title: { contains: "şikâyet edildi" } } })).toBe(1);
  });
  it("şikâyet eşiğine ulaşan paylaşım kendiliğinden gizlenir: dışarıya ve dosyasına erişim kapanır", async () => {
    await reportContent(await f.as(id.p3), { postId: post.pub }, "INAPPROPRIATE", undefined, IP);
    expect(await reportContent(await f.as(id.p4), { postId: post.pub }, "INAPPROPRIATE", undefined, IP)).toEqual({ autoHidden: true });
    expect(await status("pub")).toBe("HIDDEN");
    const fileId = (await db.mediaPost.findUniqueOrThrow({ where: { id: post.pub } })).fileId;
    for (const who of [null, "p2", "jury", "outsider"]) {
      expect(await canSee(who, "pub"), String(who)).toBe(false);
      expect(await fileForViewer(await as(who), fileId), String(who)).toBeNull();
    }
    expect(await canSee("p1", "pub")).toBe(true); // sahibi ve organizatör görmeye devam eder
    expect(await canSee("org", "pub")).toBe(true);
    expect((await listGallery(null, { eventId })).items.map((i) => i.id)).not.toContain(post.pub);
    expect((await wallFeed(eventId)).map((w) => w.id)).not.toContain(post.pub);
    await expect(addComment(await f.as(id.p1), post.pub, "gizliyken yorum", IP)).rejects.toThrow(/Gizlenmiş paylaşıma/);
  });
  it("moderasyon kuyruğunu ve kararı yalnızca organizatör kullanır", async () => {
    for (const who of ["p1", "jury", "outsider", "otherMember"]) {
      await expect(moderationQueue(await f.as(id[who]), eventId), who).rejects.toThrow(/yetkiniz yok/);
      await expect(resolveReports(await f.as(id[who]), { postId: post.pub }, "DISMISSED", undefined, IP), who).rejects.toThrow(/bulunamadı/);
    }
    const q = await moderationQueue(await f.as(id.org), eventId);
    expect(q.groups).toHaveLength(1);
    expect(q.groups[0].reports.map((r) => r.reason).sort()).toEqual(["INAPPROPRIATE", "INAPPROPRIATE", "PRIVACY"]);
    expect(q.hidden.map((h) => h.id)).toEqual([post.pub]);
    expect(await status("pub")).toBe("HIDDEN");
  });
  it("şikâyet reddedilirse içerik geri açılır; haklı bulunursa gerekçeyle gizlenir ve sahibine bildirilir", async () => {
    const org = await f.as(id.org);
    await resolveReports(org, { postId: post.pub }, "DISMISSED", undefined, IP);
    expect(await status("pub")).toBe("VISIBLE");
    expect(await canSee(null, "pub")).toBe(true);
    expect(await db.mediaReport.count({ where: { postId: post.pub, status: "DISMISSED" } })).toBe(3);

    await expect(resolveReports(org, { postId: post.video }, "UPHELD", undefined, IP)).rejects.toThrow(/gerekçesi/);
    await resolveReports(org, { postId: post.video }, "UPHELD", "Etkinlikle ilgisi yok", IP);
    expect(await db.mediaPost.findUniqueOrThrow({ where: { id: post.video } })).toMatchObject({ status: "HIDDEN", hiddenReason: "Etkinlikle ilgisi yok", hiddenById: id.org });
    expect(await db.notification.count({ where: { userId: id.p2, kind: "media", title: { contains: "gizlendi" } } })).toBe(1);
    const log = await db.auditLog.findFirst({ where: { action: "media.hide", entityId: post.video } });
    expect(log?.meta).toMatchObject({ reason: "Etkinlikle ilgisi yok" });
  });
  it("gizlenen yorumu yalnızca organizatör görür", async () => {
    await reportContent(await f.as(id.p3), { commentId: post.comment }, "INAPPROPRIATE", undefined, IP);
    await resolveReports(await f.as(id.org), { commentId: post.comment }, "UPHELD", "Hakaret içeriyor", IP);
    const ids = async (who: string | null) => (await getPost(await as(who), post.pub))!.comments.map((c) => c.id);
    expect(await ids(null)).not.toContain(post.comment);
    expect(await ids("p2")).not.toContain(post.comment); // yorumun sahibi bile göremez
    expect(await ids("org")).toContain(post.comment);
  });
});

describe("albümler, duvar ve silme", () => {
  it("albümleri organizatör yönetir; aynı ad iki kez kullanılamaz", async () => {
    await expect(saveAlbum(await f.as(id.p1), eventId, { title: "Açılış" }, IP)).rejects.toThrow(/yetkiniz yok/);
    await saveAlbum(await f.as(id.org), eventId, { title: "Açılış", description: "İlk gün" }, IP);
    await expect(saveAlbum(await f.as(id.org), eventId, { title: "Açılış" }, IP)).rejects.toThrow(/aynı adlı/);
    id.album = (await db.mediaAlbum.findFirstOrThrow({ where: { eventId } })).id;
    const otherAlbum = await db.mediaAlbum.create({ data: { eventId: otherEventId, title: "Başka", createdById: id.otherMember } });
    await expect(updatePost(await f.as(id.p1), post.pub, { visibility: "PUBLIC", albumId: otherAlbum.id }, IP)).rejects.toThrow(/Albüm bu etkinliğe ait değil/);
    await updatePost(await f.as(id.p1), post.pub, { caption: "Açılış töreni", visibility: "PUBLIC", albumId: id.album }, IP);
    expect((await listGallery(null, { eventId, albumId: id.album })).items.map((i) => i.id)).toEqual([post.pub]);
    expect((await galleryFacets(null, eventId)).albums).toMatchObject([{ title: "Açılış", _count: { posts: 1 } }]);
  });
  it("albüm silinince paylaşımlar silinmez", async () => {
    await expect(deleteAlbum(await f.as(id.p1), id.album, IP)).rejects.toThrow(/bulunamadı/);
    await deleteAlbum(await f.as(id.org), id.album, IP);
    expect(await db.mediaPost.findUniqueOrThrow({ where: { id: post.pub } })).toMatchObject({ albumId: null, status: "VISIBLE" });
  });
  it("canlı duvar yalnızca herkese açık, görünür paylaşımları ve sınırlı kişi bilgisini içerir", async () => {
    const wall = await wallFeed(eventId);
    expect(wall.map((w) => w.id).sort()).toEqual([post.pub, post.tagged].sort()); // özel (priv) ve gizlenen (video) yok
    expect(wall[0].by).toMatch(/^p1 T\.$/);
    expect(Object.keys(wall[0]).sort()).toEqual(["by", "caption", "createdAt", "fileId", "height", "id", "kind", "likes", "width"]);
  });
  it("paylaşımı sahibi ya da organizatör siler; dosyalar diskten de kaldırılır", async () => {
    await expect(deletePost(await f.as(id.p2), post.pub, IP)).rejects.toThrow(/bulunamadı/);
    await expect(deletePost(await f.as(id.outsider), post.pub, IP)).rejects.toThrow(/bulunamadı/);
    const file = (await db.mediaPost.findUniqueOrThrow({ where: { id: post.pub }, include: { file: true } })).file;
    expect(existsSync(path.join(MEDIA_DIR, file.storedName))).toBe(true);
    await deletePost(await f.as(id.p1), post.pub, IP);
    expect(existsSync(path.join(MEDIA_DIR, file.storedName))).toBe(false);
    expect(existsSync(path.join(MEDIA_DIR, thumbNameOf(file.storedName)))).toBe(false);
    expect(await db.storedFile.count({ where: { id: file.id } })).toBe(0);
    expect(await db.mediaLike.count({ where: { postId: post.pub } })).toBe(0);
    expect(await db.mediaComment.count({ where: { postId: post.pub } })).toBe(0);
    await deletePost(await f.as(id.org), post.tagged, IP); // organizatör başkasının paylaşımını silebilir
    expect(await db.mediaPost.count({ where: { id: post.tagged } })).toBe(0);
  });
  it("kişi başı paylaşım kotası uygulanır", async () => {
    const filesData = Array.from({ length: MEDIA_LIMITS.postsPerUser }, (_, i) => ({ ownerId: id.jury, kind: "media", originalName: "k.webp", storedName: `${f.run}kota${i}.webp`, mimeType: "image/webp", size: 1, sha256: "x" }));
    const created = await db.storedFile.createManyAndReturn({ data: filesData, select: { id: true } });
    await db.mediaPost.createMany({ data: created.map((c) => ({ eventId, authorId: id.jury, kind: "PHOTO" as const, fileId: c.id })) });
    const before = files();
    await expect(share("jury")).rejects.toThrow(/en fazla 80 paylaşım/);
    expect(files()).toBe(before);
  });
});
