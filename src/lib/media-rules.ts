/**
 * Medya paylaşımı kuralları — saf fonksiyonlar (disk ve veritabanı yok), birim testleri kolay.
 */
import { detectImageType } from "./file-rules";

export const MEDIA_LIMITS = {
  photoBytes: 10 * 1024 * 1024,
  videoBytes: 40 * 1024 * 1024,
  caption: 500,
  comment: 500,
  tagsPerPost: 12,
  /** Bir kişinin bir etkinlikteki en fazla paylaşım sayısı (depolama kotası) */
  postsPerUser: 80,
  /** Gösterim ve küçük görsel için en uzun kenar (piksel) */
  displayEdge: 1920,
  thumbEdge: 480,
  /** Bu kadar açık şikâyet alan içerik, moderatör bakana kadar kendiliğinden gizlenir */
  autoHideReports: 3,
  commentsPerMinute: 6,
} as const;

// ───────── Dosya türü ─────────

export type VideoType = { ext: "mp4" | "webm"; mime: "video/mp4" | "video/webm" };

const ascii = (buf: Uint8Array, start: number, end: number) => String.fromCharCode(...buf.subarray(start, end));
/** Tarayıcıların oynatabildiği MP4 ailesi markaları. QuickTime (.mov) ve diğer kaplar kabul edilmez. */
const MP4_BRANDS = new Set(["isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "MSNV", "dash", "mmp4"]);

/** İmza baytlarından video türü: MP4 ("ftyp" kutusu + bilinen marka) ya da WebM (EBML başlığı + "webm" belge türü). */
export function detectVideoType(buf: Uint8Array): VideoType | null {
  if (buf.length >= 12 && ascii(buf, 4, 8) === "ftyp" && MP4_BRANDS.has(ascii(buf, 8, 12))) return { ext: "mp4", mime: "video/mp4" };
  if (buf.length >= 40 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3 && ascii(buf, 4, 64).includes("webm")) return { ext: "webm", mime: "video/webm" };
  return null;
}

export type UploadKind =
  | { ok: true; kind: "PHOTO"; ext: "png" | "jpg" | "gif" | "webp" }
  | { ok: true; kind: "VIDEO"; video: VideoType }
  | { ok: false; error: string };

/** Yüklenen dosyayı içeriğine göre sınıflar ve boyut sınırını uygular. Ad, uzantı ve bildirilen MIME dikkate alınmaz. */
export function classifyUpload(buf: Uint8Array): UploadKind {
  if (buf.length === 0) return { ok: false, error: "Dosya boş." };
  const image = detectImageType(buf);
  if (image) {
    if (buf.length > MEDIA_LIMITS.photoBytes) return { ok: false, error: "Fotoğraf en fazla 10 MB olabilir." };
    return { ok: true, kind: "PHOTO", ext: image.ext };
  }
  const video = detectVideoType(buf);
  if (video) {
    if (buf.length > MEDIA_LIMITS.videoBytes) return { ok: false, error: "Video en fazla 40 MB olabilir." };
    return { ok: true, kind: "VIDEO", video };
  }
  return { ok: false, error: "Yalnızca fotoğraf (PNG, JPEG, GIF, WebP) ya da video (MP4, WebM) paylaşılabilir." };
}

// ───────── Görünürlük ve yetki ─────────

/** Paylaşıma bakan kişi: kimliği, yönetici olup olmadığı ve O ETKİNLİKTEKİ rolleri. Giriş yapmamışsa null. */
export type MediaViewer = { id: string; isSystemAdmin: boolean; roles: string[] } | null;
export type PostAccess = { authorId: string; visibility: "PUBLIC" | "EVENT"; status: "VISIBLE" | "HIDDEN" };

export const canModerate = (v: MediaViewer) => !!v && (v.isSystemAdmin || v.roles.includes("ORGANIZER"));
/** Etkinlikte herhangi bir rolü olan kişi paylaşım yapabilir. */
export const canPost = (v: MediaViewer) => !!v && (v.isSystemAdmin || v.roles.length > 0);
const isMember = (v: MediaViewer) => !!v && (v.isSystemAdmin || v.roles.length > 0);

/**
 * Paylaşımı kim görebilir?
 *  - Gizlenmiş (moderasyon): yalnızca sahibi ve organizatörler.
 *  - Herkese açık: herkes (giriş yapmamış ziyaretçi dahil).
 *  - Etkinliğe özel: yalnızca etkinlikte rolü olanlar.
 */
export function canViewPost(post: PostAccess, v: MediaViewer): boolean {
  if (post.status === "HIDDEN") return !!v && (v.id === post.authorId || canModerate(v));
  return post.visibility === "PUBLIC" || isMember(v);
}

export const canDeletePost = (post: { authorId: string }, v: MediaViewer) => !!v && (v.id === post.authorId || canModerate(v));
/** Yorumu sahibi silebilir; organizatör gizleyebilir/silebilir. */
export const canDeleteComment = (comment: { authorId: string }, v: MediaViewer) => !!v && (v.id === comment.authorId || canModerate(v));

/** Açık şikâyet sayısı eşiğe ulaşınca içerik, inceleme bitene kadar gizlenir. */
export const shouldAutoHide = (openReports: number) => openReports >= MEDIA_LIMITS.autoHideReports;

export const REPORT_REASONS = ["INAPPROPRIATE", "PRIVACY", "SPAM", "COPYRIGHT", "OTHER"] as const;
export type ReportReasonKey = (typeof REPORT_REASONS)[number];
export const REPORT_REASON_LABELS: Record<ReportReasonKey, string> = {
  INAPPROPRIATE: "Uygunsuz içerik",
  PRIVACY: "İznim olmadan paylaşılmış (gizlilik)",
  SPAM: "Alakasız / istenmeyen içerik",
  COPYRIGHT: "Telif hakkı",
  OTHER: "Diğer",
};

/** Açıklama ve yorum metni: baş/son boşluk atılır, uzunluk sınırı uygulanır. */
export function cleanText(input: string | null | undefined, max: number, required: boolean, label: string): { ok: true; text: string | null } | { ok: false; error: string } {
  const text = (input ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) return required ? { ok: false, error: `${label} boş olamaz.` } : { ok: true, text: null };
  if (text.length > max) return { ok: false, error: `${label} en fazla ${max} karakter olabilir.` };
  return { ok: true, text };
}

// ───────── Video akışı ─────────

/**
 * HTTP Range başlığını çözer ("bytes=başlangıç-bitiş"). Video oynatıcılar dosyayı parça parça ister.
 * Dönen: aralık yoksa null, geçersizse "invalid" (416), geçerliyse kapsayıcı [start, end].
 */
export function parseByteRange(header: string | null, size: number): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return "invalid";
  let start: number, end: number;
  if (m[1] === "") {
    // "bytes=-N": son N bayt
    const suffix = Number(m[2]);
    if (suffix === 0) return "invalid";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return "invalid";
  return { start, end };
}
