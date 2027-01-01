import { describe, expect, it } from "vitest";
import { activeTodos, levelOf, questSummary, type Quest } from "@/lib/quest-rules";

const q = (key: string, xp: number, done: boolean, urgent = false): Quest => ({ key, title: key, xp, done, urgent });

describe("seviye", () => {
  it("her 100 XP bir seviye; unvan seviyeyle değişir", () => {
    expect(levelOf(0)).toMatchObject({ level: 1, title: "Çaylak", into: 0 });
    expect(levelOf(99)).toMatchObject({ level: 1, into: 99 });
    expect(levelOf(100)).toMatchObject({ level: 2, title: "Acemi Geliştirici", into: 0 });
    expect(levelOf(345)).toMatchObject({ level: 4, into: 45 });
  });
  it("negatif ve kesirli değerde bozulmaz; en üst unvanda kalır", () => {
    expect(levelOf(-50)).toMatchObject({ level: 1, xp: 0 });
    expect(levelOf(150.9).xp).toBe(150);
    expect(levelOf(5000).title).toBe("Efsane");
  });
});

describe("görev özeti", () => {
  it("XP yalnızca tamamlanan görevlerden gelir", () => {
    const s = questSummary([q("a", 40, true), q("b", 80, true), q("c", 60, false)]);
    expect(s).toMatchObject({ earned: 120, total: 180, done: 2, count: 3, level: 2, into: 20 });
    expect(s.next?.key).toBe("c");
  });
  it("sıradaki görev: acil olan öne geçer", () => {
    expect(questSummary([q("a", 10, false), q("b", 10, false, true)]).next?.key).toBe("b");
  });
  it("hepsi bittiyse sıradaki görev yoktur", () => {
    expect(questSummary([q("a", 10, true)]).next).toBeNull();
    expect(questSummary([])).toMatchObject({ earned: 0, level: 1, next: null });
  });
});

describe("bekleyen işler", () => {
  it("sıfır olanlar gizlenir; önce önem, sonra sayı", () => {
    const t = activeTodos([
      { key: "a", label: "a", count: 0, href: "/", tone: "danger" }, { key: "b", label: "b", count: 2, href: "/", tone: "primary" },
      { key: "c", label: "c", count: 1, href: "/", tone: "danger" }, { key: "d", label: "d", count: 9, href: "/", tone: "warning" }, { key: "e", label: "e", count: 5, href: "/", tone: "primary" },
    ]);
    expect(t.map((x) => x.key)).toEqual(["c", "d", "e", "b"]);
  });
});
