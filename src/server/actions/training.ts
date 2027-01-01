"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { z } from "zod";
import { db } from "@/lib/db";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { appUrl } from "@/lib/email";
import { type ActionState, runAction } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";
import { qrCode } from "@/lib/training-rules";
import { fieldErrors } from "@/lib/validation";
import { parseLocal } from "@/server/services/event-admin";
import * as svc from "@/server/services/training";

const expired: ActionState = { ok: false, message: "Oturumunuz sona ermiş. Lütfen tekrar giriş yapın." };
async function actor() {
  const user = await getCurrentUser();
  return user && !user.mustChangePassword ? user : null;
}
const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) => text(max).transform((v) => v || undefined).optional();
const firstError = (e: z.ZodError) => Object.values(fieldErrors(e)).flat()[0] ?? "Geçersiz bilgi.";
const fresh = (id: string) => revalidatePath(`/panel/egitimler/${id}`);

const trainingSchema = z.object({
  title: text(120).min(3, "Başlık en az 3 karakter olmalı."),
  description: optional(2000),
  location: text(160).min(2, "Konum girin."),
  startsAt: z.string().transform((v, ctx) => {
    const d = parseLocal(v);
    if (!d) ctx.addIssue({ code: "custom", message: "Başlangıç tarihi ve saati geçersiz." });
    return d as Date;
  }),
  plannedMinutes: z.coerce.number().int().min(15, "Süre en az 15 dakika olmalı.").max(600, "Süre en fazla 600 dakika olabilir."),
});

export async function createTrainingAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = trainingSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  let id = "";
  const res = await runAction(async () => {
    const { ip } = await clientInfo();
    id = (await svc.createTraining(user, eventId, p.data, ip)).id;
    return { ok: true };
  });
  if (!res.ok) return res;
  redirect(`/panel/egitimler/${id}`);
}

export async function updateTrainingAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = trainingSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.updateTraining(user, id, p.data, ip);
    fresh(id);
    return { ok: true, message: "Eğitim güncellendi. Zaman veya konum değiştiyse katılımcılara bildirim gönderildi." };
  });
}

export async function deleteTrainingAction(id: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const res = await runAction(async () => {
    const { ip } = await clientInfo();
    await svc.deleteTraining(user, id, ip);
    return { ok: true };
  });
  if (!res.ok) return res;
  redirect("/panel/egitimler");
}

const assignSchema = z.object({
  userId: z.string().min(1, "Kişi seçin.").max(40),
  role: z.enum(["INSTRUCTOR", "ASSISTANT_INSTRUCTOR"]),
  hourlyRate: z.string().trim().transform((v) => (v === "" ? null : Number(v))).refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 100000), "Ücret geçersiz."),
});
export async function assignInstructorAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = assignSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.assignInstructor(user, id, p.data, ip);
    fresh(id);
    return { ok: true, message: "Atama kaydedildi." };
  });
}
export async function unassignInstructorAction(id: string, assignmentId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.unassignInstructor(user, id, assignmentId, ip);
    fresh(id);
    return { ok: true, message: "Atama kaldırıldı." };
  });
}

const materialSchema = z.object({
  kind: z.enum(["NOTE", "SLIDES", "PDF", "CODE", "VIDEO", "LINK"]),
  title: text(120).min(2, "Başlık girin."),
  // Yalnızca https bağlantıları: javascript: gibi şemalarla XSS engellenir.
  url: optional(500).refine((v) => !v || /^https:\/\/[^\s]+$/i.test(v), "Bağlantı https:// ile başlamalı."),
  body: optional(4000),
});
export async function addMaterialAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = materialSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    await svc.addMaterial(user, id, p.data);
    fresh(id);
    return { ok: true, message: "Materyal eklendi." };
  });
}
export async function removeMaterialAction(id: string, materialId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    await svc.removeMaterial(user, id, materialId);
    fresh(id);
    return { ok: true, message: "Materyal silindi." };
  });
}

export async function askQuestionAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = text(1000).min(5, "Soru en az 5 karakter olmalı.").safeParse(fd.get("body"));
  if (!p.success) return { ok: false, message: p.error.issues[0].message };
  return runAction(async () => {
    await enforceRateLimit("question", user.id, 10, 600);
    await svc.askQuestion(user, id, p.data);
    fresh(id);
    return { ok: true, message: "Sorun iletildi." };
  });
}
export async function answerQuestionAction(id: string, questionId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = text(2000).min(2, "Cevap yazın.").safeParse(fd.get("answer"));
  if (!p.success) return { ok: false, message: p.error.issues[0].message };
  return runAction(async () => {
    await svc.answerQuestion(user, id, questionId, p.data);
    fresh(id);
    return { ok: true, message: "Cevap kaydedildi." };
  });
}
export async function rateTrainingAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = z.object({ rating: z.coerce.number().int().min(1, "1-5 arası puan seçin.").max(5), comment: optional(1000) }).safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    await svc.rateTraining(user, id, p.data.rating, p.data.comment);
    fresh(id);
    return { ok: true, message: "Değerlendirmen kaydedildi. Teşekkürler!" };
  });
}

