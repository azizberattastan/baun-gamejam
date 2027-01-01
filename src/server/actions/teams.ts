"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { type ActionState, runAction } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";
import { fieldErrors } from "@/lib/validation";
import { parseLocal } from "@/server/services/event-admin";
import * as svc from "@/server/services/teams";

const expired: ActionState = { ok: false, message: "Oturumunuz sona ermiş. Lütfen tekrar giriş yapın." };
async function actor() {
  const user = await getCurrentUser();
  return user && !user.mustChangePassword ? user : null;
}
const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) => text(max).transform((v) => v || undefined).optional();
const firstError = (e: z.ZodError) => Object.values(fieldErrors(e)).flat()[0] ?? "Geçersiz bilgi.";
const reason = text(300).min(5, "Gerekçe yazın (en az 5 karakter).");

// ───────── Yaratıcı girdiler ─────────

export async function submitCreativeAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const values: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith("f:") && typeof v === "string") values[k.slice(2)] = v.slice(0, 400);
  return runAction(async () => {
    const { ip } = await clientInfo();
    const res = await svc.submitCreativeInputs(user, eventId, values, ip);
    if (!res.ok) return { ok: false, message: "Lütfen işaretli alanları düzeltin.", fieldErrors: res.errors };
    revalidatePath("/panel/yaratici-girdiler");
    return { ok: true, message: res.saved === res.total ? "Tüm girdilerin kaydedildi!" : `${res.saved}/${res.total} girdi kaydedildi. Eksikleri son tarihe kadar tamamlayabilirsin.` };
  });
}

const fieldSchema = z.object({
  id: optional(40),
  label: text(60).min(2, "Alan adı en az 2 karakter olmalı."),
  type: z.enum(["CONCEPT", "COLOR", "SENTENCE"]),
  remove: z.boolean(),
});
export async function saveCreativeFieldsAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const ids = fd.getAll("id").map(String), labels = fd.getAll("label").map(String), types = fd.getAll("type").map(String);
  const removed = new Set(fd.getAll("remove").map(String));
  const items: svc.CreativeFieldInput[] = [];
  for (let i = 0; i < labels.length; i++) {
    if (!labels[i].trim() && !ids[i]) continue; // boş bırakılan "yeni alan" satırı
    const p = fieldSchema.safeParse({ id: ids[i], label: labels[i], type: types[i], remove: !!ids[i] && removed.has(ids[i]) });
    if (!p.success) return { ok: false, message: firstError(p.error) };
    items.push(p.data);
  }
  const rawDeadline = String(fd.get("deadline") ?? "");
  const deadline = parseLocal(rawDeadline);
  if (rawDeadline && !deadline) return { ok: false, message: "Son tarih geçersiz." };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.saveCreativeFields(user, eventId, deadline, items, ip);
    revalidatePath("/panel/yaratici-girdiler");
    return { ok: true, message: "Girdi alanları kaydedildi." };
  });
}

// ───────── Takımlar ─────────

const configSchema = z.object({
  teamCount: z.coerce.number().int().min(1, "En az bir takım olmalı.").max(100),
  programmers: z.coerce.number().int().min(0).max(20),
  designers: z.coerce.number().int().min(0).max(20),
});
export async function saveTeamConfigAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = configSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.saveTeamConfig(user, eventId, p.data, ip);
    revalidatePath("/panel/takimlar");
    return { ok: true, message: "Takım kuralları kaydedildi." };
  });
}

export async function previewTeamsAction(eventId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.previewTeams(user, eventId, ip);
    revalidatePath("/panel/takimlar");
    return { ok: true, message: "Ön izleme hazır. Beğenmezsen yeniden oluşturabilirsin." };
  });
}

export async function applyGenerationAction(generationId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const n = await svc.applyGeneration(user, generationId, ip);
    revalidatePath("/panel/takimlar");
    return { ok: true, message: `${n} takım oluşturuldu ve katılımcılara bildirildi.` };
  });
}

export async function moveMemberAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = z.object({ userId: z.string().min(1, "Katılımcı seçin.").max(40), toTeamId: text(40), reason }).safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.moveMember(user, eventId, p.data.userId, p.data.toTeamId || null, p.data.reason, ip);
    revalidatePath("/panel/takimlar");
    return { ok: true, message: "Değişiklik kaydedildi." };
  });
}

export async function removeParticipantAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = z.object({ userId: z.string().min(1, "Katılımcı seçin.").max(40), reason }).safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.removeParticipant(user, eventId, p.data.userId, p.data.reason, ip);
    revalidatePath("/panel/takimlar");
    return { ok: true, message: "Katılımcı etkinlikten çıkarıldı; yetkileri kaldırıldı." };
  });
}

const profileSchema = z.object({
  name: text(40).min(2, "Takım adı en az 2 karakter olmalı."),
  description: optional(500),
  // Logo yalnızca https görsel bağlantısı olabilir (javascript:, data: gibi şemalar reddedilir).
  logoUrl: optional(300).refine((v) => !v || /^https:\/\/[^\s"'<>]+$/i.test(v), "Logo bağlantısı https:// ile başlamalı."),
});
export async function updateTeamProfileAction(teamId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = profileSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.updateTeamProfile(user, teamId, p.data, ip);
    revalidatePath(`/panel/takimlar/${teamId}`);
    return { ok: true, message: "Takım profili güncellendi." };
  });
}

export async function postToTeamAction(teamId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = text(2000).min(1, "Bir şeyler yaz.").safeParse(fd.get("body"));
  if (!p.success) return { ok: false, message: p.error.issues[0].message };
  return runAction(async () => {
    await enforceRateLimit("team-post", user.id, 40, 600);
    await svc.postToTeam(user, teamId, p.data);
    revalidatePath(`/panel/takimlar/${teamId}`);
    return { ok: true, message: "Paylaşıldı." };
  });
}
