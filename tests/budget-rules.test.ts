import { describe, expect, it } from "vitest";
import { allocationError, cateringCost, overBudget, summarizeBudget, taskProgress, validateCategory, validateEntry, type BudgetInput } from "@/lib/budget-rules";

const empty: BudgetInput = { categories: [], entries: [], sponsors: [], earnings: [], catering: [] };

describe("bütçe özeti", () => {
  it("boş bütçede her şey sıfırdır", () => {
    const s = summarizeBudget(empty);
    expect(s.lines).toEqual([]);
    expect(s.balance).toEqual({ planned: 0, actual: 0 });
  });

  it("kategorilerin gerçekleşeni kalemlerin toplamıdır", () => {
    const s = summarizeBudget({
      ...empty,
      categories: [{ id: "g", kind: "INCOME", name: "Kulüp", planned: 5000 }, { id: "o", kind: "EXPENSE", name: "Ödüller", planned: "3000.00" }],
      entries: [{ categoryId: "g", amount: 5000 }, { categoryId: "o", amount: "1250.50" }, { categoryId: "o", amount: 999.5 }],
    });
    expect(s.lines.find((l) => l.key === "o")).toMatchObject({ planned: 3000, actual: 2250 });
    expect(s.income).toEqual({ planned: 5000, actual: 5000 });
    expect(s.balance).toEqual({ planned: 2000, actual: 2750 });
  });

  it("sponsor nakdi gelir, ayni destek bakiye dışı ayrı toplam olur", () => {
    const s = summarizeBudget({ ...empty, sponsors: [{ cashAmount: 15000, inKindValue: null }, { cashAmount: null, inKindValue: 4000 }, { cashAmount: "2500.25", inKindValue: "500" }] });
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]).toMatchObject({ kind: "INCOME", auto: true, actual: 17500.25 });
    expect(s.inKind).toBe(4500);
    expect(s.balance.actual).toBe(17500.25);
  });

  it("eğitmen hakedişi gidere yansır: bekleyen yalnızca plana, onaylı ve ödenen gerçekleşene", () => {
    const s = summarizeBudget({ ...empty, earnings: [{ amount: 900, status: "PENDING" }, { amount: 1200, status: "APPROVED" }, { amount: "600.00", status: "PAID" }] });
    const fees = s.lines.find((l) => l.key === "auto:fees")!;
    expect(fees).toMatchObject({ kind: "EXPENSE", planned: 2700, actual: 1800 });
    expect(s.feesPaid).toBe(600);
    expect(s.feesPending).toBe(900);
    expect(s.balance.actual).toBe(-1800);
  });

  it("ikram: iptal edilen sayılmaz, tamamlanan gerçekleşene geçer", () => {
    const s = summarizeBudget({ ...empty, catering: [
      { headcount: 30, unitCost: "85.50", status: "DONE" }, { headcount: 30, unitCost: 40, status: "PLANNED" }, { headcount: 100, unitCost: 500, status: "CANCELLED" },
    ] });
    expect(s.lines.find((l) => l.key === "auto:catering")).toMatchObject({ planned: 3765, actual: 2565 });
  });

  it("kuruş hesabı kayan nokta hatası biriktirmez", () => {
    const s = summarizeBudget({ ...empty, categories: [{ id: "x", kind: "EXPENSE", name: "Kırtasiye", planned: 1 }], entries: Array.from({ length: 10 }, () => ({ categoryId: "x", amount: 0.1 })) });
    expect(s.lines[0].actual).toBe(1);
    expect(cateringCost(3, "0.1")).toBe(0.3);
    expect(overBudget(s.lines)).toEqual([]);
  });

  it("planı aşan gider kalemlerini bulur", () => {
    const s = summarizeBudget({ ...empty, categories: [{ id: "a", kind: "EXPENSE", name: "Ödüller", planned: 1000 }, { id: "b", kind: "INCOME", name: "Gelir", planned: 10 }], entries: [{ categoryId: "a", amount: 1000.01 }, { categoryId: "b", amount: 500 }] });
    expect(overBudget(s.lines).map((l) => l.name)).toEqual(["Ödüller"]);
  });
});

describe("doğrulama", () => {
  it("kategori adı ve planı", () => {
    expect(validateCategory({ name: "Ödüller", planned: 0 })).toBeNull();
    expect(validateCategory({ name: "Ö", planned: 0 })).toMatch(/2 ile 60/);
    expect(validateCategory({ name: "Ödüller", planned: null })).toMatch(/biçiminde/);
    expect(validateCategory({ name: "eğitmen ücretleri", planned: 0 })).toMatch(/otomatik/);
  });
  it("kalem: tutar pozitif, tarih geçerli", () => {
    const now = new Date("2027-02-01T00:00:00Z");
    expect(validateEntry({ title: "Kupa", amount: 750, occurredAt: now }, now)).toBeNull();
    expect(validateEntry({ title: "Kupa", amount: 0, occurredAt: now }, now)).toMatch(/sıfırdan büyük/);
    expect(validateEntry({ title: "Kupa", amount: null, occurredAt: now }, now)).toMatch(/sıfırdan büyük/);
    expect(validateEntry({ title: "Kupa", amount: 5, occurredAt: new Date("x") }, now)).toMatch(/tarih/);
    expect(validateEntry({ title: "Kupa", amount: 5, occurredAt: new Date("2029-01-01") }, now)).toMatch(/ileride/);
  });
});

describe("kaynak tahsisi", () => {
  it("stoğu aşan tahsis reddedilir", () => {
    expect(allocationError({ quantity: 10, others: 6, requested: 4 })).toBeNull();
    expect(allocationError({ quantity: 10, others: 6, requested: 5 })).toMatch(/Yalnızca 4 adet/);
    expect(allocationError({ quantity: 10, others: 10, requested: 1 })).toMatch(/tamamı/);
    expect(allocationError({ quantity: 10, others: 10, requested: 0 })).toBeNull();
  });
  it("negatif ve kesirli adet reddedilir", () => {
    expect(allocationError({ quantity: 10, others: 0, requested: -1 })).toMatch(/tam sayı/);
    expect(allocationError({ quantity: 10, others: 0, requested: 1.5 })).toMatch(/tam sayı/);
  });
});

describe("görev ilerlemesi", () => {
  it("tamamlanan, süren ve geciken görevleri sayar", () => {
    const now = new Date("2027-02-10T12:00:00Z");
    const p = taskProgress([
      { status: "DONE", dueAt: new Date("2027-02-01") }, { status: "IN_PROGRESS", dueAt: new Date("2027-02-09") },
      { status: "TODO", dueAt: new Date("2027-02-20") }, { status: "TODO", dueAt: null },
    ], now);
    expect(p).toEqual({ total: 4, done: 1, inProgress: 1, overdue: 1, percent: 25 });
    expect(taskProgress([]).percent).toBe(0);
  });
});
