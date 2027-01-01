/**
 * Jüri değerlendirmesi, sıralama, ödüller ve halk oylaması kuralları — saf fonksiyonlar
 * (veritabanı yok), birim testleri kolay.
 *
 * Puanlama:
 *  - Her kriterin bir puan aralığı (en düşük–en yüksek) ve ağırlığı vardır; ağırlıklar toplamı 100'dür.
 *  - Bir jüri üyesinin oyun puanı: Σ ağırlık × (puan − en düşük) / (en yüksek − en düşük) → 0-100.
 *  - Oyunun nihai puanı: değerlendirmesini ONAYLAMIŞ jüri üyelerinin puan ortalaması.
 *
 * Eşitlik kuralları (sırayla): nihai puan → ağırlığı en yüksek kriterden başlayarak kriter
 * ortalamaları → halk oyu sayısı → kesin sürümünü daha erken teslim eden. Hepsi eşitse sıra paylaşılır.
 */
import { validateWeights } from "./scoring";

export type JuryCriterionRule = { id: string; name: string; weight: number; minScore: number; maxScore: number };

const round2 = (n: number) => Math.round(n * 100) / 100;
const lower = (s: string) => s.trim().toLocaleLowerCase("tr");

/** Kriter listesi doğrulaması: ağırlık toplamı 100, geçerli puan aralığı, benzersiz ad (kabul testi 15). */
export function validateCriteria(items: Omit<JuryCriterionRule, "id">[]): string | null {
  const weightError = validateWeights(items.map((i) => i.weight));
  if (weightError) return weightError;
  for (const i of items) {
    if (i.name.trim().length < 2) return "Kriter adı en az 2 karakter olmalı.";
    if (!Number.isInteger(i.minScore) || !Number.isInteger(i.maxScore)) return `"${i.name}": puan aralığı tam sayı olmalı.`;
    if (i.minScore < 0 || i.maxScore > 100) return `"${i.name}": puan aralığı 0 ile 100 arasında olmalı.`;
    if (i.maxScore <= i.minScore) return `"${i.name}": en yüksek puan en düşük puandan büyük olmalı.`;
  }
  if (new Set(items.map((i) => lower(i.name))).size !== items.length) return "Kriter adları benzersiz olmalı.";
  return null;
}

/**
 * Verilen puanların doğrulaması. Taslakta eksik kriter olabilir; onayda (`requireAll`) tüm
 * kriterler puanlanmış olmalıdır. Aralık dışı ya da tam sayı olmayan puan her zaman reddedilir.
 */
export function validateScores(criteria: JuryCriterionRule[], scores: Record<string, number>, requireAll: boolean): string | null {
  const byId = new Map(criteria.map((c) => [c.id, c]));
  for (const [id, score] of Object.entries(scores)) {
    const c = byId.get(id);
    if (!c) return "Bu etkinliğe ait olmayan bir kritere puan verilemez.";
    if (!Number.isInteger(score)) return `"${c.name}" puanı tam sayı olmalı.`;
    if (score < c.minScore || score > c.maxScore) return `"${c.name}" puanı ${c.minScore} ile ${c.maxScore} arasında olmalı.`;
  }
  if (requireAll) {
    const missing = criteria.filter((c) => !(c.id in scores));
    if (missing.length) return `Onaylamak için tüm kriterleri puanlayın. Eksik: ${missing.map((c) => c.name).join(", ")}.`;
  }
  return null;
}

/** Tek kriterde 0-100 arası yüzde. */
export const criterionPercent = (c: JuryCriterionRule, score: number) => ((score - c.minScore) / (c.maxScore - c.minScore)) * 100;

/** Bir jüri üyesinin oyuna verdiği ağırlıklı toplam puan (0-100). Puanlanmamış kriter 0 sayılır. */
export function evaluationTotal(criteria: JuryCriterionRule[], scores: Record<string, number>): number {
  let total = 0;
  for (const c of criteria) if (c.id in scores) total += (criterionPercent(c, scores[c.id]) * c.weight) / 100;
  return round2(total);
}

export type EvaluationInput = { gameId: string; jurorId: string; scores: Record<string, number> };
export type GameAggregate = { gameId: string; jurorCount: number; finalScore: number; byCriterion: Record<string, number> };

