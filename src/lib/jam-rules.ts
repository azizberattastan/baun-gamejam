/**
 * Game Jam ve oyun teslimi kuralları — saf fonksiyonlar (veritabanı yok), birim testleri kolay.
 */

export type JamWindow = { jamStart: Date | null; jamEnd: Date | null };
export type JamState = "unscheduled" | "before" | "open" | "closed";

/** Yarışma penceresinin durumu. Teslim yalnızca "open" iken yapılabilir. */
export function jamState(e: JamWindow, now = new Date()): JamState {
  if (!e.jamStart || !e.jamEnd) return "unscheduled";
  if (now < e.jamStart) return "before";
  return now <= e.jamEnd ? "open" : "closed";
}

/**
 * Takımın teslim/oyun kaydı üzerinde değişiklik yapıp yapamayacağı; yapamıyorsa nedeni.
 * Son tarihten sonra takım hiçbir değişiklik yapamaz (kabul testi 13); süre uzatılırsa pencere yeniden açılır.
 */
export function submissionBlockReason(e: JamWindow, now = new Date()): string | null {
  switch (jamState(e, now)) {
    case "unscheduled":
      return "Game Jam tarihleri henüz belirlenmedi.";
    case "before":
      return "Game Jam henüz başlamadı; teslim yarışma başlayınca açılır.";
    case "closed":
      return "Teslim süresi doldu. Değişiklik için organizatörle iletişime geçin.";
    default:
      return null;
  }
}

/** Sıradaki sürüm numarası (1'den başlar, boşluk bırakmaz). */
export function nextVersion(existing: number[]): number {
  return existing.length ? Math.max(...existing) + 1 : 1;
}

/** Süre uzatma: yeni bitiş mevcut bitişten ve şimdiden sonra olmalı. */
export function validateExtension(currentEnd: Date | null, newEnd: Date, now = new Date()): string | null {
  if (!currentEnd) return "Önce Game Jam bitiş tarihi belirlenmeli.";
  if (newEnd <= currentEnd) return "Yeni bitiş, mevcut bitiş tarihinden sonra olmalı.";
  if (newEnd <= now) return "Yeni bitiş gelecekte bir zaman olmalı.";
  return null;
}

/** Oyun adından adres parçası (slug). Türkçe harfler sadeleştirilir. */
export function gameSlug(title: string): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" };
  const s = title
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşü]/g, (c) => map[c])
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  return s || "oyun";
}

/** Yalnızca https bağlantıları kabul edilir (javascript:, data: gibi şemalar XSS riski taşır). */
export function isSafeUrl(v: string): boolean {
  if (!/^https:\/\/[^\s"'<>]+$/i.test(v)) return false;
  try {
    return new URL(v).protocol === "https:";
  } catch {
    return false;
  }
}

const GITHUB_REPO = /^https:\/\/github\.com\/[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}\/?$/;
export const isGithubRepoUrl = (v: string) => GITHUB_REPO.test(v);

export type TaskCounts = { todo: number; doing: number; done: number };
/** Görev ilerlemesi (%). Görev yoksa 0. */
export function taskProgress(c: TaskCounts): number {
  const total = c.todo + c.doing + c.done;
  return total === 0 ? 0 : Math.round((c.done / total) * 100);
}
