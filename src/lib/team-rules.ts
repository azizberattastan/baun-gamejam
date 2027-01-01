/**
 * Takım oluşturma ve yaratıcı girdi kuralları — saf fonksiyonlar (veritabanı yok).
 *
 * Takım oluşturma: her takımda tam olarak `programmers` programcı ve `designers` tasarımcı
 * bulunur. Yeterli katılımcı yoksa HİÇ takım üretilmez (kural dışı, eksik takım oluşmaz —
 * kabul testi 10). Atama rastgeledir ama tohum (seed) ile tekrarlanabilir: aynı tohum aynı
 * sonucu verir, böylece ön izlemede görülen dağılım ile uygulanan dağılım birebir aynıdır.
 */

export type Category = "PROGRAMMER" | "DESIGNER";
export type TeamConfig = { teamCount: number; programmers: number; designers: number };
export type Candidate = { id: string; category: Category };
export type GeneratedTeam = { index: number; memberIds: string[] };
export type Generation = { teams: GeneratedTeam[]; unassigned: string[] };

export class TeamRuleError extends Error {}

/** Metinden 32 bit tohum (FNV-1a). */
function hashSeed(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Tohumlu sözde rastgele sayı üreteci (mulberry32): 0 ≤ x < 1. */
function rng(seed: string) {
  let a = hashSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates karıştırma; girdiyi değiştirmez. */
export function seededShuffle<T>(items: T[], seed: string): T[] {
  const out = [...items];
  const next = rng(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function validateConfig(c: TeamConfig): string | null {
  if (![c.teamCount, c.programmers, c.designers].every(Number.isInteger)) return "Takım ayarları tam sayı olmalı.";
  if (c.teamCount < 1) return "En az bir takım olmalı.";
  if (c.programmers < 0 || c.designers < 0) return "Takımdaki kişi sayısı negatif olamaz.";
  if (c.programmers + c.designers < 1) return "Her takımda en az bir kişi olmalı.";
  return null;
}

/**
 * Dengeli ve rastgele takım oluşturma. Kurala uyulamıyorsa TeamRuleError fırlatır.
 * Kontenjandan fazla katılımcı varsa fazlalar `unassigned` listesinde döner (organizatör
 * gerekçeyle elle yerleştirir); kural dışı kalabalık takım kendiliğinden oluşmaz.
 */
export function generateTeams(candidates: Candidate[], config: TeamConfig, seed: string): Generation {
  const err = validateConfig(config);
  if (err) throw new TeamRuleError(err);
  if (new Set(candidates.map((c) => c.id)).size !== candidates.length) throw new TeamRuleError("Aynı katılımcı listede birden fazla kez var.");

  // Kimliğe göre sıralayıp karıştırmak, sonucun yalnızca tohuma bağlı olmasını sağlar (girdi sırasından bağımsız).
  const byId = (a: Candidate, b: Candidate) => a.id.localeCompare(b.id);
  const programmers = seededShuffle(candidates.filter((c) => c.category === "PROGRAMMER").sort(byId), `${seed}:p`);
  const designers = seededShuffle(candidates.filter((c) => c.category === "DESIGNER").sort(byId), `${seed}:d`);

  const needP = config.teamCount * config.programmers;
  const needD = config.teamCount * config.designers;
  if (programmers.length < needP) throw new TeamRuleError(`Yetersiz programcı: ${config.teamCount} takım için ${needP} gerekli, ${programmers.length} mevcut.`);
  if (designers.length < needD) throw new TeamRuleError(`Yetersiz tasarımcı: ${config.teamCount} takım için ${needD} gerekli, ${designers.length} mevcut.`);

  const teams: GeneratedTeam[] = [];
  for (let i = 0; i < config.teamCount; i++) {
    teams.push({
      index: i + 1,
      memberIds: [
        ...programmers.slice(i * config.programmers, (i + 1) * config.programmers).map((c) => c.id),
        ...designers.slice(i * config.designers, (i + 1) * config.designers).map((c) => c.id),
      ],
    });
  }
  return { teams, unassigned: [...programmers.slice(needP), ...designers.slice(needD)].map((c) => c.id) };
}

/**
 * Bir dağılımın kurala uyup uymadığını denetler (uygulamadan hemen önce yeniden çalışır:
 * ön izleme ile uygulama arasında katılımcı ayrılmış olabilir).
 */
export function checkGeneration(gen: Generation, candidates: Candidate[], config: TeamConfig): string | null {
  const cat = new Map(candidates.map((c) => [c.id, c.category]));
  const seen = new Set<string>();
  if (gen.teams.length !== config.teamCount) return "Takım sayısı ayarla uyuşmuyor.";
  for (const t of gen.teams) {
    let p = 0, d = 0;
    for (const id of t.memberIds) {
      const c = cat.get(id);
      if (!c) return "Ön izlemedeki bir katılımcı artık etkinlikte değil. Takımları yeniden oluşturun.";
      if (seen.has(id)) return "Bir katılımcı birden fazla takımda.";
      seen.add(id);
      if (c === "PROGRAMMER") p++;
      else d++;
    }
    if (p !== config.programmers || d !== config.designers) return `Takım ${t.index} kurala uymuyor (${p} programcı, ${d} tasarımcı).`;
  }
  return null;
}

// ───────── Yaratıcı girdiler ─────────

export type CreativeKind = "CONCEPT" | "COLOR" | "SENTENCE";

export const CREATIVE_LIMITS = { CONCEPT: { min: 2, max: 40 }, SENTENCE: { min: 10, max: 200 } } as const;

/** Girdi doğrulama; geçerliyse null. Renk yalnızca #RRGGBB biçiminde kabul edilir (CSS'e güvenle yazılabilsin). */
export function validateCreativeValue(kind: CreativeKind, raw: string): string | null {
  const v = raw.trim();
  if (kind === "COLOR") return /^#[0-9a-fA-F]{6}$/.test(v) ? null : "Geçerli bir renk seçin.";
  const { min, max } = CREATIVE_LIMITS[kind];
  if (v.length < min) return kind === "CONCEPT" ? `Kavram en az ${min} karakter olmalı.` : `Cümle en az ${min} karakter olmalı.`;
  if (v.length > max) return `En fazla ${max} karakter olabilir.`;
  if (kind === "CONCEPT" && v.split(/\s+/).length > 3) return "Kavram en fazla 3 kelime olmalı.";
  return null;
}
