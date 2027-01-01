import "server-only";
import { mkdir, open, stat, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { rename, rm, unlink } from "node:fs/promises";
import { unzipSync } from "fflate";
import sharp, { type OutputInfo } from "sharp";
import { BUILD_LIMITS, looksLikeZip, planBuild, validateImage, type ZipEntry } from "@/lib/file-rules";
import { MEDIA_LIMITS, type VideoType } from "@/lib/media-rules";
import { db } from "@/lib/db";
import { randomToken, sha256 } from "@/lib/crypto";
import { AppError } from "@/lib/errors";

// Özel dosyalar public/ dışında tutulur; yalnızca yetki kontrollü route üzerinden okunur.
const PRIVATE_DIR = path.join(process.cwd(), "storage", "private");

export const TRANSCRIPT_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Transkript doğrulaması: boyut, uzantı, MIME ve gerçek içerik (PDF imzası "%PDF-").
 * Dosya adı kullanıcıdan alınmaz; diskte rastgele bir adla saklanır.
 */
export async function saveTranscript(file: File, ownerId: string) {
  if (!file || file.size === 0) throw new AppError("Transkript dosyası zorunludur.");
  if (file.size > TRANSCRIPT_MAX_BYTES) throw new AppError("Transkript en fazla 10 MB olabilir.");
  if (!file.name.toLowerCase().endsWith(".pdf") || file.type !== "application/pdf") {
    throw new AppError("Transkript yalnızca PDF olabilir.");
  }
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw new AppError("Dosya içeriği geçerli bir PDF değil.");
  }

  const storedName = `${randomToken(18)}.pdf`;
  await mkdir(PRIVATE_DIR, { recursive: true });
  await writeFile(path.join(PRIVATE_DIR, storedName), buf, { flag: "wx" });

  return db.storedFile.create({
    data: {
      ownerId,
      kind: "transcript",
      originalName: file.name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120),
      storedName,
      mimeType: "application/pdf",
      size: buf.length,
      sha256: sha256(buf),
      visibility: "PRIVATE",
    },
  });
}

export async function readPrivateFile(storedName: string) {
  // storedName veritabanından gelir, yine de dizin dışına çıkışı engelle.
  if (!/^[A-Za-z0-9_-]+\.pdf$/.test(storedName)) throw new AppError("Geçersiz dosya.");
  return readFile(path.join(PRIVATE_DIR, storedName));
}

/** Özel dosyanın içeriğini diskten siler (saklama süresi dolunca / hesap silinince). Kayıt satırı çağıran tarafta işaretlenir. */
export async function deletePrivateFile(storedName: string) {
  if (!/^[A-Za-z0-9_-]+\.pdf$/.test(storedName)) return;
  await unlink(path.join(PRIVATE_DIR, storedName)).catch(() => {});
}

// ─────────────────────────── Görseller ───────────────────────────


const MEDIA_DIR = path.join(process.cwd(), "storage", "media");
const GAMES_DIR = path.join(process.cwd(), "storage", "games");

/**
 * Görsel yükleme: tür içerikten (imza baytları) belirlenir, uzantı ve dosya adı sunucuda üretilir.
 * Kullanıcının gönderdiği ad yalnızca gösterim için, temizlenerek saklanır.
 */
export async function saveImage(file: File, ownerId: string) {
  if (!file || file.size === 0) throw new AppError("Görsel dosyası seçin.");
  if (file.size > 5 * 1024 * 1024) throw new AppError("Görsel en fazla 5 MB olabilir.");
  const buf = Buffer.from(await file.arrayBuffer());
  const check = validateImage(buf);
  if (!check.ok) throw new AppError(check.error);

  const storedName = `${randomToken(18)}.${check.type.ext}`;
  await mkdir(MEDIA_DIR, { recursive: true });
  await writeFile(path.join(MEDIA_DIR, storedName), buf, { flag: "wx" });
  return db.storedFile.create({
    data: {
      ownerId, kind: "image", storedName, mimeType: check.type.mime, size: buf.length, sha256: sha256(buf), visibility: "PRIVATE",
      originalName: file.name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120),
    },
  });
}

/** Saklanan medya dosyası adı: yalnızca sunucunun ürettiği biçim (dizin dışına çıkış olanaksız). */
const MEDIA_NAME = /^[A-Za-z0-9_-]+\.(png|jpg|gif|webp|mp4|webm)$/;

export async function readMedia(storedName: string) {
  if (!MEDIA_NAME.test(storedName)) throw new AppError("Geçersiz dosya.");
  return readFile(path.join(MEDIA_DIR, storedName));
}

export async function deleteMedia(storedName: string) {
  if (!MEDIA_NAME.test(storedName)) return;
  await unlink(path.join(MEDIA_DIR, storedName)).catch(() => {});
}

