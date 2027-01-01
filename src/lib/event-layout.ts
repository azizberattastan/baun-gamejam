/**
 * Etkinlik sayfasının (ana sayfa) düzeni: bölümlerin sırası ve görünürlüğü etkinlik temasında saklanır.
 * Kapak (başlık, geri sayım, başvuru düğmesi) her zaman en üsttedir ve gizlenemez.
 */
export const LAYOUT_SECTIONS = [
  { key: "news", label: "Duyurular" },
  { key: "timeline", label: "Etkinlik takvimi" },
  { key: "theme", label: "Jam teması ve kontenjan" },
  { key: "results", label: "Kazanan ve sonuçlar" },
  { key: "program", label: "Eğitim programı" },
  { key: "games", label: "Oyunlar" },
  { key: "teams", label: "Takımlar" },
  { key: "gallery", label: "Galeri" },
  { key: "stats", label: "İstatistikler" },
  { key: "rules", label: "Kurallar" },
  { key: "staff", label: "Ekip" },
  { key: "sponsors", label: "Sponsorlar" },
  { key: "faq", label: "Sık sorulan sorular" },
] as const;

export type SectionKey = (typeof LAYOUT_SECTIONS)[number]["key"];
export type EventLayout = { order: SectionKey[]; hidden: SectionKey[] };

const KEYS = LAYOUT_SECTIONS.map((s) => s.key) as SectionKey[];
const isKey = (v: unknown): v is SectionKey => typeof v === "string" && (KEYS as string[]).includes(v);

export const defaultLayout = (): EventLayout => ({ order: [...KEYS], hidden: [] });

/**
 * Veritabanındaki (güvenilmeyen biçimli) düzeni okur: bilinmeyen anahtarlar atılır, yinelenenler
 * tekilleştirilir, eksik bölümler varsayılan sırayla sona eklenir. Eski biçim (dizi) varsayılana döner.
 */
export function readLayout(raw: unknown): EventLayout {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return defaultLayout();
  const r = raw as { order?: unknown; hidden?: unknown };
  const order = [...new Set(Array.isArray(r.order) ? r.order.filter(isKey) : [])];
  for (const k of KEYS) if (!order.includes(k)) order.push(k);
  const hidden = [...new Set(Array.isArray(r.hidden) ? r.hidden.filter(isKey) : [])];
  return { order, hidden };
}

/** Sayfada gösterilecek bölümler, sırasıyla. */
export const visibleSections = (l: EventLayout): SectionKey[] => l.order.filter((k) => !l.hidden.includes(k));

/**
 * Yönetim formundan gelen girdiyi düzene çevirir: her bölüm için sıra numarası ve görünürlük.
 * Aynı sıra numarası verilmişse varsayılan sıra bozulmadan korunur (kararlı sıralama).
 */
export function layoutFromForm(items: { key: string; position: number; visible: boolean }[]): EventLayout {
  const known = items.filter((i) => isKey(i.key));
  const pos = new Map(known.map((i) => [i.key as SectionKey, Number.isFinite(i.position) ? i.position : 999]));
  const order = [...KEYS].sort((a, b) => (pos.get(a) ?? 999) - (pos.get(b) ?? 999) || KEYS.indexOf(a) - KEYS.indexOf(b));
  const hidden = KEYS.filter((k) => known.some((i) => i.key === k && !i.visible));
  return { order, hidden };
}

// ─────────────────────────── Sponsor ve bütçe tutarları ───────────────────────────

/** "1.250,50", "1250.5", "1 250" gibi yazımları kuruş hassasiyetinde sayıya çevirir; geçersizse null. */
export function parseMoney(raw: string): number | null {
  const s = raw.trim().replace(/\s|₺|TL/gi, "");
  if (s === "") return null;
  let norm = s;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) norm = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d+(,\d{1,2})?$/.test(s)) norm = s.replace(",", ".");
  else if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(norm);
  return Number.isFinite(n) && n >= 0 && n <= 99_999_999.99 ? Math.round(n * 100) / 100 : null;
}

/** TL tutarı: tam sayıysa kuruşsuz (₺1.250), değilse iki haneli kuruşla (₺1.250,50). */
export function fmtMoney(n: number | string | { toString(): string } | null | undefined) {
  const v = Number(n ?? 0);
  const digits = Number.isInteger(Math.round(v * 100) / 100) ? 0 : 2;
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
}

export const SPONSOR_TIERS = ["Ana Sponsor", "Altın", "Gümüş", "Bronz", "Destekçi", "Medya Sponsoru", "Kurumsal Paydaş"] as const;