const minutes = z.coerce.number().int().min(0, "Süre negatif olamaz.").max(600, "Süre en fazla 600 dakika olabilir.");
export async function reportDurationAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = minutes.safeParse(fd.get("minutes"));
  if (!p.success) return { ok: false, message: p.error.issues[0].message };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.reportDuration(user, id, p.data, ip);
    fresh(id);
    return { ok: true, message: "Gerçekleşen süre kaydedildi; organizatör onayı bekleniyor." };
  });
}
export async function approveDurationAction(id: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.approveDuration(user, id, ip);
    fresh(id);
    revalidatePath("/panel/hakedis");
    return { ok: true, message: "Süre onaylandı ve hakedişler oluşturuldu." };
  });
}

const rateSchema = z.object({
  userId: text(40).transform((v) => v || null),
  role: z.enum(["INSTRUCTOR", "ASSISTANT_INSTRUCTOR"]),
  hourlyRate: z.coerce.number().min(0, "Ücret negatif olamaz.").max(100000),
});
export async function saveRateAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = rateSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.saveRate(user, eventId, p.data, ip);
    revalidatePath("/panel/hakedis");
    return { ok: true, message: "Tarife kaydedildi. Onaylanmış hakedişler etkilenmez." };
  });
}

export async function advanceEarningAction(earningId: string, to: "APPROVED" | "PAID", _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const target = z.enum(["APPROVED", "PAID"]).parse(to);
  const note = String(fd.get("note") ?? "").trim().slice(0, 300) || undefined;
  const paidRaw = String(fd.get("paidAt") ?? "");
  const paidAt = /^\d{4}-\d{2}-\d{2}$/.test(paidRaw) ? new Date(`${paidRaw}T12:00:00+03:00`) : null;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.advanceEarning(user, earningId, target, note, paidAt, ip);
    revalidatePath("/panel/hakedis");
    return { ok: true, message: target === "PAID" ? "Ödendi olarak işaretlendi." : "Hakediş onaylandı." };
  });
}
export async function adjustEarningAction(earningId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = z.object({ minutes, reason: text(300).min(5, "Düzeltme gerekçesi yazın (en az 5 karakter).") }).safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.adjustEarning(user, earningId, p.data.minutes, p.data.reason, ip);
    revalidatePath("/panel/hakedis");
    return { ok: true, message: "Düzeltme kaydedildi." };
  });
}

export async function markAttendanceAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const status = z.enum(["PRESENT", "LATE", "EXCUSED", "ABSENT"]);
  const entries: { userId: string; status: z.infer<typeof status> }[] = [];
  for (const [k, v] of fd.entries()) {
    if (!k.startsWith("att:") || v === "") continue;
    const s = status.safeParse(v);
    if (s.success) entries.push({ userId: k.slice(4), status: s.data });
  }
  const reason = String(fd.get("reason") ?? "").trim().slice(0, 300) || undefined;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const n = await svc.markAttendance(user, id, entries, reason, ip);
    fresh(id);
    return { ok: true, message: n ? `${n} yoklama kaydı güncellendi.` : "Değişiklik yok." };
  });
}

export async function openQrAction(id: string, mins: number, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.openQr(user, id, z.number().int().min(0).max(180).parse(mins), ip);
    fresh(id);
    return { ok: true, message: mins > 0 ? `QR yoklama ${mins} dakika açık.` : "QR yoklama kapatıldı." };
  });
}

/**
 * QR ekranı için güncel kod (her ~10 sn'de bir istemci tarafından çağrılır).
 * Gizli anahtar sunucudan çıkmaz; yalnızca o anki kısa ömürlü kodun görseli döner.
 */
export async function currentQrAction(id: string): Promise<{ ok: boolean; svg?: string; openUntil?: string; message?: string }> {
  const user = await actor();
  if (!user) return { ok: false, message: "Oturum sona ermiş." };
  const t = await db.training.findUnique({ where: { id }, select: { id: true, eventId: true, qrSecret: true, qrOpenUntil: true } });
  if (!t) return { ok: false, message: "Eğitim bulunamadı." };
  const a = await svc.trainingAccess(user, t);
  if (!a.organizer && !a.trainer) return { ok: false, message: "Yetkiniz yok." };
  if (!t.qrOpenUntil || t.qrOpenUntil < new Date()) return { ok: false, message: "QR yoklama kapalı." };
  const url = appUrl(`/yoklama/${t.id}?k=${qrCode(t.qrSecret, t.id)}`);
  const svg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });
  return { ok: true, svg, openUntil: t.qrOpenUntil.toISOString() };
}

export async function checkInAction(id: string, code: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    await enforceRateLimit("qr-checkin", user.id, 12, 60);
    const { ip } = await clientInfo();
    const status = await svc.checkInWithQr(user, id, z.string().min(10).max(40).parse(code), ip);
    return { ok: true, message: status === "LATE" ? "Yoklaman alındı (geç katılım)." : "Yoklaman alındı. İyi eğitimler!" };
  });
}
