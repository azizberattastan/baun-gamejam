/**
 * Aday puanlama ve sıralama — saf fonksiyonlar (veritabanı yok), birim testleri kolay.
 *
 * Kriter puanı: her organizatör bağımsız puan verir; kriter başına organizatör ortalaması
 * alınır, 0-1 aralığına indirgenir ve kriter ağırlığıyla (toplam 100) çarpılır → 0-100.
 * Öncelik: öncelikli sınıflar ve önceki yıllarda reddedilenler etkinlik ayarındaki bonusu alır.
 */

export type Criterion = { id: string; weight: number; maxScore: number };
export type ScoreRow = { criterionId: string; organizerId: string; score: number };

export const WEIGHT_TOTAL = 100;

/** Ağırlıklar pozitif olmalı ve toplamı tam 100 etmeli (kabul testi 15). */
export function validateWeights(weights: number[]): string | null {
  if (weights.length === 0) return "En az bir kriter olmalı.";
  if (weights.some((w) => !Number.isFinite(w) || w <= 0)) return "Her kriterin ağırlığı 0'dan büyük olmalı.";
  const sum = Math.round(weights.reduce((a, b) => a + b, 0) * 100) / 100;
  if (sum !== WEIGHT_TOTAL) return `Ağırlıkların toplamı 100 olmalı (şu an ${sum}).`;
  return null;
}

/** Ağırlıklı kriter puanı (0-100). Hiç puan yoksa null. Puanlanmamış kriter 0 sayılır. */
export function weightedScore(criteria: Criterion[], scores: ScoreRow[]): number | null {
  if (scores.length === 0) return null;
  let total = 0;
  for (const c of criteria) {
    const mine = scores.filter((s) => s.criterionId === c.id);
    if (mine.length === 0) continue;
    const avg = mine.reduce((a, s) => a + s.score, 0) / mine.length;
    total += (Math.min(Math.max(avg, 0), c.maxScore) / c.maxScore) * c.weight;
  }
  return Math.round(total * 100) / 100;
}

export type PriorityRules = { classYears: number[]; classBonus: number; rejectedBonus: number };

export function priorityBonus(rules: PriorityRules, a: { classYear: number; previousRejections: number }) {
  return (rules.classYears.includes(a.classYear) ? rules.classBonus : 0) + (a.previousRejections > 0 ? rules.rejectedBonus : 0);
}

export function finalScore(base: number | null, bonus: number): number | null {
  return base === null ? null : Math.round((base + bonus) * 100) / 100;
}

export type Rankable = { id: string; total: number | null; gpa: number; createdAt: Date };

/**
 * Sıralama: toplam puan (yüksekten düşüğe) → not ortalaması → erken başvuru.
 * Puanlanmamış adaylar sona kalır. Eşitlik kuralı deterministiktir.
 */
export function rank<T extends Rankable>(apps: T[]): T[] {
  return [...apps].sort(
    (a, b) =>
      (b.total ?? -1) - (a.total ?? -1) || b.gpa - a.gpa || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  );
}

/** Kontenjana göre öneri: ilk `slots` kişi asil, kalanlar yedek; puanı olmayana öneri yapılmaz. */
export function suggest<T extends Rankable>(ranked: T[], slots: number): Map<string, "PRIMARY" | "RESERVE" | null> {
  const out = new Map<string, "PRIMARY" | "RESERVE" | null>();
  let i = 0;
  for (const a of ranked) {
    if (a.total === null) out.set(a.id, null);
    else out.set(a.id, i++ < slots ? "PRIMARY" : "RESERVE");
  }
  return out;
}
