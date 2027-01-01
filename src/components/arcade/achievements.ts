/**
 * Başarımlar: siteyi keşfetmeyi ödüllendiren eğlence katmanı.
 * Tamamen tarayıcıda (localStorage) tutulur; hiçbir yetki ya da iş kuralı buna bağlı değildir.
 */

export type AchievementId =
  | "player-one" | "explorer" | "historian" | "quest-ready" | "theme-switch" | "curious" | "dj"
  | "bug-hunter" | "sharpshooter" | "debug-master" | "cheat-code" | "lost-level";

export type Achievement = { id: AchievementId; title: string; desc: string; hint: string; xp: number; secret?: boolean };

export const ACHIEVEMENTS: Achievement[] = [
  { id: "player-one", title: "Player 1 Ready", desc: "Platforma ilk adımını attın.", hint: "Siteyi ziyaret et.", xp: 10 },
  { id: "explorer", title: "Kâşif", desc: "Bir etkinliğin sayfasını inceledin.", hint: "Bir etkinlik sayfası aç.", xp: 20 },
  { id: "historian", title: "Arşiv Kurdu", desc: "Geçmiş bir jam'in arşiv kaydına baktın.", hint: "Arşivlenmiş bir etkinliği aç.", xp: 30 },
  { id: "quest-ready", title: "Göreve Hazır", desc: "Başvuru formunu açtın.", hint: "Bir etkinliğin başvuru formuna git.", xp: 40 },
  { id: "curious", title: "Meraklı", desc: "Sık sorulan bir sorunun cevabını açtın.", hint: "SSS bölümünde bir soruya tıkla.", xp: 15 },
  { id: "theme-switch", title: "Gece / Gündüz", desc: "Açık ve koyu tema arasında geçiş yaptın.", hint: "Temayı değiştir.", xp: 15 },
  { id: "dj", title: "DJ", desc: "8-bit ses efektlerini açtın.", hint: "Ses düğmesine bas.", xp: 15 },
  { id: "bug-hunter", title: "Bug Avcısı", desc: "Arka plandaki oyunu başlattın.", hint: "Ana sayfada Press Start'a bas.", xp: 25 },
  { id: "sharpshooter", title: "Keskin Nişancı", desc: "Bug Avcısı'nda 100 puana ulaştın.", hint: "Oyunda 100 puan yap.", xp: 50 },
  { id: "debug-master", title: "Debug Ustası", desc: "Bug Avcısı'nda 500 puana ulaştın.", hint: "Oyunda 500 puan yap.", xp: 100 },
  { id: "lost-level", title: "Kayıp Seviye", desc: "Haritada olmayan bir sayfaya düştün.", hint: "Gizli başarım.", xp: 20, secret: true },
  { id: "cheat-code", title: "Hile Kodu", desc: "Klasik kodu girdin: 30 can senindir.", hint: "Gizli başarım.", xp: 60, secret: true },
];

export const TOTAL_XP = ACHIEVEMENTS.reduce((s, a) => s + a.xp, 0);

const RANKS = [
  { min: 0, title: "Çaylak" },
  { min: 60, title: "Oyuncu" },
  { min: 150, title: "Usta" },
  { min: 280, title: "Efsane" },
];

/** XP'den seviye, unvan ve sonraki seviyeye ilerleme hesaplar. */
export function rankFor(xp: number) {
  let level = 0;
  for (let i = 0; i < RANKS.length; i++) if (xp >= RANKS[i].min) level = i;
  const next = RANKS[level + 1];
  return {
    level: level + 1,
    title: RANKS[level].title,
    into: xp - RANKS[level].min,
    span: next ? next.min - RANKS[level].min : 0,
    nextTitle: next?.title ?? null,
  };
}
