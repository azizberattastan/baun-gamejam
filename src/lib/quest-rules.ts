/**
 * Görev günlüğü ve seviye hesabı (saf fonksiyonlar).
 * Görevler süs değildir: her biri kullanıcının platformdaki GERÇEK bir adımını gösterir
 * (e-posta doğrulama, başvuru, eğitime katılım, oyun teslimi…). XP yalnızca tamamlanan adımlardan gelir.
 */

export type Quest = {
  key: string;
  title: string;
  /** Kısa durum metni: "3 / 5 eğitim", "Son gün 14 Ocak" … */
  detail?: string;
  xp: number;
  done: boolean;
  href?: string;
  /** Kısmi ilerleme (0–1); verilmezse done → 1, değilse 0 */
  progress?: number;
  /** Yaklaşan son tarih ya da dikkat gerektiren durum */
  urgent?: boolean;
};

export const XP_PER_LEVEL = 100;
const TITLES = ["Çaylak", "Acemi Geliştirici", "Jam Yolcusu", "Piksel Ustası", "Seviye Tasarımcısı", "Jam Gazisi", "Efsane"];

export function levelOf(xp: number) {
  const safe = Math.max(0, Math.floor(xp));
  const level = 1 + Math.floor(safe / XP_PER_LEVEL);
  return { level, title: TITLES[Math.min(level - 1, TITLES.length - 1)], into: safe % XP_PER_LEVEL, need: XP_PER_LEVEL, xp: safe };
}

export function questSummary(quests: Quest[]) {
  const earned = quests.filter((q) => q.done).reduce((s, q) => s + q.xp, 0);
  const total = quests.reduce((s, q) => s + q.xp, 0);
  const open = quests.filter((q) => !q.done);
  return {
    ...levelOf(earned), earned, total, done: quests.length - open.length, count: quests.length,
    // Sıradaki görev: önce acil olan, sonra listedeki ilk açık görev
    next: open.find((q) => q.urgent) ?? open[0] ?? null,
  };
}

/** Organizatör/eğitmen/jüri için bekleyen iş: sayı sıfırsa gösterilmez. */
export type Todo = { key: string; label: string; count: number; href: string; tone: "danger" | "warning" | "primary" };
export const activeTodos = (todos: Todo[]) => todos.filter((t) => t.count > 0).sort((a, b) => rank(a.tone) - rank(b.tone) || b.count - a.count);
const rank = (t: Todo["tone"]) => ({ danger: 0, warning: 1, primary: 2 })[t];