/**
 * Etkinlik logosu, kapak görseli ve sponsor logosu: herkese açık "marka" görselleri.
 * Yeniden kodlanır (EXIF silinir, WebP), en uzun kenar sınırlanır.
 */
export async function saveBrandImage(file: File, ownerId: string, maxEdge: number) {
  if (!file || file.size === 0) throw new AppError("Görsel dosyası seçin.");
  if (file.size > 5 * 1024 * 1024) throw new AppError("Görsel en fazla 5 MB olabilir.");
  const buf = Buffer.from(await file.arrayBuffer());
  const check = validateImage(buf);
  if (!check.ok) throw new AppError(check.error);
  let out: Buffer;
  try {
    out = await sharp(buf, { failOn: "error", limitInputPixels: 40_000_000 }).rotate().resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true }).webp({ quality: 86 }).toBuffer();
  } catch {
    throw new AppError("Görsel işlenemedi; dosya bozuk ya da çözünürlüğü çok yüksek olabilir.");
  }
  const storedName = `${randomToken(18)}.webp`;
  await mkdir(MEDIA_DIR, { recursive: true });
  await writeFile(path.join(MEDIA_DIR, storedName), out, { flag: "wx" });
  return db.storedFile.create({
    data: { ownerId, kind: "brand", storedName, mimeType: "image/webp", size: out.length, sha256: sha256(out), visibility: "PUBLIC", originalName: file.name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120) || "gorsel" },
  });
}

// ─────────────────────────── Paylaşılan fotoğraf ve videolar ───────────────────────────

const cleanName = (name: string) => name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120) || "dosya";
/** Küçük görselin dosya adı (gösterim dosyasından türetilir). */
export const thumbNameOf = (storedName: string) => storedName.replace(/\.webp$/, "_k.webp");

/**
 * Fotoğraf yeniden kodlanarak saklanır:
 *  - EXIF üstverisi (çekim konumu/GPS, cihaz bilgisi) SİLİNİR — kişisel veri sızmasın;
 *  - yön bilgisi uygulanır, en uzun kenar sınırlanır, WebP'ye çevrilir (görsel optimizasyonu);
 *  - ayrıca galeri için küçük bir kopya üretilir.
 * Yeniden kodlama, görselin içine gizlenmiş yabancı içeriği de (çok biçimli dosya) etkisiz kılar.
 * Aşırı büyük çözünürlük (açılınca belleği dolduran "piksel bombası") reddedilir.
 */
