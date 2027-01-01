/**
 * Dosya yükleme kuralları — saf fonksiyonlar (disk ve veritabanı yok), birim testleri kolay.
 *
 * İlke: dosyanın ne olduğuna KULLANICININ SÖYLEDİĞİNE (ad, uzantı, MIME) göre değil,
 * İÇERİĞİNE (imza baytları) göre karar verilir; saklanan ad ve uzantı sunucuda üretilir.
 */

// ───────── Görseller ─────────

export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export type ImageType = { ext: "png" | "jpg" | "gif" | "webp"; mime: string };

const starts = (buf: Uint8Array, sig: number[], offset = 0) => sig.every((b, i) => buf[offset + i] === b);

/** İmza baytlarından görsel türü. SVG bilinçli olarak YOK: içinde betik taşıyabilir (XSS). */
export function detectImageType(buf: Uint8Array): ImageType | null {
  if (starts(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { ext: "png", mime: "image/png" };
  if (starts(buf, [0xff, 0xd8, 0xff])) return { ext: "jpg", mime: "image/jpeg" };
  if (starts(buf, [0x47, 0x49, 0x46, 0x38]) && (buf[4] === 0x37 || buf[4] === 0x39) && buf[5] === 0x61) return { ext: "gif", mime: "image/gif" };
  if (starts(buf, [0x52, 0x49, 0x46, 0x46]) && starts(buf, [0x57, 0x45, 0x42, 0x50], 8)) return { ext: "webp", mime: "image/webp" };
  return null;
}

export function validateImage(buf: Uint8Array): { ok: true; type: ImageType } | { ok: false; error: string } {
  if (buf.length === 0) return { ok: false, error: "Dosya boş." };
  if (buf.length > IMAGE_MAX_BYTES) return { ok: false, error: "Görsel en fazla 5 MB olabilir." };
  const type = detectImageType(buf);
  if (!type) return { ok: false, error: "Yalnızca PNG, JPEG, GIF veya WebP görsel yüklenebilir." };
  return { ok: true, type };
}

// ───────── HTML5 oyun derlemesi (zip) ─────────

export const BUILD_LIMITS = {
  zipBytes: 50 * 1024 * 1024, // yüklenen zip
  totalBytes: 150 * 1024 * 1024, // açılmış toplam (zip bombasına karşı)
  fileBytes: 60 * 1024 * 1024, // tek dosya
  files: 800,
  pathLength: 200,
} as const;

/**
 * İzinli uzantılar ve sunulurken kullanılacak içerik türleri. Listede olmayan her şey
 * (ör. .exe, .php, .sh, .bat, .dll, .jar) reddedilir: sunucuda çalıştırılabilecek ya da
 * kullanıcıyı yanıltabilecek dosyalar derlemeye giremez.
 */
export const BUILD_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8", json: "application/json; charset=utf-8", map: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8", md: "text/plain; charset=utf-8", xml: "application/xml", csv: "text/plain; charset=utf-8",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", ico: "image/x-icon",
  mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", m4a: "audio/mp4", mp4: "video/mp4", webm: "video/webm",
  wasm: "application/wasm", data: "application/octet-stream", bin: "application/octet-stream", pck: "application/octet-stream",
  unityweb: "application/octet-stream", bundle: "application/octet-stream", glb: "model/gltf-binary", gltf: "model/gltf+json",
  ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2", atlas: "text/plain; charset=utf-8", fnt: "text/plain; charset=utf-8",
};

export const extOf = (path: string) => (path.includes(".") ? path.slice(path.lastIndexOf(".") + 1).toLowerCase() : "");

/** Zip içindeki işletim sistemi artıkları sessizce atlanır. */
const isJunk = (p: string) => p.startsWith("__MACOSX/") || p.split("/").some((s) => s === ".DS_Store" || s === "Thumbs.db");

/**
 * Tek bir yolun güvenli olup olmadığı. Dizin dışına çıkma (..), mutlak yol, sürücü harfi,
 * ters eğik çizgi, boş bayt ve gizli dosyalar reddedilir ("zip slip" saldırısı).
 */
export function unsafePathReason(path: string): string | null {
  if (path.length === 0 || path.length > BUILD_LIMITS.pathLength) return "yol çok uzun veya boş";
  if (path.includes("\0") || path.includes("\\")) return "geçersiz karakter";
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) return "mutlak yol";
  const segments = path.split("/");
  if (segments.some((s) => s === ".." || s === ".")) return "dizin dışına çıkma";
  if (segments.some((s) => s.startsWith("."))) return "gizli dosya";
  if (!/^[\p{L}\p{N} ._\-()+@,/]+$/u.test(path)) return "geçersiz karakter";
  return null;
}

