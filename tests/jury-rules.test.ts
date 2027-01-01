import { describe, expect, it } from "vitest";
import {
  aggregate, criterionWinners, evaluationBlockReason, evaluationTotal, hasConflict, missingEvaluations, pairKey, rankGames, resultsVisible,
  validateAwardCategories, validateCriteria, validateScores, validateVoteWindow, voteState, voteWinners,
  type JuryCriterionRule, type RankInput,
} from "@/lib/jury-rules";

const C: JuryCriterionRule[] = [
  { id: "oyn", name: "Oynanış", weight: 40, minScore: 0, maxScore: 10 },
  { id: "tema", name: "Temaya uyum", weight: 30, minScore: 0, maxScore: 10 },
  { id: "gor", name: "Görsellik", weight: 20, minScore: 1, maxScore: 5 },
  { id: "ses", name: "Ses", weight: 10, minScore: 0, maxScore: 10 },
];
const crit = (over: Partial<Omit<JuryCriterionRule, "id">> = {}) => ({ name: "Oynanış", weight: 100, minScore: 0, maxScore: 10, ...over });
const T = (h: number) => new Date(Date.UTC(2030, 0, 1, h));

describe("kriter doğrulama (kabul testi 15)", () => {
  it("geçerli kriterler kabul edilir", () => {
    expect(validateCriteria(C)).toBeNull();
  });
  it("ağırlık toplamı 100 değilse reddedilir", () => {
    expect(validateCriteria([crit({ weight: 60 }), crit({ name: "Ses", weight: 30 })])).toMatch(/toplamı 100/);
    expect(validateCriteria([crit({ weight: 70 }), crit({ name: "Ses", weight: 40 })])).toMatch(/toplamı 100/);
  });
  it("sıfır ya da negatif ağırlık reddedilir", () => {
    expect(validateCriteria([crit({ weight: 100 }), crit({ name: "Ses", weight: 0 })])).toMatch(/0'dan büyük/);
    expect(validateCriteria([crit({ weight: 120 }), crit({ name: "Ses", weight: -20 })])).toMatch(/0'dan büyük/);
  });
  it("hiç kriter yoksa reddedilir", () => {
    expect(validateCriteria([])).toMatch(/En az bir kriter/);
  });
  it("geçersiz puan aralığı reddedilir", () => {
    expect(validateCriteria([crit({ minScore: 5, maxScore: 5 })])).toMatch(/büyük olmalı/);
    expect(validateCriteria([crit({ minScore: 8, maxScore: 3 })])).toMatch(/büyük olmalı/);
    expect(validateCriteria([crit({ minScore: -1 })])).toMatch(/0 ile 100/);
    expect(validateCriteria([crit({ maxScore: 101 })])).toMatch(/0 ile 100/);
    expect(validateCriteria([crit({ maxScore: 7.5 })])).toMatch(/tam sayı/);
  });
  it("aynı ad (büyük/küçük harf farkıyla da) iki kez kullanılamaz", () => {
    expect(validateCriteria([crit({ weight: 50, name: "IŞIK" }), crit({ weight: 50, name: "ışık" })])).toMatch(/benzersiz/);
  });
});

describe("puan doğrulama", () => {
  it("aralık içindeki tam sayılar kabul edilir; taslakta eksik kriter olabilir", () => {
    expect(validateScores(C, { oyn: 7, gor: 1 }, false)).toBeNull();
  });
  it("aralık dışı puan reddedilir", () => {
    expect(validateScores(C, { oyn: 11 }, false)).toMatch(/0 ile 10/);
    expect(validateScores(C, { gor: 0 }, false)).toMatch(/1 ile 5/);
    expect(validateScores(C, { oyn: -1 }, false)).toMatch(/0 ile 10/);
  });
  it("tam sayı olmayan puan reddedilir", () => {
    expect(validateScores(C, { oyn: 7.5 }, false)).toMatch(/tam sayı/);
    expect(validateScores(C, { oyn: Number.NaN }, false)).toMatch(/tam sayı/);
  });
  it("başka etkinliğin kriterine puan verilemez", () => {
    expect(validateScores(C, { yabanci: 5 }, false)).toMatch(/ait olmayan/);
  });
  it("onayda tüm kriterler puanlanmış olmalı", () => {
    expect(validateScores(C, { oyn: 7, tema: 6 }, true)).toMatch(/Eksik: Görsellik, Ses/);
    expect(validateScores(C, { oyn: 7, tema: 6, gor: 3, ses: 0 }, true)).toBeNull();
  });
});

describe("puan hesaplama", () => {
  it("ağırlıklı toplam 0-100 aralığındadır", () => {
    expect(evaluationTotal(C, { oyn: 10, tema: 10, gor: 5, ses: 10 })).toBe(100);
    expect(evaluationTotal(C, { oyn: 0, tema: 0, gor: 1, ses: 0 })).toBe(0);
  });
  it("puan aralığının alt sınırı 0 sayılır (1-5 aralığında 3 → %50)", () => {
    expect(evaluationTotal(C, { gor: 3 })).toBe(10); // 20 ağırlığın yarısı
  });
  it("örnek hesap", () => {
    // 8/10×40 + 6/10×30 + (4−1)/(5−1)×20 + 5/10×10 = 32 + 18 + 15 + 5
    expect(evaluationTotal(C, { oyn: 8, tema: 6, gor: 4, ses: 5 })).toBe(70);
  });
  it("nihai puan onaylı jüri puanlarının ortalamasıdır", () => {
    const [a] = aggregate(C, [
      { gameId: "g", jurorId: "j1", scores: { oyn: 8, tema: 6, gor: 4, ses: 5 } }, // 70
      { gameId: "g", jurorId: "j2", scores: { oyn: 10, tema: 10, gor: 5, ses: 10 } }, // 100
      { gameId: "g", jurorId: "j3", scores: { oyn: 6, tema: 6, gor: 3, ses: 0 } }, // 24 + 18 + 10 + 0 = 52
    ]);
    expect(a.jurorCount).toBe(3);
    expect(a.finalScore).toBe(74);
    expect(a.byCriterion.oyn).toBe(80);
    expect(a.byCriterion.gor).toBe(75); // (75 + 100 + 50) / 3
    expect(a.byCriterion.ses).toBe(50); // (50 + 100 + 0) / 3
  });
  it("oyunlar birbirinden bağımsız toplanır", () => {
    const out = aggregate(C, [
      { gameId: "a", jurorId: "j1", scores: { oyn: 10, tema: 10, gor: 5, ses: 10 } },
      { gameId: "b", jurorId: "j1", scores: { oyn: 0, tema: 0, gor: 1, ses: 0 } },
    ]);
    expect(out.find((o) => o.gameId === "a")!.finalScore).toBe(100);
    expect(out.find((o) => o.gameId === "b")!.finalScore).toBe(0);
  });
});

describe("sıralama ve eşitlik kuralları", () => {
  const row = (gameId: string, finalScore: number, over: Partial<RankInput> = {}): RankInput => ({
    gameId, finalScore, jurorCount: 3, byCriterion: { oyn: 50, tema: 50, gor: 50, ses: 50 }, votes: 0, submittedAt: T(10), ...over,
  });
  it("yüksek puan önce gelir; eşitlik yoksa açıklama da yoktur", () => {
    const r = rankGames(C, [row("a", 60), row("b", 90), row("c", 75)]);
    expect(r.map((x) => [x.gameId, x.rank])).toEqual([["b", 1], ["c", 2], ["a", 3]]);
    expect(r.every((x) => x.tieBreak === null)).toBe(true);
  });
  it("eşit puanda önce en ağır kriterin ortalamasına bakılır", () => {
    const r = rankGames(C, [row("a", 80, { byCriterion: { oyn: 70, tema: 99, gor: 99, ses: 99 } }), row("b", 80, { byCriterion: { oyn: 90, tema: 10, gor: 10, ses: 10 } })]);
    expect(r.map((x) => x.gameId)).toEqual(["b", "a"]);
    expect(r.map((x) => x.rank)).toEqual([1, 2]);
    expect(r[0].tieBreak).toContain("Oynanış");
    expect(r[1].tieBreak).toContain("Oynanış");
  });
  it("en ağır kriter de eşitse sıradaki kritere geçilir", () => {
    const r = rankGames(C, [row("a", 80, { byCriterion: { oyn: 80, tema: 60, gor: 0, ses: 0 } }), row("b", 80, { byCriterion: { oyn: 80, tema: 70, gor: 0, ses: 0 } })]);
    expect(r[0].gameId).toBe("b");
    expect(r[0].tieBreak).toContain("Temaya uyum");
  });
  it("kriterler eşitse halk oyu, o da eşitse erken teslim belirler", () => {
    const votes = rankGames(C, [row("a", 80, { votes: 3 }), row("b", 80, { votes: 9 })]);
    expect(votes[0].gameId).toBe("b");
    expect(votes[0].tieBreak).toBe("halk oyu sayısı");
    const early = rankGames(C, [row("a", 80, { submittedAt: T(15) }), row("b", 80, { submittedAt: T(9) })]);
    expect(early[0].gameId).toBe("b");
    expect(early[0].tieBreak).toBe("daha erken teslim");
  });
  it("hiçbir kural ayıramazsa sıra paylaşılır ve sonraki sıra atlanır (1, 1, 3)", () => {
    const r = rankGames(C, [row("a", 80), row("b", 80), row("c", 70)]);
    expect(r.map((x) => x.rank)).toEqual([1, 1, 3]);
    expect(r[0].tieBreak).toMatch(/paylaşıldı/);
    expect(r[2].tieBreak).toBeNull();
  });
  it("üçlü eşitlikte her komşu çift kendi kuralıyla ayrılır", () => {
    const r = rankGames(C, [
      row("a", 80, { votes: 1 }),
      row("b", 80, { byCriterion: { oyn: 90, tema: 50, gor: 50, ses: 50 } }),
      row("c", 80, { votes: 5 }),
    ]);
    expect(r.map((x) => x.gameId)).toEqual(["b", "c", "a"]);
    expect(r.map((x) => x.rank)).toEqual([1, 2, 3]);
    expect(r[2].tieBreak).toBe("halk oyu sayısı");
  });
  it("girdi sırası sonucu değiştirmez (deterministik)", () => {
    const rows = [row("a", 80), row("b", 80, { votes: 2 }), row("c", 91), row("d", 80, { votes: 2, submittedAt: T(8) })];
    const one = rankGames(C, rows).map((x) => x.gameId);
    const two = rankGames(C, [...rows].reverse()).map((x) => x.gameId);
    expect(one).toEqual(["c", "d", "b", "a"]);
    expect(two).toEqual(one);
  });
});

describe("ödüller", () => {
  const agg = (gameId: string, gor: number) => ({ gameId, jurorCount: 2, finalScore: 50, byCriterion: { gor } });
  it("kriter ödülü o kriterde en yüksek ortalamaya gider; eşitlikte paylaşılır", () => {
    expect(criterionWinners([agg("a", 70), agg("b", 90), agg("c", 40)], "gor")).toEqual([{ gameId: "b", value: 90 }]);
    expect(criterionWinners([agg("a", 90), agg("b", 90)], "gor").map((w) => w.gameId)).toEqual(["a", "b"]);
    expect(criterionWinners([], "gor")).toEqual([]);
  });
  it("halkın favorisi en çok oyu alandır; hiç oy yoksa kazanan olmaz", () => {
    expect(voteWinners([{ gameId: "a", votes: 3 }, { gameId: "b", votes: 8 }])).toEqual([{ gameId: "b", value: 8 }]);
    expect(voteWinners([{ gameId: "a", votes: 0 }, { gameId: "b", votes: 0 }])).toEqual([]);
    expect(voteWinners([])).toEqual([]);
    expect(voteWinners([{ gameId: "a", votes: 4 }, { gameId: "b", votes: 4 }])).toHaveLength(2);
  });
  it("kategori doğrulaması", () => {
    const ids = new Set(["gor"]);
    const cat = (name: string, kind: "RANKING" | "CRITERION" | "PUBLIC_VOTE" | "SPECIAL", over = {}) => ({ name, kind, criterionId: null, places: 1, ...over });
    expect(validateAwardCategories([cat("Genel", "RANKING", { places: 3 }), cat("En iyi görsel", "CRITERION", { criterionId: "gor" }), cat("Halk", "PUBLIC_VOTE"), cat("Özel", "SPECIAL")], ids)).toBeNull();
    expect(validateAwardCategories([cat("En iyi ses", "CRITERION", { criterionId: "baska-etkinlik" })], ids)).toMatch(/kriteri seçilmeli/);
    expect(validateAwardCategories([cat("En iyi ses", "CRITERION")], ids)).toMatch(/kriteri seçilmeli/);
    expect(validateAwardCategories([cat("Genel", "RANKING"), cat("Genel 2", "RANKING")], ids)).toMatch(/bir genel sıralama/);
    expect(validateAwardCategories([cat("Halk 1", "PUBLIC_VOTE"), cat("Halk 2", "PUBLIC_VOTE")], ids)).toMatch(/halkın favorisi/);
    expect(validateAwardCategories([cat("Genel", "RANKING"), cat("genel", "SPECIAL")], ids)).toMatch(/benzersiz/);
    expect(validateAwardCategories([cat("Genel", "RANKING", { places: 0 })], ids)).toMatch(/1 ile 10/);
  });
});

describe("halk oylaması penceresi", () => {
  const w = { voteStartsAt: T(10), voteEndsAt: T(20), resultsFinalizedAt: null };
  it("pencere dışında oy kullanılamaz", () => {
    expect(voteState(w, T(9))).toBe("before");
    expect(voteState(w, T(10))).toBe("open");
    expect(voteState(w, T(19))).toBe("open");
    expect(voteState(w, T(20))).toBe("closed");
  });
  it("tarih belirlenmemişse oylama yoktur", () => {
    expect(voteState({ voteStartsAt: null, voteEndsAt: null, resultsFinalizedAt: null }, T(12))).toBe("unscheduled");
  });
  it("sonuçlar kesinleşince oylama kapanır", () => {
    expect(voteState({ ...w, resultsFinalizedAt: T(12) }, T(13))).toBe("closed");
  });
  it("pencere doğrulaması", () => {
    expect(validateVoteWindow(null, null)).toBeNull();
    expect(validateVoteWindow(T(10), T(20))).toBeNull();
    expect(validateVoteWindow(T(10), null)).toMatch(/birlikte/);
    expect(validateVoteWindow(T(20), T(10))).toMatch(/sonra olmalı/);
    expect(validateVoteWindow(T(10), T(10))).toMatch(/sonra olmalı/);
  });
});

describe("sonuçların açıklanması", () => {
  it("kesinleşmemiş sonuç hiçbir zaman görünmez", () => {
    expect(resultsVisible({ resultsFinalizedAt: null, resultsAt: T(10) }, T(23))).toBe(false);
  });
  it("kesinleşmiş sonuç planlanan zamandan önce görünmez", () => {
    expect(resultsVisible({ resultsFinalizedAt: T(8), resultsAt: T(10) }, T(9))).toBe(false);
    expect(resultsVisible({ resultsFinalizedAt: T(8), resultsAt: T(10) }, T(10))).toBe(true);
  });
  it("açıklama zamanı belirlenmemişse kesinleşince görünür", () => {
    expect(resultsVisible({ resultsFinalizedAt: T(8), resultsAt: null }, T(8))).toBe(true);
  });
});

describe("eksik değerlendirme takibi", () => {
  const games = [{ id: "g1", memberIds: ["u1", "u2"] }, { id: "g2", memberIds: ["u3", "j2"] }];
  it("onaylanmamış her (jüri, oyun) çifti eksik sayılır", () => {
    const missing = missingEvaluations(["j1", "j2"], games, new Set([pairKey("g1", "j1")]));
    expect(missing).toEqual([{ gameId: "g1", jurorId: "j2" }, { gameId: "g2", jurorId: "j1" }]);
  });
  it("jüri üyesi kendi takımının oyununu değerlendirmez (beklenmez)", () => {
    expect(hasConflict("j2", games[1].memberIds)).toBe(true);
    expect(missingEvaluations(["j2"], games, new Set())).toEqual([{ gameId: "g1", jurorId: "j2" }]);
  });
  it("hepsi onaylıysa eksik yoktur", () => {
    expect(missingEvaluations(["j1"], games, new Set([pairKey("g1", "j1"), pairKey("g2", "j1")]))).toEqual([]);
  });
});

describe("değerlendirme penceresi", () => {
  it("teslim süresi dolmadan değerlendirme yapılamaz", () => {
    expect(evaluationBlockReason({ jamEnd: T(10), resultsFinalizedAt: null }, T(9))).toMatch(/teslim süresi dolunca/);
    expect(evaluationBlockReason({ jamEnd: null, resultsFinalizedAt: null }, T(9))).toMatch(/teslim süresi dolunca/);
  });
  it("süre dolunca açılır, sonuçlar kesinleşince kapanır", () => {
    expect(evaluationBlockReason({ jamEnd: T(10), resultsFinalizedAt: null }, T(11))).toBeNull();
    expect(evaluationBlockReason({ jamEnd: T(10), resultsFinalizedAt: T(12) }, T(13))).toMatch(/kesinleştirildi/);
  });
});
