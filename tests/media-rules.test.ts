import { describe, expect, it } from "vitest";
import {
  MEDIA_LIMITS, canDeleteComment, canDeletePost, canModerate, canPost, canViewPost, classifyUpload, cleanText, detectVideoType, parseByteRange,
  shouldAutoHide, type MediaViewer, type PostAccess,
} from "@/lib/media-rules";

const bytes = (...parts: (number[] | string)[]) => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
const pad = (buf: Uint8Array, size: number) => { const out = new Uint8Array(size); out.set(buf); return out; };
const MP4 = pad(bytes([0, 0, 0, 0x18], "ftypisom", [0, 0, 2, 0], "isomiso2"), 64);
const WEBM = pad(bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0x82, 0x84], "webm"), 64);
const MKV = pad(bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x88], "matroska"), 64);
const MOV = pad(bytes([0, 0, 0, 0x14], "ftypqt  "), 64);
const PNG = pad(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 64);
const JPG = pad(bytes([0xff, 0xd8, 0xff, 0xe0]), 64);

describe("dosya türü içerikten belirlenir", () => {
  it("MP4 ve WebM tanınır", () => {
    expect(detectVideoType(MP4)).toEqual({ ext: "mp4", mime: "video/mp4" });
    expect(detectVideoType(WEBM)).toEqual({ ext: "webm", mime: "video/webm" });
  });
  it("tarayıcıda güvenle oynatılamayan kaplar (MKV, MOV) reddedilir", () => {
    expect(detectVideoType(MKV)).toBeNull();
    expect(detectVideoType(MOV)).toBeNull();
  });
  it("fotoğraf ve video ayrı sınıflanır", () => {
    expect(classifyUpload(PNG)).toMatchObject({ ok: true, kind: "PHOTO", ext: "png" });
    expect(classifyUpload(JPG)).toMatchObject({ ok: true, kind: "PHOTO", ext: "jpg" });
    expect(classifyUpload(MP4)).toMatchObject({ ok: true, kind: "VIDEO", video: { ext: "mp4" } });
  });
  it("görsel/video olmayan içerik, adı ne olursa olsun reddedilir", () => {
    for (const bad of [bytes("<html><script>alert(1)</script></html>"), bytes("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>"), bytes("MZ\x90\x00 sahte exe"), bytes("%PDF-1.7"), bytes("PK\x03\x04 zip")]) {
      expect(classifyUpload(pad(bad, 80))).toMatchObject({ ok: false, error: expect.stringMatching(/Yalnızca fotoğraf/) });
    }
    expect(classifyUpload(new Uint8Array(0))).toMatchObject({ ok: false, error: "Dosya boş." });
  });
  it("boyut sınırı türe göre uygulanır", () => {
    expect(classifyUpload(pad(PNG, MEDIA_LIMITS.photoBytes))).toMatchObject({ ok: true });
    expect(classifyUpload(pad(PNG, MEDIA_LIMITS.photoBytes + 1))).toMatchObject({ ok: false, error: expect.stringMatching(/10 MB/) });
    expect(classifyUpload(pad(MP4, MEDIA_LIMITS.photoBytes + 1))).toMatchObject({ ok: true, kind: "VIDEO" }); // video sınırı daha yüksek
    expect(classifyUpload(pad(MP4, MEDIA_LIMITS.videoBytes + 1))).toMatchObject({ ok: false, error: expect.stringMatching(/40 MB/) });
  });
});

