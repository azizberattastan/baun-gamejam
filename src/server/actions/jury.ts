"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { type ActionState, runAction } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";
import { fieldErrors } from "@/lib/validation";
import { parseLocal } from "@/server/services/event-admin";
import * as svc from "@/server/services/jury";

const expired: ActionState = { ok: false, message: "Oturumunuz sona ermiş. Lütfen tekrar giriş yapın." };
async function actor() {
  const user = await getCurrentUser();
  return user && !user.mustChangePassword ? user : null;
}
const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) => text(max).transform((v) => v || undefined).optional();
const firstError = (e: z.ZodError) => Object.values(fieldErrors(e)).flat()[0] ?? "Geçersiz bilgi.";
const at = (fd: FormData, name: string, i: number) => String(fd.getAll(name)[i] ?? "");

function refresh(message: string): ActionState {
  revalidatePath("/panel/sonuclar");
  revalidatePath("/panel/juri", "layout");
  revalidatePath("/", "layout"); // sonuç ve oyun sayfaları
  return { ok: true, message };
}

// ───────── Yapılandırma ─────────

const criterionSchema = z.object({
  id: optional(40),
  name: text(80).min(2, "Kriter adı en az 2 karakter olmalı."),
  description: optional(200),
  weight: z.coerce.number({ message: "Ağırlık sayı olmalı." }).min(0).max(100),
  minScore: z.coerce.number({ message: "En düşük puan sayı olmalı." }).int("Puan aralığı tam sayı olmalı."),
  maxScore: z.coerce.number({ message: "En yüksek puan sayı olmalı." }).int("Puan aralığı tam sayı olmalı."),
  remove: z.boolean(),
});

export async function saveJuryCriteriaAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const items: svc.JuryCriterionInput[] = [];
  const removed = fd.getAll("remove").map(String);
  for (let i = 0; i < fd.getAll("name").length; i++) {
    const id = at(fd, "id", i);
    if (!at(fd, "name", i).trim() && !id) continue; // boş bırakılan "yeni kriter" satırı
    const p = criterionSchema.safeParse({
      id, name: at(fd, "name", i), description: at(fd, "description", i), weight: at(fd, "weight", i),
      minScore: at(fd, "minScore", i), maxScore: at(fd, "maxScore", i), remove: !!id && removed.includes(id),
    });
    if (!p.success) return { ok: false, message: firstError(p.error) };
    items.push(p.data);
  }
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.saveJuryCriteria(user, eventId, items, ip);
    return refresh("Jüri kriterleri kaydedildi.");
  });
}

const categorySchema = z.object({
  id: optional(40),
  name: text(80).min(2, "Ödül adı en az 2 karakter olmalı."),
  description: optional(200),
  kind: z.enum(["RANKING", "CRITERION", "PUBLIC_VOTE", "SPECIAL"]),
  criterionId: text(40).transform((v) => v || null),
  places: z.coerce.number().int().min(1).max(10).catch(1),
  remove: z.boolean(),
});

export async function saveAwardCategoriesAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const items: svc.AwardCategoryInput[] = [];
  const removed = fd.getAll("remove").map(String);
  for (let i = 0; i < fd.getAll("name").length; i++) {
    const id = at(fd, "id", i);
    if (!at(fd, "name", i).trim() && !id) continue;
    const p = categorySchema.safeParse({
      id, name: at(fd, "name", i), description: at(fd, "description", i), kind: at(fd, "kind", i), criterionId: at(fd, "criterionId", i),
      places: at(fd, "places", i) || "1", remove: !!id && removed.includes(id),
    });
    if (!p.success) return { ok: false, message: firstError(p.error) };
    items.push(p.data);
  }
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.saveAwardCategories(user, eventId, items, ip);
    return refresh("Ödül kategorileri kaydedildi.");
  });
}

export async function saveVoteWindowAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const start = parseLocal(String(fd.get("voteStartsAt") ?? ""));
    const end = parseLocal(String(fd.get("voteEndsAt") ?? ""));
    await svc.saveVoteWindow(user, eventId, start, end, ip);
    return refresh(start ? "Oylama tarihleri kaydedildi." : "Halk oylaması kapatıldı.");
  });
}

// ───────── Değerlendirme ─────────

/** Formdaki `score_<kriterId>` alanları → { kriterId: puan }. Boş alan "henüz puanlanmadı" demektir. */
function readScores(fd: FormData): Record<string, number> | null {
  const scores: Record<string, number> = {};
  for (const [key, value] of fd.entries()) {
    if (!key.startsWith("score_")) continue;
    const raw = String(value).trim();
    if (raw === "") continue;
    if (!/^\d{1,3}$/.test(raw)) return null;
    scores[key.slice(6, 46)] = Number(raw);
  }
  return scores;
}

