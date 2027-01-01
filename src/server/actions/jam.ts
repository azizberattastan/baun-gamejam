"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { type ActionState, runAction } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";
import { isGithubRepoUrl, isSafeUrl } from "@/lib/jam-rules";
import { fieldErrors } from "@/lib/validation";
import { parseLocal } from "@/server/services/event-admin";
import * as svc from "@/server/services/jam";

const expired: ActionState = { ok: false, message: "Oturumunuz sona ermiş. Lütfen tekrar giriş yapın." };
async function actor() {
  const user = await getCurrentUser();
  return user && !user.mustChangePassword ? user : null;
}
const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) => text(max).transform((v) => v || undefined).optional();
const optionalUrl = (max = 300) => optional(max).refine((v) => !v || isSafeUrl(v), "Bağlantı https:// ile başlamalı.");
const firstError = (e: z.ZodError) => Object.values(fieldErrors(e)).flat()[0] ?? "Geçersiz bilgi.";
const teamPath = (teamId: string, tab = "") => revalidatePath(`/panel/takimlar/${teamId}${tab}`);

// ───────── Görevler ─────────

export async function createTaskAction(teamId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = z.object({ title: text(120).min(2, "Görev başlığı yazın."), description: optional(1000), assigneeId: text(40).transform((v) => v || null) }).safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    await svc.createTask(user, teamId, p.data);
    teamPath(teamId, "/gorevler");
    return { ok: true, message: "Görev eklendi." };
  });
}

export async function moveTaskAction(taskId: string, status: "TODO" | "DOING" | "DONE", _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const teamId = await svc.updateTask(user, taskId, { status: z.enum(["TODO", "DOING", "DONE"]).parse(status) });
    teamPath(teamId, "/gorevler");
    return { ok: true };
  });
}

export async function assignTaskAction(taskId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const teamId = await svc.updateTask(user, taskId, { assigneeId: String(fd.get("assigneeId") ?? "").slice(0, 40) || null });
    teamPath(teamId, "/gorevler");
    return { ok: true, message: "Atama güncellendi." };
  });
}

export async function deleteTaskAction(taskId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const teamId = await svc.deleteTask(user, taskId);
    teamPath(teamId, "/gorevler");
    return { ok: true };
  });
}

// ───────── Devlog ve depo ─────────

export async function addDevlogAction(teamId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = z.object({ title: text(120).min(3, "Başlık en az 3 karakter olmalı."), body: text(5000).min(10, "Günlük en az 10 karakter olmalı.") }).safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    await enforceRateLimit("devlog", user.id, 20, 600);
    await svc.addDevlog(user, teamId, p.data);
    teamPath(teamId, "/devlog");
    return { ok: true, message: "Devlog yayınlandı." };
  });
}

export async function setRepoAction(teamId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const url = String(fd.get("repoUrl") ?? "").trim().slice(0, 200);
  if (url && !isGithubRepoUrl(url)) return { ok: false, message: "Geçerli bir GitHub depo adresi girin (https://github.com/kullanici/depo)." };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.setRepoUrl(user, teamId, url || null, ip);
    teamPath(teamId, "/devlog");
    return { ok: true, message: url ? "Depo bağlantısı kaydedildi." : "Depo bağlantısı kaldırıldı." };
  });
}

// ───────── Destek ─────────

export async function openSupportAction(teamId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = z.object({ subject: text(120).min(3, "Konu en az 3 karakter olmalı."), body: text(3000).min(10, "Sorununu biraz daha anlat (en az 10 karakter).") }).safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    await enforceRateLimit("support", user.id, 10, 600);
    await svc.openSupport(user, teamId, p.data);
    teamPath(teamId, "/destek");
    return { ok: true, message: "Talebin eğitmenlere iletildi." };
  });
}

export async function replySupportAction(requestId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = text(3000).min(2, "Yanıt yazın.").safeParse(fd.get("body"));
  if (!p.success) return { ok: false, message: p.error.issues[0].message };
  return runAction(async () => {
    await enforceRateLimit("support-reply", user.id, 30, 600);
    const teamId = await svc.replySupport(user, requestId, p.data);
    teamPath(teamId, "/destek");
    revalidatePath("/panel/destek");
    return { ok: true, message: "Yanıt gönderildi." };
  });
}

