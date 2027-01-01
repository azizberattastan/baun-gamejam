import { describe, expect, it } from "vitest";
import {
  TeamRuleError, checkGeneration, generateTeams, seededShuffle, validateConfig, validateCreativeValue, type Candidate,
} from "@/lib/team-rules";

const people = (programmers: number, designers: number): Candidate[] => [
  ...Array.from({ length: programmers }, (_, i) => ({ id: `p${String(i).padStart(2, "0")}`, category: "PROGRAMMER" as const })),
  ...Array.from({ length: designers }, (_, i) => ({ id: `d${String(i).padStart(2, "0")}`, category: "DESIGNER" as const })),
];
const config = { teamCount: 8, programmers: 2, designers: 1 };

describe("seededShuffle", () => {
  const items = Array.from({ length: 20 }, (_, i) => i);
  it("aynı tohumla aynı sonucu verir", () => {
    expect(seededShuffle(items, "abc")).toEqual(seededShuffle(items, "abc"));
  });
  it("farklı tohumla farklı sıra üretir", () => {
    expect(seededShuffle(items, "abc")).not.toEqual(seededShuffle(items, "abd"));
  });
  it("eleman kaybetmez, çoğaltmaz ve girdiyi değiştirmez", () => {
    const out = seededShuffle(items, "x");
    expect([...out].sort((a, b) => a - b)).toEqual(items);
    expect(items[0]).toBe(0);
  });
});

describe("generateTeams — PDF'teki örnek: 16 programcı + 8 tasarımcı, 8 takım (2+1)", () => {
  const gen = generateTeams(people(16, 8), config, "tohum-1");
  it("8 takım üretir, her takımda 2 programcı ve 1 tasarımcı olur", () => {
    expect(gen.teams).toHaveLength(8);
    for (const t of gen.teams) {
      expect(t.memberIds.filter((id) => id.startsWith("p"))).toHaveLength(2);
      expect(t.memberIds.filter((id) => id.startsWith("d"))).toHaveLength(1);
    }
  });
  it("herkes tam bir takımdadır; açıkta kimse kalmaz", () => {
    const all = gen.teams.flatMap((t) => t.memberIds);
    expect(new Set(all).size).toBe(24);
    expect(gen.unassigned).toEqual([]);
  });
  it("kendi denetiminden geçer", () => {
    expect(checkGeneration(gen, people(16, 8), config)).toBeNull();
  });
});

describe("generateTeams — kurallar", () => {
  it("10 — yetersiz tasarımcıda hata verir, tutarsız takım üretmez", () => {
    expect(() => generateTeams(people(16, 6), config, "s")).toThrow(TeamRuleError);
    expect(() => generateTeams(people(16, 6), config, "s")).toThrow(/Yetersiz tasarımcı: 8 takım için 8 gerekli, 6 mevcut/);
  });
  it("yetersiz programcıda hata verir", () => {
    expect(() => generateTeams(people(15, 8), config, "s")).toThrow(/Yetersiz programcı/);
  });
  it("hiç katılımcı yoksa hata verir", () => {
    expect(() => generateTeams([], config, "s")).toThrow(TeamRuleError);
  });
  it("fazla katılımcıyı kural dışı takıma koymaz, açıkta bırakır", () => {
    const gen = generateTeams(people(18, 9), config, "s");
    expect(gen.unassigned).toHaveLength(3);
    expect(gen.teams.every((t) => t.memberIds.length === 3)).toBe(true);
  });
  it("aynı tohum aynı dağılımı verir (ön izleme = uygulama), girdi sırasından bağımsızdır", () => {
    const a = generateTeams(people(16, 8), config, "sabit");
    const b = generateTeams([...people(16, 8)].reverse(), config, "sabit");
    expect(a).toEqual(b);
  });
  it("yeniden oluşturma (farklı tohum) farklı dağılım verir", () => {
    const a = generateTeams(people(16, 8), config, "bir");
    const b = generateTeams(people(16, 8), config, "iki");
    expect(a).not.toEqual(b);
  });
  it("dağılım yanlı değildir: bir programcı farklı tohumlarda farklı takımlara düşer", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 60; i++) {
      const gen = generateTeams(people(16, 8), config, `t${i}`);
      seen.add(gen.teams.find((t) => t.memberIds.includes("p00"))!.index);
    }
    expect(seen.size).toBe(8);
  });
  it("yalnızca programcılardan oluşan takım kuralını destekler", () => {
    const gen = generateTeams(people(6, 0), { teamCount: 3, programmers: 2, designers: 0 }, "s");
    expect(gen.teams.map((t) => t.memberIds.length)).toEqual([2, 2, 2]);
  });
  it("geçersiz ayarları reddeder", () => {
    expect(validateConfig({ teamCount: 0, programmers: 2, designers: 1 })).not.toBeNull();
    expect(validateConfig({ teamCount: 2, programmers: 0, designers: 0 })).not.toBeNull();
    expect(validateConfig({ teamCount: 2, programmers: -1, designers: 2 })).not.toBeNull();
    expect(validateConfig({ teamCount: 2.5, programmers: 1, designers: 1 })).not.toBeNull();
    expect(validateConfig(config)).toBeNull();
  });
  it("aynı kişi iki kez verilirse reddeder", () => {
    expect(() => generateTeams([...people(2, 1), { id: "p00", category: "PROGRAMMER" }], { teamCount: 1, programmers: 2, designers: 1 }, "s")).toThrow(/birden fazla/);
  });
});

