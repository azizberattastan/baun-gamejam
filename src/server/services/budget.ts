import "server-only";
import { Prisma, type CateringStatus, type InventoryKind, type OrgTaskStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { assertEventRole } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { AppError, NotFoundError } from "@/lib/errors";
import {
  DEFAULT_CATEGORIES, allocationError, summarizeBudget, taskProgress, validateCategory, validateEntry, type BudgetKindKey,
} from "@/lib/budget-rules";
import { notify } from "./notifications";

/**
 * Sponsor, kaynak ve bütçe modülü. Tüm işlemler etkinlik ORGANİZATÖRLÜĞÜ ister; kayıtlar her zaman
 * (kimlik + etkinlik) ile birlikte aranır, bu yüzden başka etkinliğin kaydı "bulunamadı" döner (IDOR).
 * Para ve stok etkileyen her değişiklik denetim kaydına yazılır.
 */

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
const dec = (n: number) => new Prisma.Decimal(n);

// ─────────────────────────── Bütçe kategorileri ve kalemleri ───────────────────────────

export async function saveCategory(user: CurrentUser, eventId: string, id: string | null, input: { kind: BudgetKindKey; name: string; planned: number | null }, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const err = validateCategory(input);
  if (err) throw new AppError(err);
  try {
    if (id) {
      // Türü (gelir/gider) sonradan değiştirilemez: altındaki kalemlerin anlamı değişirdi.
      const r = await db.budgetCategory.updateMany({ where: { id, eventId }, data: { name: input.name, planned: dec(input.planned!) } });
      if (r.count === 0) throw new NotFoundError("Kategori bulunamadı.");
    } else {
      const last = await db.budgetCategory.aggregate({ where: { eventId }, _max: { sortOrder: true } });
      id = (await db.budgetCategory.create({ data: { eventId, kind: input.kind, name: input.name, planned: dec(input.planned!), sortOrder: (last._max.sortOrder ?? 0) + 1 } })).id;
    }
  } catch (e) {
    if (isUnique(e)) throw new AppError("Bu adla bir kategori zaten var.");
    throw e;
  }
  await audit({ actorId: user.id, action: "budget.category_save", entity: "BudgetCategory", entityId: id, ip, meta: { planned: input.planned } });
  return id;
}

export async function deleteCategory(user: CurrentUser, eventId: string, id: string, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const c = await db.budgetCategory.findFirst({ where: { id, eventId }, select: { _count: { select: { entries: true } } } });
  if (!c) throw new NotFoundError("Kategori bulunamadı.");
  if (c._count.entries > 0) throw new AppError("Bu kategoride kayıtlı kalemler var; önce kalemleri sil ya da başka kategoriye taşı.");
  await db.budgetCategory.delete({ where: { id } });
  await audit({ actorId: user.id, action: "budget.category_delete", entity: "BudgetCategory", entityId: id, ip });
}

/** Yeni etkinlikte hızlı başlangıç: yaygın gelir/gider kategorileri (var olanlar atlanır). */
export async function addDefaultCategories(user: CurrentUser, eventId: string, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const r = await db.budgetCategory.createMany({ data: DEFAULT_CATEGORIES.map((c, i) => ({ eventId, kind: c.kind, name: c.name, sortOrder: i })), skipDuplicates: true });
  await audit({ actorId: user.id, action: "budget.defaults", entity: "Event", entityId: eventId, ip, meta: { added: r.count } });
  return r.count;
}

export type EntryInput = { categoryId: string; title: string; amount: number | null; occurredAt: Date | null; note: string | null; sponsorId: string | null };

export async function addEntry(user: CurrentUser, eventId: string, input: EntryInput, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const err = validateEntry(input);
  if (err) throw new AppError(err);
  // Kategori ve sponsor bu etkinliğe ait olmalı (başka etkinliğin kaydına bağlanamaz).
  const cat = await db.budgetCategory.findFirst({ where: { id: input.categoryId, eventId }, select: { id: true } });
  if (!cat) throw new AppError("Geçerli bir kategori seç.");
  if (input.sponsorId && !(await db.sponsor.findFirst({ where: { id: input.sponsorId, eventId }, select: { id: true } }))) throw new AppError("Sponsor bu etkinliğe ait değil.");
  const row = await db.budgetEntry.create({
    data: { eventId, categoryId: cat.id, title: input.title, amount: dec(input.amount!), occurredAt: input.occurredAt!, note: input.note, sponsorId: input.sponsorId, createdById: user.id },
  });
  await audit({ actorId: user.id, action: "budget.entry_add", entity: "BudgetEntry", entityId: row.id, ip, meta: { amount: input.amount, categoryId: cat.id } });
  return row.id;
}

/** Kalem silinir ama izi kalır: tutar ve açıklama denetim kaydına yazılır. */
export async function deleteEntry(user: CurrentUser, eventId: string, id: string, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const row = await db.budgetEntry.findFirst({ where: { id, eventId }, select: { title: true, amount: true, categoryId: true } });
  if (!row) throw new NotFoundError("Kalem bulunamadı.");
  await db.budgetEntry.delete({ where: { id } });
  await audit({ actorId: user.id, action: "budget.entry_delete", entity: "BudgetEntry", entityId: id, ip, meta: { title: row.title, amount: Number(row.amount), categoryId: row.categoryId } });
}

// ─────────────────────────── Envanter ve tahsis ───────────────────────────

export type ItemInput = { kind: InventoryKind; name: string; code: string | null; quantity: number; note: string | null };

export async function saveItem(user: CurrentUser, eventId: string, id: string | null, input: ItemInput, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  if (input.name.length < 2 || input.name.length > 80) throw new AppError("Ad 2 ile 80 karakter arasında olmalı.");
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 999) throw new AppError("Adet 1 ile 999 arasında bir tam sayı olmalı.");
  try {
    if (id) {
      await db.$transaction(async (tx) => {
        // Adet azaltılırken eş zamanlı tahsisle yarışmasın diye satır kilitlenir.
        const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "InventoryItem" WHERE id = ${id} AND "eventId" = ${eventId} FOR UPDATE`;
        if (rows.length === 0) throw new NotFoundError("Kaynak bulunamadı.");
        const used = await tx.resourceAllocation.aggregate({ where: { itemId: id! }, _sum: { quantity: true } });
        if ((used._sum.quantity ?? 0) > input.quantity) throw new AppError(`Bu kaynağın ${used._sum.quantity} adedi takımlara tahsis edilmiş; adet bunun altına düşürülemez.`);
        await tx.inventoryItem.update({ where: { id: id! }, data: { name: input.name, code: input.code, quantity: input.quantity, note: input.note } });
      });
    } else {
      id = (await db.inventoryItem.create({ data: { ...input, eventId } })).id;
    }
  } catch (e) {
    if (isUnique(e)) throw new AppError("Bu türde aynı adla bir kaynak zaten var.");
    throw e;
  }
  await audit({ actorId: user.id, action: "inventory.save", entity: "InventoryItem", entityId: id, ip, meta: { quantity: input.quantity } });
  return id;
}

export async function deleteItem(user: CurrentUser, eventId: string, id: string, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const r = await db.inventoryItem.deleteMany({ where: { id, eventId } });
  if (r.count === 0) throw new NotFoundError("Kaynak bulunamadı.");
  await audit({ actorId: user.id, action: "inventory.delete", entity: "InventoryItem", entityId: id, ip });
}

/**
 * Kaynağı takıma tahsis eder (adet 0 → tahsis kaldırılır).
 * Kaynak satırı kilitlenir (SELECT … FOR UPDATE): aynı anda iki organizatör son bilgisayarı iki ayrı takıma
 * vermeye çalışırsa ikincisi birincinin bitmesini bekler, güncel toplamı görür ve reddedilir — stok aşılmaz.
 */
export async function allocate(user: CurrentUser, eventId: string, itemId: string, teamId: string, quantity: number, note: string | null, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  await db.$transaction(async (tx) => {
    const items = await tx.$queryRaw<{ id: string; quantity: number }[]>`SELECT id, quantity FROM "InventoryItem" WHERE id = ${itemId} AND "eventId" = ${eventId} FOR UPDATE`;
    if (items.length === 0) throw new NotFoundError("Kaynak bulunamadı.");
    if (!(await tx.team.findFirst({ where: { id: teamId, eventId }, select: { id: true } }))) throw new AppError("Takım bu etkinliğe ait değil.");
    const others = await tx.resourceAllocation.aggregate({ where: { itemId, teamId: { not: teamId } }, _sum: { quantity: true } });
    const err = allocationError({ quantity: Number(items[0].quantity), others: others._sum.quantity ?? 0, requested: quantity });
    if (err) throw new AppError(err);
    if (quantity === 0) await tx.resourceAllocation.deleteMany({ where: { itemId, teamId } });
    else await tx.resourceAllocation.upsert({ where: { itemId_teamId: { itemId, teamId } }, create: { itemId, teamId, quantity, note }, update: { quantity, note } });
    await audit({ actorId: user.id, action: "inventory.allocate", entity: "InventoryItem", entityId: itemId, ip, meta: { teamId, quantity } }, tx);
  });
}

// ─────────────────────────── Yemek / ikram planı ───────────────────────────

export type CateringInput = { title: string; servedAt: Date | null; headcount: number; unitCost: number | null; menu: string | null; note: string | null };

export async function saveCatering(user: CurrentUser, eventId: string, id: string | null, input: CateringInput, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  if (input.title.length < 2 || input.title.length > 80) throw new AppError("Başlık 2 ile 80 karakter arasında olmalı.");
  if (!input.servedAt || Number.isNaN(input.servedAt.getTime())) throw new AppError("Geçerli bir tarih ve saat seç.");
  if (!Number.isInteger(input.headcount) || input.headcount < 1 || input.headcount > 5000) throw new AppError("Kişi sayısı 1 ile 5000 arasında olmalı.");
  if (input.unitCost === null) throw new AppError("Kişi başı maliyeti 85 ya da 85,50 biçiminde gir.");
  const data = { title: input.title, servedAt: input.servedAt, headcount: input.headcount, unitCost: dec(input.unitCost), menu: input.menu, note: input.note };
  if (id) {
    const r = await db.cateringPlan.updateMany({ where: { id, eventId }, data });
    if (r.count === 0) throw new NotFoundError("İkram planı bulunamadı.");
  } else {
    id = (await db.cateringPlan.create({ data: { ...data, eventId } })).id;
  }
  await audit({ actorId: user.id, action: "catering.save", entity: "CateringPlan", entityId: id, ip, meta: { headcount: input.headcount, unitCost: input.unitCost } });
  return id;
}

export async function setCateringStatus(user: CurrentUser, eventId: string, id: string, status: CateringStatus, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const r = await db.cateringPlan.updateMany({ where: { id, eventId }, data: { status } });
  if (r.count === 0) throw new NotFoundError("İkram planı bulunamadı.");
  await audit({ actorId: user.id, action: "catering.status", entity: "CateringPlan", entityId: id, ip, meta: { status } });
}

export async function deleteCatering(user: CurrentUser, eventId: string, id: string, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const r = await db.cateringPlan.deleteMany({ where: { id, eventId } });
  if (r.count === 0) throw new NotFoundError("İkram planı bulunamadı.");
  await audit({ actorId: user.id, action: "catering.delete", entity: "CateringPlan", entityId: id, ip });
}

/** İkram planlamasına yardımcı sayı: katılımcılar + etkinlik ekibi. */
export async function headcountHint(eventId: string) {
  const rows = await db.eventMember.findMany({ where: { eventId, user: { isActive: true } }, select: { userId: true, role: true }, distinct: ["userId", "role"] });
  const participants = new Set(rows.filter((r) => r.role === "PARTICIPANT").map((r) => r.userId)).size;
  const staff = new Set(rows.filter((r) => r.role !== "PARTICIPANT").map((r) => r.userId)).size;
  return { participants, staff, total: new Set(rows.map((r) => r.userId)).size };
}

// ─────────────────────────── Organizatör görevleri ───────────────────────────

export type TaskInput = { title: string; description: string | null; assigneeId: string | null; dueAt: Date | null };

async function assertOrganizerOf(eventId: string, userId: string) {
  const ok = await db.eventMember.findFirst({ where: { eventId, userId, role: "ORGANIZER", user: { isActive: true } }, select: { id: true } });
  if (!ok) throw new AppError("Görev yalnızca bu etkinliğin organizatörlerine atanabilir.");
}

export async function saveTask(user: CurrentUser, eventId: string, id: string | null, input: TaskInput, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  if (input.title.length < 3 || input.title.length > 120) throw new AppError("Görev başlığı 3 ile 120 karakter arasında olmalı.");
  if (input.dueAt && Number.isNaN(input.dueAt.getTime())) throw new AppError("Geçerli bir son tarih seç.");
  if (input.assigneeId) await assertOrganizerOf(eventId, input.assigneeId);
  let previousAssignee: string | null = null;
  if (id) {
    const old = await db.orgTask.findFirst({ where: { id, eventId }, select: { assigneeId: true } });
    if (!old) throw new NotFoundError("Görev bulunamadı.");
    previousAssignee = old.assigneeId;
    await db.orgTask.update({ where: { id }, data: input });
  } else {
    id = (await db.orgTask.create({ data: { ...input, eventId, createdById: user.id } })).id;
  }
  await audit({ actorId: user.id, action: "orgtask.save", entity: "OrgTask", entityId: id, ip, meta: { assigneeId: input.assigneeId } });
  // Görev başkasına (yeni) atandıysa haber verilir.
  if (input.assigneeId && input.assigneeId !== previousAssignee && input.assigneeId !== user.id) {
    const event = await db.event.findUniqueOrThrow({ where: { id: eventId }, select: { name: true } });
    await notify({ userIds: [input.assigneeId], eventId, kind: "task", title: `${event.name}: sana bir görev atandı`, body: input.title, href: `/panel/butce?etkinlik=${eventId}&sekme=gorevler` });
  }
  return id;
}

export async function setTaskStatus(user: CurrentUser, eventId: string, id: string, status: OrgTaskStatus, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const r = await db.orgTask.updateMany({ where: { id, eventId }, data: { status, completedAt: status === "DONE" ? new Date() : null } });
  if (r.count === 0) throw new NotFoundError("Görev bulunamadı.");
  await audit({ actorId: user.id, action: "orgtask.status", entity: "OrgTask", entityId: id, ip, meta: { status } });
}

export async function deleteTask(user: CurrentUser, eventId: string, id: string, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const r = await db.orgTask.deleteMany({ where: { id, eventId } });
  if (r.count === 0) throw new NotFoundError("Görev bulunamadı.");
  await audit({ actorId: user.id, action: "orgtask.delete", entity: "OrgTask", entityId: id, ip });
}

// ─────────────────────────── Okuma: pano ve maliyet raporu ───────────────────────────

/** Bütçe hesabının ham girdileri (özet, rapor ve yıllar arası karşılaştırma aynı kaynağı kullanır). */
export async function budgetInputs(eventId: string) {
  const [categories, entries, sponsors, earnings, catering] = await Promise.all([
    db.budgetCategory.findMany({ where: { eventId }, orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { name: "asc" }] }),
    db.budgetEntry.findMany({ where: { eventId }, orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }], include: { category: { select: { name: true, kind: true } }, sponsor: { select: { name: true } } } }),
    db.sponsor.findMany({ where: { eventId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, tier: true, cashAmount: true, inKindNote: true, inKindValue: true, isPublic: true } }),
    db.earning.findMany({ where: { training: { eventId } }, select: { amount: true, status: true, role: true, minutes: true, user: { select: { firstName: true, lastName: true } }, training: { select: { title: true } } } }),
    db.cateringPlan.findMany({ where: { eventId }, orderBy: { servedAt: "asc" } }),
  ]);
  return { categories, entries, sponsors, earnings, catering };
}

export async function getBudgetBoard(user: CurrentUser, eventId: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const [inputs, items, teams, tasks, organizers, hint] = await Promise.all([
    budgetInputs(eventId),
    db.inventoryItem.findMany({ where: { eventId }, orderBy: [{ kind: "asc" }, { name: "asc" }], include: { allocations: { include: { team: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } } } }),
    db.team.findMany({ where: { eventId }, orderBy: { name: "asc" }, select: { id: true, name: true, _count: { select: { members: true } } } }),
    db.orgTask.findMany({ where: { eventId }, orderBy: [{ status: "asc" }, { dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }], include: { assignee: { select: { id: true, firstName: true, lastName: true } } } }),
    db.eventMember.findMany({ where: { eventId, role: "ORGANIZER", user: { isActive: true } }, select: { user: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { createdAt: "asc" } }),
    headcountHint(eventId),
  ]);
  const summary = summarizeBudget({
    categories: inputs.categories.map((c) => ({ id: c.id, kind: c.kind, name: c.name, planned: c.planned.toString() })),
    entries: inputs.entries.map((e) => ({ categoryId: e.categoryId, amount: e.amount.toString() })),
    sponsors: inputs.sponsors.map((s) => ({ cashAmount: s.cashAmount?.toString() ?? null, inKindValue: s.inKindValue?.toString() ?? null })),
    earnings: inputs.earnings.map((e) => ({ amount: e.amount.toString(), status: e.status })),
    catering: inputs.catering.map((c) => ({ headcount: c.headcount, unitCost: c.unitCost.toString(), status: c.status })),
  });
  return { ...inputs, summary, items, teams, tasks, organizers: organizers.map((o) => o.user), hint, progress: taskProgress(tasks) };
}

/** Etkinlik maliyet raporu satırları (CSV/Excel/PDF dışa aktarımı bu satırları kullanır). */
export async function costReport(user: CurrentUser, eventId: string) {
  const b = await getBudgetBoard(user, eventId);
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId }, select: { name: true, year: true } });
  const detail: { kind: string; category: string; title: string; date: Date | null; amount: number; source: string }[] = [
    ...b.entries.map((e) => ({ kind: e.category.kind === "INCOME" ? "Gelir" : "Gider", category: e.category.name, title: e.title, date: e.occurredAt, amount: Number(e.amount), source: e.sponsor?.name ?? "Elle giriş" })),
    ...b.sponsors.filter((s) => s.cashAmount && Number(s.cashAmount) > 0).map((s) => ({ kind: "Gelir", category: "Sponsor nakdi desteği", title: s.name, date: null, amount: Number(s.cashAmount), source: "Sponsor kaydı" })),
    ...b.earnings.filter((e) => e.status !== "PENDING").map((e) => ({ kind: "Gider", category: "Eğitmen ücretleri", title: `${e.user.firstName} ${e.user.lastName} — ${e.training.title}`, date: null, amount: Number(e.amount), source: e.status === "PAID" ? "Hakediş (ödendi)" : "Hakediş (onaylandı)" })),
    ...b.catering.filter((c) => c.status === "DONE").map((c) => ({ kind: "Gider", category: "Yemek ve ikram", title: `${c.title} (${c.headcount} kişi)`, date: c.servedAt, amount: c.headcount * Number(c.unitCost), source: "İkram planı" })),
  ];
  return { event, summary: b.summary, detail, sponsors: b.sponsors };
}