export async function setSupportStatusAction(requestId: string, status: "OPEN" | "IN_PROGRESS" | "RESOLVED", _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const teamId = await svc.setSupportStatus(user, requestId, z.enum(["OPEN", "IN_PROGRESS", "RESOLVED"]).parse(status));
    teamPath(teamId, "/destek");
    revalidatePath("/panel/destek");
    return { ok: true };
  });
}

// ───────── Süre uzatma ─────────

export async function extendDeadlineAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const newEnd = parseLocal(String(fd.get("newEnd") ?? ""));
  const reason = text(300).min(5, "Gerekçe yazın (en az 5 karakter).").safeParse(fd.get("reason"));
  if (!newEnd) return { ok: false, message: "Yeni bitiş tarihi geçersiz." };
  if (!reason.success) return { ok: false, message: reason.error.issues[0].message };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.extendDeadline(user, eventId, newEnd, reason.data, ip);
    revalidatePath("/panel/jam");
    revalidatePath("/", "layout");
    return { ok: true, message: "Teslim süresi uzatıldı; takımlara bildirildi." };
  });
}

// ───────── Oyun ve teslim ─────────

const gameSchema = z.object({
  title: text(80).min(2, "Oyun adı en az 2 karakter olmalı."),
  description: text(3000).min(20, "Açıklama en az 20 karakter olmalı."),
  genre: optional(40), engine: optional(40), technologies: optional(200),
  trailerUrl: optionalUrl(), sourceUrl: optionalUrl(), instructions: optional(2000),
});
export async function saveGameAction(teamId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = gameSchema.safeParse(Object.fromEntries([...fd.entries()].filter(([k]) => !k.startsWith("credit:"))));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  const credits = [...fd.entries()]
    .filter(([k, v]) => k.startsWith("credit:") && typeof v === "string" && v.trim())
    .map(([k, v]) => ({ userId: k.slice(7), role: String(v).trim().slice(0, 60) }));
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.saveGame(user, teamId, { ...p.data, credits }, ip);
    teamPath(teamId, "/oyun");
    return { ok: true, message: "Oyun bilgileri kaydedildi." };
  });
}

export async function pinFinalAction(teamId: string, submissionId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.pinFinal(user, teamId, submissionId, ip);
    teamPath(teamId, "/oyun");
    return { ok: true, message: "Jüriye sunulacak sürüm güncellendi." };
  });
}

export async function overrideFinalAction(gameId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = z.object({ submissionId: z.string().min(1).max(40), reason: text(300).min(5, "Gerekçe yazın (en az 5 karakter).") }).safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.overrideFinal(user, gameId, p.data.submissionId, p.data.reason, ip);
    revalidatePath("/panel/jam");
    return { ok: true, message: "Kesin sürüm değiştirildi ve kayda geçti." };
  });
}

export async function setPublishedAction(gameId: string, publish: boolean, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.setPublished(user, gameId, publish === true, ip);
    revalidatePath("/panel/jam");
    revalidatePath("/oyunlar");
    revalidateTag("public"); // oyun kitaplığı, etkinlik ve ana sayfa vitrinleri
    return { ok: true, message: publish ? "Oyun yayınlandı." : "Oyun yayından kaldırıldı." };
  });
}

// ───────── Kapak ve ekran görüntüleri ─────────

export async function addGameImageAction(teamId: string, kind: "COVER" | "SCREENSHOT", _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const file = fd.get("image");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Bir görsel seçin." };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.addGameImage(user, teamId, z.enum(["COVER", "SCREENSHOT"]).parse(kind), file, ip);
    teamPath(teamId, "/oyun");
    return { ok: true, message: kind === "COVER" ? "Kapak görseli güncellendi." : "Ekran görüntüsü eklendi." };
  });
}

export async function removeGameImageAction(imageId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const teamId = await svc.removeGameImage(user, imageId, ip);
    teamPath(teamId, "/oyun");
    return { ok: true };
  });
}
