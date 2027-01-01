/**
 * Demo için oynanabilir HTML5 oyun derlemeleri ve kapak görselleri üretir (dış dosya gerektirmez).
 * Oyunlar, arşivdeki etkinliğin "Tek Tuş" temasına uygun, tek tuşla oynanan küçük örneklerdir;
 * hepsi aynı mini motoru farklı renk ve ayarlarla kullanır.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import type { PrismaClient } from "@prisma/client";

export type Skin = { bg: string; player: string; obstacle: string; accent: string; speed: number; gravity: number; gap: number };

export const SKINS: Skin[] = [
  { bg: "#0b1026", player: "#facc15", obstacle: "#64748b", accent: "#22d3ee", speed: 5.2, gravity: 0.62, gap: 78 },
  { bg: "#052e16", player: "#4ade80", obstacle: "#166534", accent: "#fde047", speed: 4.4, gravity: 0.5, gap: 92 },
  { bg: "#2a0a1f", player: "#fb7185", obstacle: "#7e22ce", accent: "#f0abfc", speed: 5.8, gravity: 0.7, gap: 70 },
  { bg: "#0c0a09", player: "#fde68a", obstacle: "#44403c", accent: "#fb923c", speed: 4.0, gravity: 0.55, gap: 100 },
];

export function gameFiles(title: string, s: Skin): Record<string, string> {
  const html = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title.replace(/[<>&"]/g, "")}</title>
<style>
  html, body { margin: 0; height: 100%; background: ${s.bg}; overflow: hidden; }
  canvas { display: block; width: 100%; height: 100%; image-rendering: pixelated; touch-action: none; }
</style>
</head>
<body>
<canvas id="c" width="640" height="360" aria-label="${title.replace(/[<>&"]/g, "")}"></canvas>
<script src="game.js"></script>
</body>
</html>
`;
  const js = `// Tek tuşlu örnek oyun: Boşluk / tıklama / dokunma ile zıpla, engellere çarpma.
(function () {
  var CFG = ${JSON.stringify({ title, ...s })};
  var c = document.getElementById("c"), x = c.getContext("2d");
  var W = c.width, H = c.height, GROUND = H - 48;
  var p, obs, score, best = 0, state, tick;

  function reset() { p = { y: GROUND - 28, vy: 0, on: true }; obs = []; score = 0; tick = 0; state = "ready"; }
  function press() {
    if (state === "over") { reset(); return; }
    if (state === "ready") state = "play";
    if (p.on) { p.vy = -11.5; p.on = false; }
  }
  addEventListener("keydown", function (e) { if (e.code === "Space" || e.code === "ArrowUp") { e.preventDefault(); press(); } });
  c.addEventListener("pointerdown", function (e) { e.preventDefault(); press(); });

  function update() {
    if (state !== "play") return;
    tick++;
    p.vy += CFG.gravity; p.y += p.vy;
    if (p.y >= GROUND - 28) { p.y = GROUND - 28; p.vy = 0; p.on = true; }
    var speed = CFG.speed + score * 0.04;
    if (tick % Math.max(38, Math.round(CFG.gap - score * 0.6)) === 0) obs.push({ x: W + 20, w: 18 + Math.random() * 16, h: 22 + Math.random() * 30 });
    for (var i = obs.length - 1; i >= 0; i--) {
      var o = obs[i]; o.x -= speed;
      if (o.x + o.w < 0) { obs.splice(i, 1); score++; continue; }
      if (80 < o.x + o.w && 80 + 28 > o.x && p.y + 28 > GROUND - o.h) { state = "over"; best = Math.max(best, score); }
    }
  }
  function text(t, px, y, color) { x.fillStyle = color; x.font = "bold " + px + "px monospace"; x.textAlign = "center"; x.fillText(t, W / 2, y); }
  function draw() {
    x.fillStyle = CFG.bg; x.fillRect(0, 0, W, H);
    x.fillStyle = CFG.accent; for (var i = 0; i < 24; i++) x.fillRect((i * 97 - tick * 0.6) % W + (i * 97 - tick * 0.6 < 0 ? W : 0), (i * 53) % (GROUND - 40), 2, 2);
    x.fillStyle = CFG.obstacle; x.fillRect(0, GROUND, W, H - GROUND);
    obs.forEach(function (o) { x.fillRect(o.x, GROUND - o.h, o.w, o.h); });
    x.fillStyle = CFG.player; x.fillRect(80, p.y, 28, 28);
    x.fillStyle = CFG.bg; x.fillRect(98, p.y + 7, 5, 5);
    text(String(score), 28, 44, CFG.accent);
    if (state === "ready") { text(CFG.title, 30, 150, CFG.player); text("Başlamak için BOŞLUK ya da dokun", 15, 184, CFG.accent); }
    if (state === "over") { text("OYUN BİTTİ", 30, 150, CFG.player); text("Skor " + score + "  -  En iyi " + best, 15, 184, CFG.accent); text("Tekrar için BOŞLUK", 13, 210, CFG.accent); }
  }
  function loop() { update(); draw(); requestAnimationFrame(loop); }
  reset(); loop();
})();
`;
  return { "index.html": html, "game.js": js };
}

// ───────── Küçük PNG üretici (kapak görselleri için) ─────────

function chunk(type: string, data: Buffer) {
  const head = Buffer.from(type, "latin1");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head, data])) >>> 0);
  return Buffer.concat([len, head, data, crc]);
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Oyunun renkleriyle piksel sahne: zemin, engeller, oyuncu ve yıldızlar. */
export function coverPng(s: Skin, seed: number): Buffer {
  const W = 480, H = 270, B = 6; // B: "piksel" boyutu
  const bg = rgb(s.bg), pl = rgb(s.player), ob = rgb(s.obstacle), ac = rgb(s.accent);
  const raw = Buffer.alloc((W * 3 + 1) * H);
  const ground = H - 54;
  const obstacles = [0, 1, 2, 3].map((i) => ({ x: 150 + i * 84 + ((seed * (i + 3) * 17) % 30), h: 30 + ((seed * (i + 1) * 31) % 48) }));
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0; // satır filtresi: yok
    for (let px = 0; px < W; px++) {
      const bx = Math.floor(px / B), by = Math.floor(y / B);
      let col = bg;
      if ((bx * 7 + by * 13 + seed) % 37 === 0 && y < ground - 30) col = ac; // yıldızlar
      if (y >= ground) col = ob;
      for (const o of obstacles) if (px >= o.x && px < o.x + 24 && y >= ground - o.h && y < ground) col = ob;
      if (px >= 66 && px < 102 && y >= ground - 96 && y < ground - 60) col = pl; // zıplayan oyuncu
      if (px >= 90 && px < 96 && y >= ground - 87 && y < ground - 81) col = bg; // göz
      if (y >= ground && y < ground + B) col = ac; // zemin çizgisi
      raw.set(col, y * (W * 3 + 1) + 1 + px * 3);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8 bit, RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/**
 * Yayınlanmış ama derlemesi/kapağı olmayan oyunlara oynanabilir derleme ve kapak ekler.
 * Tekrar çalıştırılabilir: kapakları ve oyna anahtarlarını değiştirmez, örnek oyun dosyalarını günceller.
 */
export async function seedGameAssets(db: PrismaClient, eventId: string) {
  const root = path.join(process.cwd(), "storage");
  const games = await db.game.findMany({
    where: { eventId, status: "PUBLISHED" },
    orderBy: { createdAt: "asc" },
    include: { finalSubmission: true, images: true, team: { include: { members: { take: 1 } } } },
  });
  let n = 0;
  for (const [i, g] of games.entries()) {
    const skin = SKINS[i % SKINS.length];
    // Arşiv etkinliğinin oyunları tamamen örnek veridir (teslim süresi dolduğu için gerçek yükleme de
    // yapılamaz); dosyalar her çalıştırmada yeniden yazılır, oyna anahtarı korunur.
    if (g.finalSubmission) {
      const files = gameFiles(g.title, skin);
      const dir = path.join(root, "games", g.finalSubmission.id);
      await mkdir(dir, { recursive: true });
      let bytes = 0;
      for (const [name, content] of Object.entries(files)) {
        await writeFile(path.join(dir, name), content);
        bytes += Buffer.byteLength(content);
      }
      await db.gameSubmission.update({
        where: { id: g.finalSubmission.id },
        data: { playToken: g.finalSubmission.playToken ?? randomBytes(32).toString("base64url"), buildFiles: Object.keys(files).length, buildBytes: bytes },
      });
      if (!g.finalSubmission.playToken) n++;
    }
    if (!g.images.some((im) => im.kind === "COVER") && g.team.members[0]) {
      const png = coverPng(skin, i + 3);
      const storedName = `${randomBytes(18).toString("base64url")}.png`;
      await mkdir(path.join(root, "media"), { recursive: true });
      await writeFile(path.join(root, "media", storedName), png);
      const file = await db.storedFile.create({
        data: { ownerId: g.team.members[0].userId, kind: "image", originalName: "kapak.png", storedName, mimeType: "image/png", size: png.length, sha256: "demo" },
      });
      await db.gameImage.create({ data: { gameId: g.id, fileId: file.id, kind: "COVER" } });
    }
  }
  return n;
}