/** Onaylanmış değerlendirmelerden oyun başına nihai puan ve kriter ortalamaları. */
export function aggregate(criteria: JuryCriterionRule[], evaluations: EvaluationInput[]): GameAggregate[] {
  const byGame = new Map<string, EvaluationInput[]>();
  for (const e of evaluations) byGame.set(e.gameId, [...(byGame.get(e.gameId) ?? []), e]);
  return [...byGame.entries()].map(([gameId, list]) => ({
    gameId,
    jurorCount: list.length,
    finalScore: round2(list.reduce((s, e) => s + evaluationTotal(criteria, e.scores), 0) / list.length),
    byCriterion: Object.fromEntries(
      criteria.map((c) => [c.id, round2(list.reduce((s, e) => s + (c.id in e.scores ? criterionPercent(c, e.scores[c.id]) : 0), 0) / list.length)]),
    ),
  }));
}

export type RankInput = GameAggregate & { votes: number; submittedAt: Date };
export type RankedGame = RankInput & { rank: number; tieBreak: string | null };

/**
 * Nihai sıralama. Aynı nihai puana sahip oyunlar eşitlik kurallarıyla ayrılır; `tieBreak`
 * hangi kuralın belirleyici olduğunu söyler. Hiçbir kural ayıramazsa oyunlar aynı sırayı paylaşır.
 */
export function rankGames(criteria: JuryCriterionRule[], rows: RankInput[]): RankedGame[] {
  // Ağırlığı yüksek kriter önce; eşit ağırlıkta tanım sırası korunur (sort kararlıdır).
  const ordered = [...criteria].sort((a, b) => b.weight - a.weight);
  const rules: { label: string; cmp: (a: RankInput, b: RankInput) => number }[] = [
    ...ordered.map((c) => ({ label: `"${c.name}" kriter ortalaması`, cmp: (a: RankInput, b: RankInput) => (b.byCriterion[c.id] ?? 0) - (a.byCriterion[c.id] ?? 0) })),
    { label: "halk oyu sayısı", cmp: (a, b) => b.votes - a.votes },
    { label: "daha erken teslim", cmp: (a, b) => a.submittedAt.getTime() - b.submittedAt.getTime() },
  ];
  /** İki oyunu ayıran ilk kural; ayıramıyorsa null. */
  const decider = (a: RankInput, b: RankInput) => rules.find((r) => r.cmp(a, b) !== 0) ?? null;
  const compare = (a: RankInput, b: RankInput) => b.finalScore - a.finalScore || (decider(a, b)?.cmp(a, b) ?? 0) || a.gameId.localeCompare(b.gameId);

  const sorted = [...rows].sort(compare);
  const out: RankedGame[] = [];
  sorted.forEach((row, i) => {
    const prev = sorted[i - 1];
    const next = sorted[i + 1];
    const tiedPrev = prev && prev.finalScore === row.finalScore;
    const tiedNext = next && next.finalScore === row.finalScore;
    // Sıra: bir öncekiyle her kuralda eşitse onun sırasını paylaşır, değilse konumu (1, 2, 2, 4 düzeni).
    const shares = tiedPrev && !decider(prev, row);
    const rank = shares ? out[i - 1].rank : i + 1;
    let tieBreak: string | null = null;
    if (tiedPrev) tieBreak = decider(prev, row)?.label ?? "eşitlik bozulamadı, sıra paylaşıldı";
    else if (tiedNext) tieBreak = decider(row, next)?.label ?? "eşitlik bozulamadı, sıra paylaşıldı";
    out.push({ ...row, rank, tieBreak });
  });
  return out;
}

/** Tek kriterde en yüksek ortalamaya sahip oyun(lar). Eşitlikte ödül paylaşılır. */
export function criterionWinners(rows: GameAggregate[], criterionId: string): { gameId: string; value: number }[] {
  if (rows.length === 0) return [];
  const top = Math.max(...rows.map((r) => r.byCriterion[criterionId] ?? 0));
  return rows.filter((r) => (r.byCriterion[criterionId] ?? 0) === top).map((r) => ({ gameId: r.gameId, value: top }));
}

/** En çok halk oyu alan oyun(lar). Hiç oy yoksa kazanan yoktur; eşitlikte ödül paylaşılır. */
export function voteWinners(counts: { gameId: string; votes: number }[]): { gameId: string; value: number }[] {
  const top = Math.max(0, ...counts.map((c) => c.votes));
  return top === 0 ? [] : counts.filter((c) => c.votes === top).map((c) => ({ gameId: c.gameId, value: top }));
}

export type VoteWindow = { voteStartsAt: Date | null; voteEndsAt: Date | null; resultsFinalizedAt: Date | null };
export type VoteState = "unscheduled" | "before" | "open" | "closed";

