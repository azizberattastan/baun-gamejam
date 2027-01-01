/**
 * Bütçe, envanter, ikram ve organizasyon görevi kuralları (saf fonksiyonlar).
 * Para hesapları kuruş (tam sayı) üzerinden yapılır; kayan nokta hatası birikmez.
 */

export type BudgetKindKey = "INCOME" | "EXPENSE";
export const KIND_LABEL: Record<BudgetKindKey, string> = { INCOME: "Gelir", EXPENSE: "Gider" };

const kurus = (n: number | string | { toString(): string } | null | undefined) => Math.round(Number(n ?? 0) * 100);
const tl = (k: number) => k / 100;

/** Otomatik (başka modülden hesaplanan) bütçe satırlarının sabit anahtarları. */
export const AUTO_LINES = {
  sponsorCash: "Sponsor nakdi desteği",
  trainerFees: "Eğitmen ücretleri",
  catering: "Yemek ve ikram",
} as const;

export type BudgetInput = {
  categories: { id: string; kind: BudgetKindKey; name: string; planned: number | string }[];
  entries: { categoryId: string; amount: number | string }[];
  sponsors: { cashAmount: number | string | null; inKindValue: number | string | null }[];
  /** Hakedişler: PENDING = süre onayı bekleyen/ödeme bekleyen, APPROVED, PAID */
  earnings: { amount: number | string; status: "PENDING" | "APPROVED" | "PAID" }[];
  catering: { headcount: number; unitCost: number | string; status: "PLANNED" | "DONE" | "CANCELLED" }[];
};

export type BudgetLine = { key: string; name: string; kind: BudgetKindKey; planned: number; actual: number; auto: boolean; note?: string };

export const cateringCost = (headcount: number, unitCost: number | string) => tl(headcount * kurus(unitCost));

/**
 * Etkinlik bütçesinin özeti.
 *  - Elle girilen kategoriler: planlanan = kategori planı, gerçekleşen = o kategorideki kalemlerin toplamı.
 *  - Sponsor nakdi desteği gelir olarak, eğitmen hakedişleri ve ikram planları gider olarak OTOMATİK yansır
 *    (iki yerde ayrı ayrı tutulup birbirinden kopmasın diye tek kaynaktan hesaplanır).
 *  - Hakedişte planlanan = tüm hakedişler, gerçekleşen = onaylanmış + ödenmiş olanlar.
 *  - İkramda planlanan = iptal edilmemiş planlar, gerçekleşen = tamamlanan planlar.
 *  - Ayni destek para girişi değildir; ayrıca raporlanır, bakiyeye katılmaz.
 */
export function summarizeBudget(b: BudgetInput) {
  const byCat = new Map<string, number>();
  for (const e of b.entries) byCat.set(e.categoryId, (byCat.get(e.categoryId) ?? 0) + kurus(e.amount));
  const lines: BudgetLine[] = b.categories.map((c) => ({ key: c.id, name: c.name, kind: c.kind, planned: tl(kurus(c.planned)), actual: tl(byCat.get(c.id) ?? 0), auto: false }));

  const cash = b.sponsors.reduce((s, x) => s + kurus(x.cashAmount), 0);
  if (cash > 0) lines.push({ key: "auto:sponsor", name: AUTO_LINES.sponsorCash, kind: "INCOME", planned: tl(cash), actual: tl(cash), auto: true, note: "Sponsor kayıtlarından" });

  const feesAll = b.earnings.reduce((s, x) => s + kurus(x.amount), 0);
  const feesDue = b.earnings.filter((x) => x.status !== "PENDING").reduce((s, x) => s + kurus(x.amount), 0);
  if (feesAll > 0) lines.push({ key: "auto:fees", name: AUTO_LINES.trainerFees, kind: "EXPENSE", planned: tl(feesAll), actual: tl(feesDue), auto: true, note: "Hakediş kayıtlarından (onaylanan ve ödenen)" });

  const live = b.catering.filter((c) => c.status !== "CANCELLED");
  const catPlanned = live.reduce((s, c) => s + c.headcount * kurus(c.unitCost), 0);
  const catDone = live.filter((c) => c.status === "DONE").reduce((s, c) => s + c.headcount * kurus(c.unitCost), 0);
  if (catPlanned > 0) lines.push({ key: "auto:catering", name: AUTO_LINES.catering, kind: "EXPENSE", planned: tl(catPlanned), actual: tl(catDone), auto: true, note: "İkram planlarından (tamamlananlar)" });

  const sum = (kind: BudgetKindKey, f: "planned" | "actual") => tl(lines.filter((l) => l.kind === kind).reduce((s, l) => s + kurus(l[f]), 0));
  const income = { planned: sum("INCOME", "planned"), actual: sum("INCOME", "actual") };
  const expense = { planned: sum("EXPENSE", "planned"), actual: sum("EXPENSE", "actual") };
  return {
    lines, income, expense,
    balance: { planned: tl(kurus(income.planned) - kurus(expense.planned)), actual: tl(kurus(income.actual) - kurus(expense.actual)) },
    inKind: tl(b.sponsors.reduce((s, x) => s + kurus(x.inKindValue), 0)),
    feesPaid: tl(b.earnings.filter((x) => x.status === "PAID").reduce((s, x) => s + kurus(x.amount), 0)),
    feesPending: tl(feesAll - feesDue),
  };
}

