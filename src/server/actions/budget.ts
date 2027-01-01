"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { type ActionState, runAction } from "@/lib/errors";
import { parseMoney } from "@/lib/event-layout";
import { parseLocal } from "@/server/services/event-admin";
import * as svc from "@/server/services/budget";

const expired: ActionState = { ok: false, message: "Oturumunuz sona ermiş. Lütfen tekrar giriş yapın." };
async function actor() {
  const user = await getCurrentUser();
  return user && !user.mustChangePassword ? user : null;
}
const str = (fd: FormData, name: string, max: number) => String(fd.get(name) ?? "").trim().slice(0, max);
const int = (fd: FormData, name: string) => {
  const v = str(fd, name, 8);
  return /^\d+$/.test(v) ? Number(v) : NaN;
};
const fresh = () => {
  revalidatePath("/panel/butce");
  revalidatePath("/panel/raporlar");
};
/** Ortak sarmalayıcı: oturum, IP ve yenileme. */
async function run(fn: (user: NonNullable<Awaited<ReturnType<typeof actor>>>, ip: string) => Promise<string>): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const message = await fn(user, ip);
    fresh();
    return { ok: true, message };
  });
}

export async function saveCategoryAction(eventId: string, id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (user, ip) => {
    const planned = str(fd, "planned", 20);
    await svc.saveCategory(user, eventId, id, { kind: fd.get("kind") === "INCOME" ? "INCOME" : "EXPENSE", name: str(fd, "name", 80), planned: planned === "" ? 0 : parseMoney(planned) }, ip);
    return id ? "Kategori güncellendi." : "Kategori eklendi.";
  });
}
export async function deleteCategoryAction(eventId: string, id: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async (user, ip) => (await svc.deleteCategory(user, eventId, id, ip), "Kategori silindi."));
}
export async function addDefaultCategoriesAction(eventId: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async (user, ip) => {
    const n = await svc.addDefaultCategories(user, eventId, ip);
    return n ? `${n} kategori eklendi.` : "Varsayılan kategoriler zaten ekli.";
  });
}
export async function addEntryAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (user, ip) => {
    const date = str(fd, "occurredAt", 20);
    await svc.addEntry(user, eventId, {
      categoryId: str(fd, "categoryId", 40), title: str(fd, "title", 140), amount: parseMoney(str(fd, "amount", 20)),
      occurredAt: /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00+03:00`) : null,
      note: str(fd, "note", 300) || null, sponsorId: str(fd, "sponsorId", 40) || null,
    }, ip);
    return "Kalem eklendi.";
  });
}
export async function deleteEntryAction(eventId: string, id: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async (user, ip) => (await svc.deleteEntry(user, eventId, id, ip), "Kalem silindi."));
}

const kindSchema = z.enum(["COMPUTER", "EQUIPMENT", "WORKSPACE"]);
export async function saveItemAction(eventId: string, id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (user, ip) => {
    await svc.saveItem(user, eventId, id, { kind: kindSchema.parse(fd.get("kind")), name: str(fd, "name", 100), code: str(fd, "code", 40) || null, quantity: int(fd, "quantity"), note: str(fd, "note", 300) || null }, ip);
    return id ? "Kaynak güncellendi." : "Kaynak eklendi.";
  });
}
export async function deleteItemAction(eventId: string, id: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async (user, ip) => (await svc.deleteItem(user, eventId, id, ip), "Kaynak ve tahsisleri silindi."));
}
export async function allocateAction(eventId: string, itemId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (user, ip) => {
    const q = int(fd, "quantity");
    await svc.allocate(user, eventId, itemId, str(fd, "teamId", 40), q, str(fd, "note", 200) || null, ip);
    return q === 0 ? "Tahsis kaldırıldı." : "Tahsis kaydedildi.";
  });
}
export async function removeAllocationAction(eventId: string, itemId: string, teamId: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async (user, ip) => (await svc.allocate(user, eventId, itemId, teamId, 0, null, ip), "Tahsis kaldırıldı."));
}

export async function saveCateringAction(eventId: string, id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (user, ip) => {
    await svc.saveCatering(user, eventId, id, {
      title: str(fd, "title", 100), servedAt: parseLocal(str(fd, "servedAt", 20)), headcount: int(fd, "headcount"),
      unitCost: parseMoney(str(fd, "unitCost", 20)), menu: str(fd, "menu", 300) || null, note: str(fd, "note", 300) || null,
    }, ip);
    return id ? "İkram planı güncellendi." : "İkram planı eklendi.";
  });
}
export async function setCateringStatusAction(eventId: string, id: string, status: "PLANNED" | "DONE" | "CANCELLED", _: ActionState, __: FormData): Promise<ActionState> {
  return run(async (user, ip) => (await svc.setCateringStatus(user, eventId, id, z.enum(["PLANNED", "DONE", "CANCELLED"]).parse(status), ip), "Durum güncellendi."));
}
export async function deleteCateringAction(eventId: string, id: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async (user, ip) => (await svc.deleteCatering(user, eventId, id, ip), "İkram planı silindi."));
}

export async function saveTaskAction(eventId: string, id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (user, ip) => {
    const due = str(fd, "dueAt", 20);
    await svc.saveTask(user, eventId, id, { title: str(fd, "title", 140), description: str(fd, "description", 600) || null, assigneeId: str(fd, "assigneeId", 40) || null, dueAt: due ? parseLocal(due) : null }, ip);
    return id ? "Görev güncellendi." : "Görev eklendi.";
  });
}
export async function setTaskStatusAction(eventId: string, id: string, status: "TODO" | "IN_PROGRESS" | "DONE", _: ActionState, __: FormData): Promise<ActionState> {
  return run(async (user, ip) => (await svc.setTaskStatus(user, eventId, id, z.enum(["TODO", "IN_PROGRESS", "DONE"]).parse(status), ip), "Görev durumu güncellendi."));
}
export async function deleteTaskAction(eventId: string, id: string, _: ActionState, __: FormData): Promise<ActionState> {
  return run(async (user, ip) => (await svc.deleteTask(user, eventId, id, ip), "Görev silindi."));
}