export async function saveEvaluationAction(gameId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const scores = readScores(fd);
  if (!scores) return { ok: false, message: "Puanlar tam sayı olmalı." };
  const p = z.object({ feedback: optional(3000), privateNote: optional(2000) }).safeParse({ feedback: fd.get("feedback") ?? "", privateNote: fd.get("privateNote") ?? "" });
  if (!p.success) return { ok: false, message: firstError(p.error) };
  const submit = fd.get("intent") === "submit";
  return runAction(async () => {
    const { ip } = await clientInfo();
    const { total } = await svc.saveEvaluation(user, gameId, { scores, ...p.data }, submit, ip);
    revalidatePath("/panel/juri", "layout");
    revalidatePath("/panel/sonuclar");
    return { ok: true, message: submit ? `Değerlendirme onaylandı ve kilitlendi (puan: ${total}).` : `Taslak kaydedildi (şu anki puan: ${total}).` };
  });
}

export async function reopenEvaluationAction(evaluationId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = text(300).min(5, "Yeniden açma gerekçesi yazın (en az 5 karakter).").safeParse(fd.get("reason") ?? "");
  if (!p.success) return { ok: false, message: p.error.issues[0].message };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.reopenEvaluation(user, evaluationId, p.data, ip);
    return refresh("Değerlendirme yeniden açıldı; jüri üyesine bildirildi.");
  });
}

export async function remindJurorsAction(eventId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const n = await svc.remindJurors(user, eventId, ip);
    return { ok: true, message: n ? `${n} jüri üyesine hatırlatma gönderildi.` : "Eksik değerlendirme yok." };
  });
}

// ───────── Sonuçlar ─────────

export async function finalizeResultsAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const note = optional(300).parse(fd.get("note") ?? "");
  return runAction(async () => {
    const { ip } = await clientInfo();
    const r = await svc.finalizeResults(user, eventId, { allowIncomplete: fd.get("allowIncomplete") === "on", note }, ip);
    return refresh(`Sonuçlar kesinleştirildi: ${r.games} oyun sıralandı, ${r.awards} ödül belirlendi.`);
  });
}

export async function unfinalizeResultsAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = text(300).min(5, "Geri alma gerekçesi yazın (en az 5 karakter).").safeParse(fd.get("reason") ?? "");
  if (!p.success) return { ok: false, message: p.error.issues[0].message };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.unfinalizeResults(user, eventId, p.data, ip);
    return refresh("Kesinleştirme geri alındı; değerlendirmeler yeniden düzenlenebilir.");
  });
}

export async function setSpecialAwardAction(categoryId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = z.object({ gameId: text(40).transform((v) => v || null), note: optional(300) }).safeParse({ gameId: fd.get("gameId") ?? "", note: fd.get("note") ?? "" });
  if (!p.success) return { ok: false, message: firstError(p.error) };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.setSpecialAward(user, categoryId, p.data.gameId, p.data.note, ip);
    return refresh(p.data.gameId ? "Özel ödül verildi." : "Özel ödül kaldırıldı.");
  });
}

// ───────── Halk oylaması ─────────

export async function castVoteAction(gameId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return { ok: false, message: "Oy kullanmak için giriş yapın." };
  return runAction(async () => {
    await enforceRateLimit("vote", user.id, 20, 300);
    const { ip } = await clientInfo();
    await svc.castVote(user, gameId, ip);
    revalidatePath("/oyunlar", "layout");
    return { ok: true, message: "Oy verdin. Oylama bitene kadar değiştirebilirsin." };
  });
}

export async function retractVoteAction(eventId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.retractVote(user, eventId, ip);
    revalidatePath("/oyunlar", "layout");
    return { ok: true, message: "Oy geri alındı." };
  });
}

/** Listeden seçilen onaylı değerlendirmeyi yeniden açar (kimlik formdan gelir; yetki serviste denetlenir). */
export async function reopenSelectedEvaluationAction(prev: ActionState, fd: FormData): Promise<ActionState> {
  const id = text(40).min(1, "Yeniden açılacak değerlendirmeyi seçin.").safeParse(fd.get("evaluationId") ?? "");
  if (!id.success) return { ok: false, message: id.error.issues[0].message };
  return reopenEvaluationAction(id.data, prev, fd);
}
