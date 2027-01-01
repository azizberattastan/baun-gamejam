import { describe, expect, it } from "vitest";
import { finalScore, priorityBonus, rank, suggest, validateWeights, weightedScore } from "@/lib/scoring";

const criteria = [
  { id: "gpa", weight: 20, maxScore: 10 },
  { id: "tech", weight: 50, maxScore: 10 },
  { id: "mot", weight: 30, maxScore: 5 },
];

describe("validateWeights (kabul testi 15: hatalı ağırlıklar reddedilir)", () => {
  it("toplamı 100 olan ağırlıkları kabul eder", () => {
    expect(validateWeights([20, 50, 30])).toBeNull();
    expect(validateWeights([33.5, 33.5, 33])).toBeNull();
  });
  it("toplam 100 değilse reddeder", () => {
    expect(validateWeights([20, 50, 20])).toMatch(/100/);
    expect(validateWeights([60, 60])).toMatch(/100/);
  });
  it("sıfır, negatif veya sayı olmayan ağırlığı reddeder", () => {
    expect(validateWeights([100, 0])).not.toBeNull();
    expect(validateWeights([120, -20])).not.toBeNull();
    expect(validateWeights([Number.NaN, 100])).not.toBeNull();
  });
  it("kriter yoksa reddeder", () => {
    expect(validateWeights([])).not.toBeNull();
  });
});

describe("weightedScore", () => {
  it("hiç puan yoksa null döner", () => {
    expect(weightedScore(criteria, [])).toBeNull();
  });
  it("tam puan 100 eder", () => {
    const scores = [
      { criterionId: "gpa", organizerId: "o1", score: 10 },
      { criterionId: "tech", organizerId: "o1", score: 10 },
      { criterionId: "mot", organizerId: "o1", score: 5 },
    ];
    expect(weightedScore(criteria, scores)).toBe(100);
  });
  it("organizatörlerin bağımsız puanlarının ortalamasını alır", () => {
    const scores = [
      { criterionId: "tech", organizerId: "o1", score: 10 },
      { criterionId: "tech", organizerId: "o2", score: 6 },
    ];
    // ortalama 8/10 × 50 = 40; diğer kriterler puanlanmadığı için 0
    expect(weightedScore(criteria, scores)).toBe(40);
  });
  it("farklı en yüksek puanları 0-1 aralığına indirger", () => {
    expect(weightedScore(criteria, [{ criterionId: "mot", organizerId: "o1", score: 2.5 }])).toBe(15);
  });
  it("aralık dışı puanı sınırlar", () => {
    expect(weightedScore(criteria, [{ criterionId: "gpa", organizerId: "o1", score: 99 }])).toBe(20);
  });
});

describe("öncelik kuralları", () => {
  const rules = { classYears: [2, 3], classBonus: 5, rejectedBonus: 4 };
  it("2. ve 3. sınıflara öncelik puanı verir", () => {
    expect(priorityBonus(rules, { classYear: 2, previousRejections: 0 })).toBe(5);
    expect(priorityBonus(rules, { classYear: 4, previousRejections: 0 })).toBe(0);
  });
  it("önceki yıllarda reddedilene öncelik puanı verir (kabul testi 03)", () => {
    expect(priorityBonus(rules, { classYear: 4, previousRejections: 1 })).toBe(4);
    expect(priorityBonus(rules, { classYear: 3, previousRejections: 2 })).toBe(9);
  });
  it("puanlanmamış başvuruya bonus eklemez", () => {
    expect(finalScore(null, 9)).toBeNull();
    expect(finalScore(70.5, 9)).toBe(79.5);
  });
});

describe("rank ve suggest", () => {
  const d = (n: number) => new Date(2026, 0, n);
  const apps = [
    { id: "a", total: 80, gpa: 3.0, createdAt: d(3) },
    { id: "b", total: 90, gpa: 2.5, createdAt: d(2) },
    { id: "c", total: 80, gpa: 3.5, createdAt: d(4) },
    { id: "d", total: null, gpa: 4.0, createdAt: d(1) },
    { id: "e", total: 80, gpa: 3.5, createdAt: d(1) },
  ];
  it("puana, eşitlikte not ortalamasına, sonra erken başvuruya göre sıralar", () => {
    expect(rank(apps).map((a) => a.id)).toEqual(["b", "e", "c", "a", "d"]);
  });
  it("girdiyi değiştirmez", () => {
    const copy = [...apps];
    rank(apps);
    expect(apps).toEqual(copy);
  });
  it("kontenjan kadar asil, kalanı yedek önerir; puanı olmayana öneri yapmaz", () => {
    const s = suggest(rank(apps), 2);
    expect(s.get("b")).toBe("PRIMARY");
    expect(s.get("e")).toBe("PRIMARY");
    expect(s.get("c")).toBe("RESERVE");
    expect(s.get("a")).toBe("RESERVE");
    expect(s.get("d")).toBeNull();
  });
  it("kontenjan doluysa herkesi yedek önerir", () => {
    const s = suggest(rank(apps), 0);
    expect([...s.values()].filter((v) => v === "PRIMARY")).toHaveLength(0);
  });
});