/** Halk oylamasının durumu. Sonuçlar kesinleştirilince oylama kapanır. */
export function voteState(e: VoteWindow, now = new Date()): VoteState {
  if (!e.voteStartsAt || !e.voteEndsAt) return "unscheduled";
  if (e.resultsFinalizedAt) return "closed";
  if (now < e.voteStartsAt) return "before";
  return now < e.voteEndsAt ? "open" : "closed";
}

export function validateVoteWindow(start: Date | null, end: Date | null): string | null {
  if (!start && !end) return null; // oylama yok
  if (!start || !end) return "Oylama için başlangıç ve bitiş birlikte girilmeli.";
  if (end <= start) return "Oylama bitişi başlangıçtan sonra olmalı.";
  return null;
}

/** Sonuçlar yalnızca kesinleştirildikten VE planlanan açıklama zamanı geldikten sonra görünür. */
export function resultsVisible(e: { resultsFinalizedAt: Date | null; resultsAt: Date | null }, now = new Date()): boolean {
  return !!e.resultsFinalizedAt && (!e.resultsAt || now >= e.resultsAt);
}

/** Jüri üyesi kendi takımının oyununu değerlendiremez (çıkar çatışması). */
export const hasConflict = (jurorId: string, teamMemberIds: string[]) => teamMemberIds.includes(jurorId);

/** Henüz onaylanmamış (jüri, oyun) çiftleri — eksik değerlendirme takibi. Çıkar çatışması olan çiftler beklenmez. */
export function missingEvaluations(jurorIds: string[], games: { id: string; memberIds: string[] }[], submitted: Set<string>): { gameId: string; jurorId: string }[] {
  const out: { gameId: string; jurorId: string }[] = [];
  for (const g of games) for (const j of jurorIds) if (!hasConflict(j, g.memberIds) && !submitted.has(pairKey(g.id, j))) out.push({ gameId: g.id, jurorId: j });
  return out;
}
export const pairKey = (gameId: string, jurorId: string) => `${gameId}:${jurorId}`;

export type AwardKindRule = "RANKING" | "CRITERION" | "PUBLIC_VOTE" | "SPECIAL";
export type AwardCategoryRule = { name: string; kind: AwardKindRule; criterionId: string | null; places: number };

export const AWARD_KIND_LABELS: Record<AwardKindRule, string> = {
  RANKING: "Genel sıralama",
  CRITERION: "Kriter birincisi",
  PUBLIC_VOTE: "Halkın favorisi",
  SPECIAL: "Özel ödül (elle verilir)",
};

/** Ödül kategorileri: benzersiz ad; tek genel sıralama ve tek halk ödülü; kriter ödülü geçerli bir kritere bağlı. */
export function validateAwardCategories(items: AwardCategoryRule[], criterionIds: Set<string>): string | null {
  if (new Set(items.map((i) => lower(i.name))).size !== items.length) return "Ödül kategorisi adları benzersiz olmalı.";
  for (const i of items) {
    if (i.name.trim().length < 2) return "Ödül kategorisi adı en az 2 karakter olmalı.";
    if (i.kind === "CRITERION" && (!i.criterionId || !criterionIds.has(i.criterionId))) return `"${i.name}" için bu etkinliğin bir kriteri seçilmeli.`;
    if (!Number.isInteger(i.places) || i.places < 1 || i.places > 10) return `"${i.name}": derece sayısı 1 ile 10 arasında olmalı.`;
  }
  if (items.filter((i) => i.kind === "RANKING").length > 1) return "Yalnızca bir genel sıralama kategorisi olabilir.";
  if (items.filter((i) => i.kind === "PUBLIC_VOTE").length > 1) return "Yalnızca bir halkın favorisi kategorisi olabilir.";
  return null;
}

/** 1 → "1.", ödül listelerinde derece adı. */
export const placeLabel = (place: number) => (place === 1 ? "Birincilik" : place === 2 ? "İkincilik" : place === 3 ? "Üçüncülük" : `${place}. sıra`);

/** Jüri değerlendirmesi yalnızca teslim süresi dolduktan sonra ve sonuçlar kesinleşene kadar yapılabilir. */
export function evaluationBlockReason(e: { jamEnd: Date | null; resultsFinalizedAt: Date | null }, now = new Date()): string | null {
  if (e.resultsFinalizedAt) return "Sonuçlar kesinleştirildi; değerlendirme kapandı.";
  if (!e.jamEnd || now <= e.jamEnd) return "Değerlendirme, teslim süresi dolunca açılır (takımlar o ana kadar sürüm değiştirebilir).";
  return null;
}
