"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { hasEventRole } from "@/lib/auth/authz";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { type ActionState, ForbiddenError, runAction } from "@/lib/errors";
import { REMINDER_KINDS, type ReminderKindKey } from "@/lib/notify-rules";
import { fieldErrors } from "@/lib/validation";
import * as announcements from "@/server/services/announcements";
import { parseLocal } from "@/server/services/event-admin";
import * as mailer from "@/server/services/mailer";
import * as notifications from "@/server/services/notifications";
import * as reminders from "@/server/services/reminders";

const expired: ActionState = { ok: false, message: "Oturumunuz sona ermiş. Lütfen tekrar giriş yapın." };
async function actor() {
  const user = await getCurrentUser();
  return user && !user.mustChangePassword ? user : null;
}
const text = (max: number) => z.string().trim().max(max, `En fazla ${max} karakter olabilir.`);
const firstError = (e: z.ZodError) => Object.values(fieldErrors(e)).flat()[0] ?? "Geçersiz bilgi.";
function refresh() {
  revalidatePath("/panel/duyurular");
  revalidatePath("/panel/bildirimler");
  revalidatePath("/", "layout"); // başlıktaki zil ve etkinlik sayfasındaki duyurular
}

// ───────── Duyurular ─────────

const announcementSchema = z.object({
  id: text(40).transform((v) => v || undefined),
  title: text(120).min(3, "Başlık en az 3 karakter olmalı."),
  body: text(4000).min(10, "Duyuru metni en az 10 karakter olmalı."),
  mode: z.enum(["draft", "now", "schedule"]),
});

export async function saveAnnouncementAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = announcementSchema.safeParse({ id: fd.get("id") ?? "", title: fd.get("title") ?? "", body: fd.get("body") ?? "", mode: fd.get("mode") ?? "draft" });
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    const { ip } = await clientInfo();
    const r = await announcements.saveAnnouncement(user, eventId, {
      ...p.data, audience: fd.getAll("audience").map(String), isPublic: fd.get("isPublic") === "on", sendEmail: fd.get("sendEmail") === "on",
      pinned: fd.get("pinned") === "on", publishAt: parseLocal(String(fd.get("publishAt") ?? "")),
    }, ip);
    refresh();
    const message =
      p.data.id && r.state === "published" && p.data.mode !== "now" ? "Duyuru güncellendi."
      : r.state === "draft" ? "Taslak kaydedildi."
      : r.state === "scheduled" ? "Duyuru planlandı; zamanı gelince hedef kitleye bildirilecek."
      : `Duyuru yayınlandı; ${r.dispatched} kişiye bildirildi.`;
    return { ok: true, message };
  });
}

export async function deleteAnnouncementAction(id: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await announcements.deleteAnnouncement(user, id, ip);
    refresh();
    return { ok: true, message: "Duyuru silindi." };
  });
}

// ───────── Bildirimler ─────────

/** Bildirimi okundu işaretler ve hedefine götürür (düz form eylemi). */
export async function openNotificationAction(id: string) {
  const user = await actor();
  if (!user) redirect("/giris");
  const r = await notifications.markRead(user, id);
  revalidatePath("/", "layout");
  redirect(r?.href ?? "/panel/bildirimler");
}

export async function markReadAction(id: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  await notifications.markRead(user, id);
  refresh();
  return { ok: true };
}

export async function markAllReadAction(_: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const n = await notifications.markAllRead(user);
  refresh();
  return { ok: true, message: n ? `${n} bildirim okundu olarak işaretlendi.` : "Okunmamış bildirim yok." };
}

// ───────── Hatırlatmalar ve zamanlanmış işler ─────────

export async function saveReminderSettingsAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const items: reminders.ReminderSetting[] = [];
  for (const kind of REMINDER_KINDS) {
    const hours = z.coerce.number().int("Süre tam sayı (saat) olmalı.").safeParse(fd.get(`hours_${kind}`));
    if (!hours.success) return { ok: false, message: "Hatırlatma süresi tam sayı (saat) olmalı." };
    items.push({ kind: kind as ReminderKindKey, hoursBefore: hours.data, enabled: fd.get(`enabled_${kind}`) === "on", sendEmail: fd.get(`email_${kind}`) === "on" });
  }
  return runAction(async () => {
    const { ip } = await clientInfo();
    await reminders.saveReminderSettings(user, eventId, items, ip);
    refresh();
    return { ok: true, message: "Hatırlatma ayarları kaydedildi." };
  });
}

/** Organizatör, kendi etkinliği için zamanı gelen duyuru ve hatırlatmaları beklemeden çalıştırır. */
export async function runEventJobsAction(eventId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    if (!hasEventRole(user, eventId, ["ORGANIZER"])) throw new ForbiddenError();
    const now = new Date();
    const a = await announcements.dispatchDueAnnouncements(now, eventId);
    const r = await reminders.runReminders(now, eventId);
    const results = await reminders.announceResults(now, eventId);
    refresh();
    const reminded = Object.values(r).reduce((x, y) => x + y, 0);
    return { ok: true, message: `Çalıştırıldı: ${a.announcements} planlı duyuru dağıtıldı, ${reminded} hatırlatma ve ${results} sonuç bildirimi gönderildi.` };
  });
}

// ───────── E-posta şablonları ve gönderim durumu ─────────

export async function saveTemplateAction(scope: string, key: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await mailer.saveTemplate(user, scope, key, { subject: String(fd.get("subject") ?? ""), body: String(fd.get("body") ?? "") }, ip);
    revalidatePath("/panel/sablonlar");
    return { ok: true, message: "Şablon kaydedildi; bundan sonraki e-postalar bu metinle gönderilir." };
  });
}

export async function resetTemplateAction(scope: string, key: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await mailer.resetTemplate(user, scope, key, ip);
    revalidatePath("/panel/sablonlar");
    return { ok: true, message: "Şablon varsayılan metne döndürüldü." };
  });
}

export async function retryOutboxAction(scope: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const n = await mailer.retryOutbox(user, scope, ip);
    revalidatePath("/panel/sablonlar");
    return { ok: true, message: n ? `${n} e-posta yeniden denendi.` : "Yeniden denenecek e-posta yok." };
  });
}