export async function savePhoto(bytes: Uint8Array, ownerId: string, originalName: string) {
  let display: { data: Buffer; info: OutputInfo }, thumb: Buffer;
  try {
    const source = () => sharp(bytes, { failOn: "error", limitInputPixels: 40_000_000 }).rotate();
    display = await source().resize({ width: MEDIA_LIMITS.displayEdge, height: MEDIA_LIMITS.displayEdge, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    thumb = await source().resize({ width: MEDIA_LIMITS.thumbEdge, height: MEDIA_LIMITS.thumbEdge, fit: "inside", withoutEnlargement: true }).webp({ quality: 72 }).toBuffer();
  } catch {
    throw new AppError("Görsel işlenemedi; dosya bozuk ya da çözünürlüğü çok yüksek olabilir.");
  }
  const storedName = `${randomToken(18)}.webp`;
  await mkdir(MEDIA_DIR, { recursive: true });
  await writeFile(path.join(MEDIA_DIR, storedName), display.data, { flag: "wx" });
  await writeFile(path.join(MEDIA_DIR, thumbNameOf(storedName)), thumb, { flag: "wx" });
  const file = await db.storedFile.create({
    data: { ownerId, kind: "media", storedName, mimeType: "image/webp", size: display.data.length, sha256: sha256(display.data), visibility: "PRIVATE", originalName: cleanName(originalName) },
  });
  return { file, width: display.info.width, height: display.info.height };
}

/** Video olduğu gibi saklanır (türü imza baytlarından doğrulanmıştır); ad ve uzantı sunucuda üretilir. */
export async function saveVideo(bytes: Uint8Array, ownerId: string, originalName: string, type: VideoType) {
  const storedName = `${randomToken(18)}.${type.ext}`;
  await mkdir(MEDIA_DIR, { recursive: true });
  await writeFile(path.join(MEDIA_DIR, storedName), bytes, { flag: "wx" });
  const file = await db.storedFile.create({
    data: { ownerId, kind: "video", storedName, mimeType: type.mime, size: bytes.length, sha256: sha256(Buffer.from(bytes)), visibility: "PRIVATE", originalName: cleanName(originalName) },
  });
  return { file };
}

/** Paylaşımın dosyalarını (ve varsa küçük görselini) diskten siler. */
export async function deleteMediaFiles(storedName: string) {
  await deleteMedia(storedName);
  if (storedName.endsWith(".webp")) await deleteMedia(thumbNameOf(storedName));
}

export async function mediaSize(storedName: string) {
  if (!MEDIA_NAME.test(storedName)) throw new AppError("Geçersiz dosya.");
  return (await stat(path.join(MEDIA_DIR, storedName))).size;
}

/** Dosyanın [start, end] (kapsayıcı) bayt aralığını okur — video oynatıcının parça istekleri için. */
export async function readMediaRange(storedName: string, start: number, end: number) {
  if (!MEDIA_NAME.test(storedName)) throw new AppError("Geçersiz dosya.");
  const handle = await open(path.join(MEDIA_DIR, storedName), "r");
  try {
    const buf = Buffer.alloc(end - start + 1);
    const { bytesRead } = await handle.read(buf, 0, buf.length, start);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

// ─────────────────────────── HTML5 oyun derlemeleri ───────────────────────────

/**
 * Zip'i doğrular ve geçici bir klasöre açar. Önce yalnızca dosya listesi okunur ve kurallar
 * denetlenir (izinli tür, yol güvenliği, boyut/sayı sınırları); kural dışı tek dosya varsa hiçbir
 * şey diske yazılmaz. Dosyalar yalnızca statik olarak SUNULUR, sunucuda asla çalıştırılmaz.
 */
export async function extractBuild(zip: Uint8Array) {
  if (zip.length > BUILD_LIMITS.zipBytes) throw new AppError("Zip dosyası en fazla 50 MB olabilir.");
  if (!looksLikeZip(zip)) throw new AppError("Dosya geçerli bir zip değil.");

  const entries: ZipEntry[] = [];
  try {
    // 1. geçiş: hiçbir şeyi açmadan yalnızca adlar ve bildirilen boyutlar
    unzipSync(zip, { filter: (f) => (entries.push({ name: f.name, size: f.originalSize }), false) });
  } catch {
    throw new AppError("Zip dosyası okunamadı (bozuk olabilir).");
  }
  const plan = planBuild(entries);
  if (!plan.ok) throw new AppError(plan.error);

  const wanted = new Map(plan.files.map((f) => [f.zipName, f.path]));
  let data: Record<string, Uint8Array>;
  try {
    data = unzipSync(zip, { filter: (f) => wanted.has(f.name) });
  } catch {
    throw new AppError("Zip dosyası açılamadı (bozuk olabilir).");
  }
  // Bildirilen boyutlara güvenilmez: gerçek açılmış boyut yeniden denetlenir.
  const bytes = Object.values(data).reduce((s, d) => s + d.length, 0);
  if (bytes > BUILD_LIMITS.totalBytes) throw new AppError("Derlemenin açılmış boyutu 150 MB sınırını aşıyor.");

  const tmpDir = path.join(GAMES_DIR, `tmp-${randomToken(12)}`);
  try {
    for (const [zipName, rel] of wanted) {
      const target = path.resolve(tmpDir, rel);
      // Son savunma hattı: hedef, klasörün içinde kalmalı.
      if (!target.startsWith(path.resolve(tmpDir) + path.sep)) throw new AppError("Güvenli olmayan dosya yolu.");
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, data[zipName], { flag: "wx" });
    }
  } catch (e) {
    await rm(tmpDir, { recursive: true, force: true });
    throw e;
  }
  return { tmpDir, files: wanted.size, bytes };
}

const buildDir = (submissionId: string) => {
  if (!/^[a-z0-9]{10,40}$/.test(submissionId)) throw new AppError("Geçersiz derleme.");
  return path.join(GAMES_DIR, submissionId);
};

export const commitBuild = (tmpDir: string, submissionId: string) => rename(tmpDir, buildDir(submissionId));
export const discardBuild = (tmpDir: string) => rm(tmpDir, { recursive: true, force: true });

/** Derlemeden tek dosya okur. `relPath` çağıran tarafta `safePlayPath` ile doğrulanmış olmalıdır. */
export async function readBuildFile(submissionId: string, relPath: string) {
  const base = path.resolve(buildDir(submissionId));
  const target = path.resolve(base, relPath);
  if (!target.startsWith(base + path.sep)) return null;
  return readFile(target).catch(() => null);
}

/** Seed ve testler için: dosyaları doğrudan bir derleme klasörüne yazar. */
export async function writeBuildFiles(submissionId: string, files: Record<string, string | Uint8Array>) {
  const base = buildDir(submissionId);
  await rm(base, { recursive: true, force: true });
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(base, rel);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}
