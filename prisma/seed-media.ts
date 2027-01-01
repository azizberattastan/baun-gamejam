/**
 * Demo galeri verisi (tamamı sentetik). Fotoğraf yerine, kod ile çizilen sahneler kullanılır:
 * gerçek kişi görüntüsü yoktur. Dosyalar uygulamanın yaptığı gibi WebP + küçük kopya olarak yazılır.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import sharp from "sharp";
import type { MediaVisibility, PrismaClient } from "@prisma/client";

const PALETTES = [
  ["#0b1026", "#1e3a8a", "#22d3ee", "#facc15"], ["#1a0b2e", "#6d28d9", "#f472b6", "#fde68a"], ["#052e16", "#166534", "#86efac", "#fde047"],
  ["#2a0a0a", "#9a3412", "#fb923c", "#fef3c7"], ["#0c0a09", "#44403c", "#f97316", "#38bdf8"], ["#082f49", "#0369a1", "#7dd3fc", "#f0abfc"],
];

/** Tekrarlanabilir sözde rastgele sayı üreteci (aynı tohum → aynı sahne). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** "Jam salonu" sahnesi: degrade arka plan, ışıklar, masalar ve parlayan ekranlar. */
function sceneSvg(seed: number, w: number, h: number) {
  const r = rng(seed);
  const [bg, mid, glow, accent] = PALETTES[seed % PALETTES.length];
  const floor = Math.round(h * 0.72);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="${mid}"/></linearGradient></defs>`;
  s += `<rect width="${w}" height="${h}" fill="url(#g)"/>`;
  for (let i = 0; i < 9; i++) s += `<circle cx="${Math.round(r() * w)}" cy="${Math.round(r() * floor * 0.7)}" r="${Math.round(30 + r() * 110)}" fill="${i % 3 ? glow : accent}" opacity="${(0.06 + r() * 0.14).toFixed(2)}"/>`;
  for (let i = 0; i < 70; i++) s += `<rect x="${Math.round(r() * w)}" y="${Math.round(r() * floor * 0.8)}" width="4" height="4" fill="${accent}" opacity="${(0.3 + r() * 0.6).toFixed(2)}"/>`;
  s += `<rect y="${floor}" width="${w}" height="${h - floor}" fill="${bg}"/>`;
  const desks = 3 + Math.floor(r() * 3);
  for (let i = 0; i < desks; i++) {
    const dw = w / (desks + 1), x = Math.round(dw * 0.5 + i * dw + (r() - 0.5) * dw * 0.2), mh = Math.round(h * (0.12 + r() * 0.08)), mw = Math.round(mh * 1.5);
    s += `<rect x="${x - mw}" y="${floor - 14}" width="${mw * 2}" height="14" fill="${mid}"/>`;
    s += `<rect x="${x - mw / 2}" y="${floor - 14 - mh}" width="${mw}" height="${mh}" rx="6" fill="${glow}" opacity="0.9"/>`;
    s += `<rect x="${x - mw / 2 + 8}" y="${floor - 6 - mh}" width="${mw - 16}" height="${mh - 16}" fill="${bg}" opacity="0.55"/>`;
    for (let k = 0; k < 4; k++) s += `<rect x="${x - mw / 2 + 16}" y="${floor - mh + 8 + k * (mh / 6)}" width="${Math.round((mw - 40) * (0.3 + r() * 0.7))}" height="5" fill="${accent}" opacity="0.8"/>`;
    // sandalyedeki oyuncu: basit bir siluet
    const px = x + (r() > 0.5 ? mw : -mw) * 0.9, ph = Math.round(h * 0.2);
    s += `<circle cx="${px}" cy="${floor - ph}" r="${Math.round(ph * 0.22)}" fill="${bg}"/><rect x="${px - ph * 0.25}" y="${floor - ph * 0.8}" width="${ph * 0.5}" height="${ph * 0.8}" rx="10" fill="${bg}"/>`;
  }
  return Buffer.from(s + "</svg>");
}

async function writePhoto(dir: string, seed: number, portrait: boolean) {
  const [w, h] = portrait ? [1067, 1600] : [1600, 1067];
  const source = await sharp(sceneSvg(seed, w, h)).png().toBuffer();
  const display = await sharp(source).webp({ quality: 82 }).toBuffer();
  const thumb = await sharp(source).resize({ width: 480, height: 480, fit: "inside" }).webp({ quality: 72 }).toBuffer();
  const storedName = `${randomBytes(18).toString("base64url")}.webp`;
  await writeFile(path.join(dir, storedName), display);
  await writeFile(path.join(dir, storedName.replace(/\.webp$/, "_k.webp")), thumb);
  return { storedName, size: display.length, sha256: createHash("sha256").update(display).digest("hex"), width: w, height: h };
}

export type SeedMediaPost = { caption: string; visibility?: MediaVisibility; album?: string; portrait?: boolean; tagTeam?: boolean; likes?: number; comments?: string[]; report?: string };

/**
 * Etkinlikte hiç paylaşım yoksa verilenleri ekler. Paylaşanlar etkinliğin takım üyeleri ve
 * organizatörüdür; beğeni ve yorumlar diğer üyelerden gelir.
 */
export async function seedMedia(db: PrismaClient, eventId: string, organizerId: string, albums: string[], posts: SeedMediaPost[], startAt: Date, seedBase: number) {
  if ((await db.mediaPost.count({ where: { eventId } })) > 0) return 0;
  const dir = path.join(process.cwd(), "storage", "media");
  await mkdir(dir, { recursive: true });
  const members = await db.teamMember.findMany({ where: { eventId }, select: { userId: true, teamId: true }, orderBy: [{ teamId: "asc" }, { userId: "asc" }] });
  if (members.length === 0) return 0;
  const albumIds = new Map<string, string>();
  for (const title of albums) albumIds.set(title, (await db.mediaAlbum.create({ data: { eventId, title, createdById: organizerId, createdAt: startAt } })).id);

  for (const [i, p] of posts.entries()) {
    const author = i % 5 === 4 ? { userId: organizerId, teamId: null as string | null } : members[(i * 3) % members.length];
    const photo = await writePhoto(dir, seedBase + i, !!p.portrait);
    const createdAt = new Date(startAt.getTime() + i * 47 * 60_000);
    const file = await db.storedFile.create({
      data: { ownerId: author.userId, kind: "media", originalName: `kare-${i + 1}.webp`, storedName: photo.storedName, mimeType: "image/webp", size: photo.size, sha256: photo.sha256, createdAt },
    });
    const others = members.map((m) => m.userId).filter((u) => u !== author.userId);
    const post = await db.mediaPost.create({
      data: {
        eventId, authorId: author.userId, kind: "PHOTO", fileId: file.id, caption: p.caption, visibility: p.visibility ?? "PUBLIC", albumId: p.album ? (albumIds.get(p.album) ?? null) : null,
        width: photo.width, height: photo.height, createdAt,
        tags: p.tagTeam && author.teamId ? { create: [{ teamId: author.teamId }] } : undefined,
        likes: { create: others.slice(0, Math.min(p.likes ?? 0, others.length)).map((userId, k) => ({ userId, createdAt: new Date(createdAt.getTime() + (k + 1) * 180_000) })) },
        comments: { create: (p.comments ?? []).map((body, k) => ({ authorId: others[(i + k * 2 + 1) % others.length], body, createdAt: new Date(createdAt.getTime() + (k + 1) * 600_000) })) },
      },
    });
    if (p.report) await db.mediaReport.create({ data: { eventId, postId: post.id, reporterId: others[(i + 3) % others.length], reason: "PRIVACY", note: p.report } });
  }
  return posts.length;
}
