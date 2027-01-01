/**
 * Sponsor, kaynak ve bütçe — gerçek veritabanında: yetki, bütçe özeti, stok aşımı (eş zamanlı), ikram, görevler.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addDefaultCategories, addEntry, allocate, costReport, deleteCategory, deleteEntry, getBudgetBoard, saveCatering, saveCategory, saveItem,
  saveTask, setCateringStatus, setTaskStatus, deleteItem, deleteTask, type EntryInput,
} from "@/server/services/budget";
import { createEvent } from "@/server/services/event-admin";
import { saveSponsor } from "@/server/services/event-content";
import { DAY, IP, createFactory, db } from "../support/factory";

const f = createFactory("bt");
const id: Record<string, string> = {};
const as = (k: string) => f.as(id[k]);
let eventId = "", otherEvent = "";
const team: Record<string, string> = {};
const cat: Record<string, string> = {};
const entry = (over: Partial<EntryInput>): EntryInput => ({ categoryId: cat.prizes, title: "Kupa ve madalya", amount: 1250.5, occurredAt: new Date(), note: null, sponsorId: null, ...over });

beforeAll(async () => {
  eventId = await f.event("butce");
  otherEvent = await f.event("diger");
  for (const k of ["org", "org2", "otherOrg", "trainer", "student"]) id[k] = await f.user(k);
  await f.member(eventId, id.org, "ORGANIZER");
  await f.member(eventId, id.org2, "ORGANIZER");
  await f.member(otherEvent, id.otherOrg, "ORGANIZER");
  await f.member(eventId, id.trainer, "INSTRUCTOR");
  for (const k of ["A", "B", "C"]) team[k] = (await db.team.create({ data: { eventId, name: `Takım ${k}` } })).id;
  team.foreign = (await db.team.create({ data: { eventId: otherEvent, name: "Yabancı Takım" } })).id;
});

afterAll(() => f.cleanup());

describe("yetki", () => {
  it("bütçeyi yalnızca etkinliğin organizatörü görür ve değiştirir", async () => {
    for (const k of ["otherOrg", "trainer", "student"]) {
      await expect(getBudgetBoard(await as(k), eventId), k).rejects.toThrow("yetkiniz yok");
      await expect(saveCategory(await as(k), eventId, null, { kind: "EXPENSE", name: "Sızma", planned: 1 }, IP), k).rejects.toThrow("yetkiniz yok");
      await expect(costReport(await as(k), eventId), k).rejects.toThrow("yetkiniz yok");
    }
    expect(await db.budgetCategory.count({ where: { eventId } })).toBe(0);
  });
});

describe("bütçe kategorileri ve kalemleri", () => {
  it("varsayılan kategoriler bir kez eklenir", async () => {
    expect(await addDefaultCategories(await as("org"), eventId, IP)).toBe(7);
    expect(await addDefaultCategories(await as("org"), eventId, IP)).toBe(0);
    const rows = await db.budgetCategory.findMany({ where: { eventId } });
    cat.prizes = rows.find((r) => r.name === "Ödüller")!.id;
    cat.income = rows.find((r) => r.name === "Üniversite / kulüp desteği")!.id;
  });

  it("aynı adla ikinci kategori ve otomatik satır adı reddedilir", async () => {
    const org = await as("org");
    await expect(saveCategory(org, eventId, null, { kind: "EXPENSE", name: "Ödüller", planned: 100 }, IP)).rejects.toThrow("zaten var");
    await expect(saveCategory(org, eventId, null, { kind: "EXPENSE", name: "Eğitmen ücretleri", planned: 100 }, IP)).rejects.toThrow("otomatik");
    await saveCategory(org, eventId, cat.prizes, { kind: "EXPENSE", name: "Ödüller", planned: 3000 }, IP);
    await saveCategory(org, eventId, cat.income, { kind: "INCOME", name: "Üniversite / kulüp desteği", planned: 10000 }, IP);
    expect(Number((await db.budgetCategory.findUniqueOrThrow({ where: { id: cat.prizes } })).planned)).toBe(3000);
  });

  it("kalem eklenir; geçersiz tutar, başka etkinliğin kategorisi ve sponsoru reddedilir", async () => {
    const org = await as("org");
    await expect(addEntry(org, eventId, entry({ amount: 0 }), IP)).rejects.toThrow("sıfırdan büyük");
    await expect(addEntry(org, eventId, entry({ amount: null }), IP)).rejects.toThrow("sıfırdan büyük");
    const foreignCat = await db.budgetCategory.create({ data: { eventId: otherEvent, kind: "EXPENSE", name: "Yabancı" } });
    await expect(addEntry(org, eventId, entry({ categoryId: foreignCat.id }), IP)).rejects.toThrow("Geçerli bir kategori");
    const foreignSponsor = await db.sponsor.create({ data: { eventId: otherEvent, name: "Yabancı Sponsor" } });
    await expect(addEntry(org, eventId, entry({ sponsorId: foreignSponsor.id }), IP)).rejects.toThrow("Sponsor bu etkinliğe ait değil");
    id.e1 = await addEntry(org, eventId, entry({}), IP);
    id.e2 = await addEntry(org, eventId, entry({ title: "Birincilik ödülü", amount: 2000 }), IP);
    await addEntry(org, eventId, entry({ categoryId: cat.income, title: "Kulüp bütçesi", amount: 10000 }), IP);
    expect(await db.budgetEntry.count({ where: { eventId } })).toBe(3);
  });

  it("başka etkinliğin organizatörü kalemi kendi etkinliği üzerinden silemez", async () => {
    await expect(deleteEntry(await as("otherOrg"), otherEvent, id.e1, IP)).rejects.toThrow("Kalem bulunamadı");
    expect(await db.budgetEntry.count({ where: { id: id.e1 } })).toBe(1);
  });

  it("kalemi olan kategori silinemez; silinen kalemin tutarı denetim kaydında kalır", async () => {
    const org = await as("org");
    await expect(deleteCategory(org, eventId, cat.prizes, IP)).rejects.toThrow("kalemler var");
    await deleteEntry(org, eventId, id.e1, IP);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "budget.entry_delete", entityId: id.e1 } });
    expect(log.meta).toMatchObject({ amount: 1250.5, title: "Kupa ve madalya" });
  });
});

describe("bütçe özeti: sponsor, hakediş ve ikram otomatik yansır", () => {
  let cateringId = "";
  beforeAll(async () => {
    const org = await as("org");
    await saveSponsor(org, eventId, null, { name: "Piksel A.Ş.", tier: "Altın", url: null, sortOrder: 0, isPublic: true, cashAmount: 15000, inKindNote: "30 kişilik pizza", inKindValue: 4500 }, null, false, IP);
    const t = await db.training.create({ data: { eventId, title: "Unity", location: "Lab", startsAt: new Date(Date.now() - DAY), plannedMinutes: 120, qrSecret: "x" } });
    const t2 = await db.training.create({ data: { eventId, title: "Godot", location: "Lab", startsAt: new Date(Date.now() - DAY), plannedMinutes: 60, qrSecret: "x" } });
    await db.earning.create({ data: { trainingId: t.id, userId: id.trainer, role: "INSTRUCTOR", minutes: 120, hourlyRate: 600, amount: 1200, status: "APPROVED" } });
    await db.earning.create({ data: { trainingId: t2.id, userId: id.trainer, role: "INSTRUCTOR", minutes: 60, hourlyRate: 600, amount: 600, status: "PENDING" } });
    cateringId = await saveCatering(org, eventId, null, { title: "Cumartesi öğle yemeği", servedAt: new Date(Date.now() + DAY), headcount: 30, unitCost: 85.5, menu: "Pide, ayran", note: null }, IP);
  });

  it("planlanan ve gerçekleşen toplamlar tek kaynaktan hesaplanır", async () => {
    const b = await getBudgetBoard(await as("org"), eventId);
    const line = (name: string) => b.summary.lines.find((l) => l.name === name)!;
    expect(line("Sponsor nakdi desteği")).toMatchObject({ kind: "INCOME", actual: 15000, auto: true });
    expect(line("Eğitmen ücretleri")).toMatchObject({ planned: 1800, actual: 1200 });
    expect(line("Yemek ve ikram")).toMatchObject({ planned: 2565, actual: 0 });
    expect(line("Ödüller")).toMatchObject({ planned: 3000, actual: 2000 });
    expect(b.summary.income.actual).toBe(25000);
    expect(b.summary.expense.actual).toBe(3200);
    expect(b.summary.balance.actual).toBe(21800);
    expect(b.summary.inKind).toBe(4500);
    expect(b.hint.staff).toBe(3);
  });

  it("ikram tamamlanınca gidere geçer, iptal edilince bütçeden düşer", async () => {
    const org = await as("org");
    await setCateringStatus(org, eventId, cateringId, "DONE", IP);
    expect((await getBudgetBoard(org, eventId)).summary.expense.actual).toBe(5765);
    await setCateringStatus(org, eventId, cateringId, "CANCELLED", IP);
    const s = (await getBudgetBoard(org, eventId)).summary;
    expect(s.lines.some((l) => l.name === "Yemek ve ikram")).toBe(false);
    expect(s.expense.actual).toBe(3200);
    await expect(setCateringStatus(await as("otherOrg"), otherEvent, cateringId, "DONE", IP)).rejects.toThrow("bulunamadı");
    await setCateringStatus(org, eventId, cateringId, "DONE", IP);
  });

  it("maliyet raporu her satırın kaynağını gösterir", async () => {
    const r = await costReport(await as("org"), eventId);
    expect(r.detail.map((d) => d.source).sort()).toEqual(["Elle giriş", "Elle giriş", "Hakediş (onaylandı)", "Sponsor kaydı", "İkram planı"].sort());
    expect(r.detail.find((d) => d.source === "İkram planı")?.amount).toBe(2565);
    // onay bekleyen hakediş raporda gider olarak görünmez
    expect(r.detail.some((d) => d.title.includes("Godot"))).toBe(false);
  });

  it("geçersiz ikram girdisi reddedilir", async () => {
    const org = await as("org");
    const base = { title: "Kahve molası", servedAt: new Date(), headcount: 20, unitCost: 15 as number | null, menu: null, note: null };
    await expect(saveCatering(org, eventId, null, { ...base, headcount: 0 }, IP)).rejects.toThrow("Kişi sayısı");
    await expect(saveCatering(org, eventId, null, { ...base, unitCost: null }, IP)).rejects.toThrow("maliyeti");
    await expect(saveCatering(org, eventId, null, { ...base, servedAt: null }, IP)).rejects.toThrow("tarih");
  });
});

describe("envanter ve tahsis", () => {
  let pc = "", room = "";
  it("kaynak eklenir; aynı ad ve geçersiz adet reddedilir", async () => {
    const org = await as("org");
    pc = await saveItem(org, eventId, null, { kind: "COMPUTER", name: "Laboratuvar bilgisayarı", code: "LAB-204", quantity: 5, note: null }, IP);
    room = await saveItem(org, eventId, null, { kind: "WORKSPACE", name: "Derslik 204", code: null, quantity: 1, note: "8 masa" }, IP);
    await expect(saveItem(org, eventId, null, { kind: "COMPUTER", name: "Laboratuvar bilgisayarı", code: null, quantity: 1, note: null }, IP)).rejects.toThrow("zaten var");
    await expect(saveItem(org, eventId, null, { kind: "EQUIPMENT", name: "Projeksiyon", code: null, quantity: 0, note: null }, IP)).rejects.toThrow("1 ile 999");
  });

  it("stoğu aşan tahsis reddedilir; aynı takıma tekrar tahsis adedi günceller", async () => {
    const org = await as("org");
    await allocate(org, eventId, pc, team.A, 3, null, IP);
    await expect(allocate(org, eventId, pc, team.B, 3, null, IP)).rejects.toThrow("Yalnızca 2 adet");
    await allocate(org, eventId, pc, team.B, 2, null, IP);
    await allocate(org, eventId, pc, team.A, 2, "bir tanesi arızalı", IP);
    const rows = await db.resourceAllocation.findMany({ where: { itemId: pc } });
    expect(rows.reduce((s, r) => s + r.quantity, 0)).toBe(4);
    expect(rows).toHaveLength(2);
  });

  it("başka etkinliğin takımına ya da başka etkinlik üzerinden tahsis yapılamaz", async () => {
    await expect(allocate(await as("org"), eventId, pc, team.foreign, 1, null, IP)).rejects.toThrow("Takım bu etkinliğe ait değil");
    await expect(allocate(await as("otherOrg"), otherEvent, pc, team.foreign, 1, null, IP)).rejects.toThrow("Kaynak bulunamadı");
    await expect(allocate(await as("student"), eventId, pc, team.A, 1, null, IP)).rejects.toThrow("yetkiniz yok");
  });

  it("tek çalışma alanı için eş zamanlı iki tahsisten yalnızca biri kabul edilir", async () => {
    const org = await as("org");
    const results = await Promise.allSettled([allocate(org, eventId, room, team.A, 1, null, IP), allocate(org, eventId, room, team.B, 1, null, IP), allocate(org, eventId, room, team.C, 1, null, IP)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const total = await db.resourceAllocation.aggregate({ where: { itemId: room }, _sum: { quantity: true } });
    expect(total._sum.quantity).toBe(1);
  });

  it("adet, tahsis edilmiş toplamın altına düşürülemez; tahsis kaldırılınca düşürülebilir", async () => {
    const org = await as("org");
    await expect(saveItem(org, eventId, pc, { kind: "COMPUTER", name: "Laboratuvar bilgisayarı", code: "LAB-204", quantity: 3, note: null }, IP)).rejects.toThrow("4 adedi takımlara tahsis edilmiş");
    await allocate(org, eventId, pc, team.B, 0, null, IP);
    await saveItem(org, eventId, pc, { kind: "COMPUTER", name: "Laboratuvar bilgisayarı", code: "LAB-204", quantity: 3, note: null }, IP);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id: pc } })).quantity).toBe(3);
    await expect(deleteItem(await as("otherOrg"), otherEvent, pc, IP)).rejects.toThrow("bulunamadı");
  });
});

describe("organizatörler arası görev dağılımı", () => {
  let taskId = "";
  it("görev yalnızca etkinliğin organizatörüne atanır; atanan kişiye bildirim gider", async () => {
    const org = await as("org");
    await expect(saveTask(org, eventId, null, { title: "Ödülleri sipariş et", description: null, assigneeId: id.trainer, dueAt: null }, IP)).rejects.toThrow("organizatörlerine");
    await expect(saveTask(org, eventId, null, { title: "Ödülleri sipariş et", description: null, assigneeId: id.otherOrg, dueAt: null }, IP)).rejects.toThrow("organizatörlerine");
    taskId = await saveTask(org, eventId, null, { title: "Ödülleri sipariş et", description: "Kupa + 3 madalya", assigneeId: id.org2, dueAt: new Date(Date.now() - DAY) }, IP);
    expect(await db.notification.count({ where: { userId: id.org2, kind: "task" } })).toBe(1);
    // kendine atadığında bildirim oluşmaz
    await saveTask(org, eventId, null, { title: "Salon rezervasyonu", description: null, assigneeId: id.org, dueAt: null }, IP);
    expect(await db.notification.count({ where: { userId: id.org, kind: "task" } })).toBe(0);
  });

  it("görev durumu ilerler; geciken görev panoda sayılır", async () => {
    let b = await getBudgetBoard(await as("org2"), eventId);
    expect(b.progress).toMatchObject({ total: 2, done: 0, overdue: 1, percent: 0 });
    await setTaskStatus(await as("org2"), eventId, taskId, "DONE", IP);
    b = await getBudgetBoard(await as("org2"), eventId);
    expect(b.progress).toMatchObject({ done: 1, overdue: 0, percent: 50 });
    expect((await db.orgTask.findUniqueOrThrow({ where: { id: taskId } })).completedAt).not.toBeNull();
  });

  it("başka etkinliğin organizatörü görevi değiştiremez ya da silemez", async () => {
    await expect(setTaskStatus(await as("otherOrg"), otherEvent, taskId, "TODO", IP)).rejects.toThrow("bulunamadı");
    await expect(deleteTask(await as("otherOrg"), otherEvent, taskId, IP)).rejects.toThrow("bulunamadı");
    await expect(saveTask(await as("otherOrg"), otherEvent, taskId, { title: "Ele geçirildi", description: null, assigneeId: null, dueAt: null }, IP)).rejects.toThrow("bulunamadı");
    expect((await db.orgTask.findUniqueOrThrow({ where: { id: taskId } })).title).toBe("Ödülleri sipariş et");
  });
});

describe("etkinlik kopyalama", () => {
  it("bütçe kategorileri ve planları yeni etkinliğe kopyalanır; kalemler ve sponsor tutarları kopyalanmaz", async () => {
    const copy = await createEvent(await as("org"), { name: `Bütçe Kopya ${f.run}`, year: 2031, copyFromId: eventId }, IP);
    const cats = await db.budgetCategory.findMany({ where: { eventId: copy.id } });
    expect(cats).toHaveLength(7);
    expect(Number(cats.find((c) => c.name === "Ödüller")!.planned)).toBe(3000);
    expect(await db.budgetEntry.count({ where: { eventId: copy.id } })).toBe(0);
    const sponsors = await db.sponsor.findMany({ where: { eventId: copy.id } });
    expect(sponsors.map((s) => [s.name, s.cashAmount, s.inKindValue])).toEqual([["Piksel A.Ş.", null, null]]);
    await db.event.update({ where: { id: copy.id }, data: { activeThemeId: null } });
    await db.event.delete({ where: { id: copy.id } });
  });
});