/** Planı aşan gider kalemleri (rapor ve uyarı için). */
export const overBudget = (lines: BudgetLine[]) => lines.filter((l) => l.kind === "EXPENSE" && l.planned > 0 && l.actual > l.planned);

export function validateCategory(i: { name: string; planned: number | null }): string | null {
  if (i.name.length < 2 || i.name.length > 60) return "Kategori adı 2 ile 60 karakter arasında olmalı.";
  if (Object.values(AUTO_LINES).some((n) => n.toLocaleLowerCase("tr-TR") === i.name.toLocaleLowerCase("tr-TR"))) return "Bu ad otomatik hesaplanan bir satıra ait; başka bir ad seç.";
  if (i.planned === null) return "Planlanan tutarı 1250 ya da 1.250,50 biçiminde gir.";
  return null;
}

export function validateEntry(i: { title: string; amount: number | null; occurredAt: Date | null }, now = new Date()): string | null {
  if (i.title.length < 2 || i.title.length > 120) return "Açıklama 2 ile 120 karakter arasında olmalı.";
  if (i.amount === null || i.amount <= 0) return "Tutar sıfırdan büyük olmalı (ör. 1250 ya da 1.250,50).";
  if (!i.occurredAt || Number.isNaN(i.occurredAt.getTime())) return "Geçerli bir tarih seç.";
  if (i.occurredAt.getTime() > now.getTime() + 366 * 86_400_000) return "Tarih bir yıldan daha ileride olamaz.";
  return null;
}

export const DEFAULT_CATEGORIES: { kind: BudgetKindKey; name: string }[] = [
  { kind: "INCOME", name: "Üniversite / kulüp desteği" },
  { kind: "INCOME", name: "Diğer gelirler" },
  { kind: "EXPENSE", name: "Ödüller" },
  { kind: "EXPENSE", name: "Mekân ve teknik altyapı" },
  { kind: "EXPENSE", name: "Baskı ve tanıtım" },
  { kind: "EXPENSE", name: "Ulaşım ve konaklama" },
  { kind: "EXPENSE", name: "Diğer giderler" },
];

// ─────────────────────────── Envanter ───────────────────────────

export type InventoryKindKey = "COMPUTER" | "EQUIPMENT" | "WORKSPACE";
export const INVENTORY_LABEL: Record<InventoryKindKey, string> = { COMPUTER: "Bilgisayar", EQUIPMENT: "Ekipman", WORKSPACE: "Çalışma alanı" };

/**
 * Tahsis denetimi: bir kaynağın takımlara verilen toplam adedi stoğu aşamaz.
 * `others` = bu takım DIŞINDAKİ takımlara tahsis edilmiş toplam.
 */
export function allocationError(o: { quantity: number; others: number; requested: number }): string | null {
  if (!Number.isInteger(o.requested) || o.requested < 0 || o.requested > 999) return "Adet 0 ile 999 arasında bir tam sayı olmalı.";
  const free = o.quantity - o.others;
  if (o.requested > free) return free <= 0 ? "Bu kaynağın tamamı başka takımlara tahsis edilmiş." : `Yalnızca ${free} adet boşta; ${o.requested} adet tahsis edilemez.`;
  return null;
}

// ─────────────────────────── Organizasyon görevleri ───────────────────────────

export type OrgTaskStatusKey = "TODO" | "IN_PROGRESS" | "DONE";
export const TASK_LABEL: Record<OrgTaskStatusKey, string> = { TODO: "Yapılacak", IN_PROGRESS: "Sürüyor", DONE: "Tamamlandı" };

export function taskProgress(tasks: { status: OrgTaskStatusKey; dueAt: Date | null }[], now = new Date()) {
  const done = tasks.filter((t) => t.status === "DONE").length;
  return {
    total: tasks.length, done,
    inProgress: tasks.filter((t) => t.status === "IN_PROGRESS").length,
    overdue: tasks.filter((t) => t.status !== "DONE" && t.dueAt !== null && t.dueAt < now).length,
    percent: tasks.length ? Math.round((done / tasks.length) * 100) : 0,
  };
}