describe("görünürlük izinleri", () => {
  const post = (over: Partial<PostAccess> = {}): PostAccess => ({ authorId: "yazar", visibility: "PUBLIC", status: "VISIBLE", ...over });
  const v = (id: string, roles: string[] = [], isSystemAdmin = false): MediaViewer => ({ id, roles, isSystemAdmin });
  it("herkese açık paylaşımı giriş yapmamış ziyaretçi de görür", () => {
    expect(canViewPost(post(), null)).toBe(true);
    expect(canViewPost(post(), v("biri"))).toBe(true);
  });
  it("etkinliğe özel paylaşımı yalnızca etkinlikte rolü olanlar görür", () => {
    const p = post({ visibility: "EVENT" });
    expect(canViewPost(p, null)).toBe(false);
    expect(canViewPost(p, v("disaridan"))).toBe(false); // hesabı var ama bu etkinlikte rolü yok
    for (const role of ["PARTICIPANT", "JURY", "INSTRUCTOR", "ASSISTANT_INSTRUCTOR", "ORGANIZER"]) expect(canViewPost(p, v("uye", [role])), role).toBe(true);
    expect(canViewPost(p, v("yonetici", [], true))).toBe(true);
  });
  it("gizlenmiş paylaşımı yalnızca sahibi ve organizatörler görür (herkese açık olsa bile)", () => {
    const p = post({ status: "HIDDEN" });
    expect(canViewPost(p, null)).toBe(false);
    expect(canViewPost(p, v("katilimci", ["PARTICIPANT"]))).toBe(false);
    expect(canViewPost(p, v("juri", ["JURY"]))).toBe(false);
    expect(canViewPost(p, v("yazar", ["PARTICIPANT"]))).toBe(true);
    expect(canViewPost(p, v("org", ["ORGANIZER"]))).toBe(true);
  });
  it("paylaşım yapma: etkinlikte rolü olan herkes; ziyaretçi ve ilgisiz hesap yapamaz", () => {
    expect(canPost(null)).toBe(false);
    expect(canPost(v("disaridan"))).toBe(false);
    expect(canPost(v("katilimci", ["PARTICIPANT"]))).toBe(true);
    expect(canPost(v("org", ["ORGANIZER"]))).toBe(true);
  });
  it("moderasyon yalnızca organizatör ve sistem yöneticisindedir", () => {
    expect(canModerate(v("org", ["ORGANIZER"]))).toBe(true);
    expect(canModerate(v("yonetici", [], true))).toBe(true);
    for (const role of ["PARTICIPANT", "JURY", "INSTRUCTOR"]) expect(canModerate(v("x", [role])), role).toBe(false);
    expect(canModerate(null)).toBe(false);
  });
  it("silme: sahibi ya da moderatör; başka katılımcı silemez", () => {
    expect(canDeletePost({ authorId: "yazar" }, v("yazar", ["PARTICIPANT"]))).toBe(true);
    expect(canDeletePost({ authorId: "yazar" }, v("org", ["ORGANIZER"]))).toBe(true);
    expect(canDeletePost({ authorId: "yazar" }, v("baska", ["PARTICIPANT"]))).toBe(false);
    expect(canDeletePost({ authorId: "yazar" }, null)).toBe(false);
    expect(canDeleteComment({ authorId: "yorumcu" }, v("yorumcu"))).toBe(true);
    expect(canDeleteComment({ authorId: "yorumcu" }, v("yazar", ["PARTICIPANT"]))).toBe(false); // paylaşım sahibi bile başkasının yorumunu silemez
  });
});

describe("moderasyon ve metin", () => {
  it("şikâyet eşiğine ulaşan içerik kendiliğinden gizlenir", () => {
    expect(shouldAutoHide(MEDIA_LIMITS.autoHideReports - 1)).toBe(false);
    expect(shouldAutoHide(MEDIA_LIMITS.autoHideReports)).toBe(true);
    expect(shouldAutoHide(MEDIA_LIMITS.autoHideReports + 4)).toBe(true);
  });
  it("metin temizlenir ve uzunluğu sınırlanır", () => {
    expect(cleanText("  merhaba \r\n dünya  ", 100, true, "Yorum")).toEqual({ ok: true, text: "merhaba \n dünya" });
    expect(cleanText("   ", 100, false, "Açıklama")).toEqual({ ok: true, text: null });
    expect(cleanText("", 100, true, "Yorum")).toMatchObject({ ok: false, error: "Yorum boş olamaz." });
    expect(cleanText(null, 100, false, "Açıklama")).toEqual({ ok: true, text: null });
    expect(cleanText("x".repeat(501), 500, true, "Yorum")).toMatchObject({ ok: false, error: expect.stringMatching(/500 karakter/) });
  });
});

describe("video akışı için bayt aralığı", () => {
  it("aralık yoksa tüm dosya", () => {
    expect(parseByteRange(null, 1000)).toBeNull();
  });
  it("başlangıç-bitiş, açık uçlu ve son N bayt", () => {
    expect(parseByteRange("bytes=0-499", 1000)).toEqual({ start: 0, end: 499 });
    expect(parseByteRange("bytes=500-", 1000)).toEqual({ start: 500, end: 999 });
    expect(parseByteRange("bytes=-200", 1000)).toEqual({ start: 800, end: 999 });
    expect(parseByteRange("bytes=900-5000", 1000)).toEqual({ start: 900, end: 999 }); // bitiş dosya boyuna kırpılır
    expect(parseByteRange("bytes=-5000", 1000)).toEqual({ start: 0, end: 999 });
  });
  it("geçersiz aralıklar reddedilir", () => {
    for (const bad of ["bytes=1000-", "bytes=600-500", "bytes=-", "bytes=abc-def", "items=0-10", "bytes=0-10,20-30", "bytes=-0", "bytes=99999999999999999999-"]) {
      expect(parseByteRange(bad, 1000), bad).toBe("invalid");
    }
  });
});