describe("checkGeneration — uygulamadan önce yeniden denetim", () => {
  const gen = generateTeams(people(16, 8), config, "s");
  it("ön izlemeden sonra katılımcı ayrıldıysa uygulamayı engeller", () => {
    const left = gen.teams[0].memberIds[0];
    expect(checkGeneration(gen, people(16, 8).filter((c) => c.id !== left), config)).toMatch(/yeniden oluşturun/);
  });
  it("ayar değiştiyse engeller", () => {
    expect(checkGeneration(gen, people(16, 8), { ...config, teamCount: 4 })).toMatch(/Takım sayısı/);
    expect(checkGeneration(gen, people(16, 8), { ...config, programmers: 3 })).toMatch(/kurala uymuyor/);
  });
  it("bir kişinin iki takımda olmasını yakalar", () => {
    const broken = { ...gen, teams: gen.teams.map((t, i) => (i === 1 ? { ...t, memberIds: [gen.teams[0].memberIds[0], ...t.memberIds.slice(1)] } : t)) };
    expect(checkGeneration(broken, people(16, 8), config)).toMatch(/birden fazla takımda/);
  });
});

describe("yaratıcı girdi doğrulama", () => {
  it("kavram: 2-40 karakter, en fazla 3 kelime", () => {
    expect(validateCreativeValue("CONCEPT", "Zaman")).toBeNull();
    expect(validateCreativeValue("CONCEPT", "  kayıp şehir  ")).toBeNull();
    expect(validateCreativeValue("CONCEPT", "a")).not.toBeNull();
    expect(validateCreativeValue("CONCEPT", "bu bir kavram değil cümle")).toMatch(/3 kelime/);
    expect(validateCreativeValue("CONCEPT", "x".repeat(41))).not.toBeNull();
  });
  it("renk: yalnızca #RRGGBB", () => {
    expect(validateCreativeValue("COLOR", "#a1B2c3")).toBeNull();
    expect(validateCreativeValue("COLOR", "red")).not.toBeNull();
    expect(validateCreativeValue("COLOR", "#fff")).not.toBeNull();
    expect(validateCreativeValue("COLOR", "#12345g")).not.toBeNull();
    expect(validateCreativeValue("COLOR", "#123456;background:url(x)")).not.toBeNull();
  });
  it("cümle: 10-200 karakter", () => {
    expect(validateCreativeValue("SENTENCE", "Her şey bir tuşla başladı.")).toBeNull();
    expect(validateCreativeValue("SENTENCE", "kısa")).not.toBeNull();
    expect(validateCreativeValue("SENTENCE", "x".repeat(201))).not.toBeNull();
  });
});