export type ZipEntry = { name: string; size: number };
export type BuildPlan = { ok: true; root: string; files: { zipName: string; path: string; size: number }[]; totalBytes: number } | { ok: false; error: string };

/**
 * Zip içeriğini AÇMADAN (yalnızca dosya adları ve bildirilen boyutlarla) denetler ve hangi dosyanın
 * hangi yola yazılacağını planlar. Tüm dosyalar tek bir üst klasördeyse o klasör atılır.
 * Kurala uymayan tek bir dosya bile varsa derlemenin TAMAMI reddedilir.
 */
export function planBuild(entries: ZipEntry[]): BuildPlan {
  const files = entries.filter((e) => !e.name.endsWith("/") && !isJunk(e.name));
  if (files.length === 0) return { ok: false, error: "Zip dosyası boş." };
  if (files.length > BUILD_LIMITS.files) return { ok: false, error: `Derleme en fazla ${BUILD_LIMITS.files} dosya içerebilir (${files.length} bulundu).` };

  let total = 0;
  for (const f of files) {
    const reason = unsafePathReason(f.name);
    if (reason) return { ok: false, error: `Güvenli olmayan dosya yolu reddedildi (${reason}): ${f.name.slice(0, 80)}` };
    const ext = extOf(f.name);
    if (!(ext in BUILD_TYPES)) return { ok: false, error: `İzin verilmeyen dosya türü: ${f.name.slice(0, 80)}. Yalnızca HTML5 oyun dosyaları yüklenebilir.` };
    if (f.size > BUILD_LIMITS.fileBytes) return { ok: false, error: `Dosya çok büyük: ${f.name.slice(0, 80)}` };
    total += f.size;
    if (total > BUILD_LIMITS.totalBytes) return { ok: false, error: "Derlemenin açılmış boyutu 150 MB sınırını aşıyor." };
  }

  // Ortak üst klasör: tüm dosyalar "oyun/..." altındaysa "oyun/" atılır.
  const first = files[0].name.split("/");
  const root = first.length > 1 && files.every((f) => f.name.startsWith(`${first[0]}/`)) ? `${first[0]}/` : "";
  const planned = files.map((f) => ({ zipName: f.name, path: f.name.slice(root.length), size: f.size }));
  if (!planned.some((f) => f.path === "index.html")) return { ok: false, error: "Derlemenin kökünde index.html bulunmalı." };
  if (new Set(planned.map((f) => f.path.toLowerCase())).size !== planned.length) return { ok: false, error: "Derlemede aynı ada sahip dosyalar var." };
  return { ok: true, root, files: planned, totalBytes: total };
}

/** Oynatma adresindeki göreli yol → diskteki göreli yol. Güvenli değilse null. */
export function safePlayPath(segments: string[]): string | null {
  const path = segments.map((s) => decodeSegment(s)).join("/");
  if (path === null || unsafePathReason(path)) return null;
  return extOf(path) in BUILD_TYPES ? path : null;
}
function decodeSegment(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return "\0"; // bozuk kodlama → unsafePathReason reddeder
  }
}

/** Zip imzası (PK\x03\x04). */
export const looksLikeZip = (buf: Uint8Array) => buf.length > 4 && starts(buf, [0x50, 0x4b, 0x03, 0x04]);
