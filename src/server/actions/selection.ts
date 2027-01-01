"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { type ActionState, runAction } from "@/lib/errors";
import {
  addNote, applySuggestions, decide, inviteNextReserve, respondInvitation, saveScores,
} from "@/server/services/selection";

async function actor() {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return null;
  return user;
}
const expired: ActionState = { ok: false, message: "Oturumunuz sona ermiş. Lütfen tekrar giriş yapın." };
const id = z.string().min(1).max(40);

export async function saveScoresAction(applicationId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const scores: Record<string, number> = {};
    for (const [k, v] of fd.entries()) {
      if (k.startsWith("score:") && typeof v === "string" && v.trim() !== "") scores[k.slice(6)] = Number(v);
    }
    const { ip } = await clientInfo();
    const total = await saveScores(user, id.parse(applicationId), scores, ip);
    const note = String(fd.get("note") ?? "").trim().slice(0, 2000);
    if (note) await addNote(user, applicationId, note);
    revalidatePath(`/panel/basvurular/${applicationId}`);
    return { ok: true, message: `Puanların kaydedildi. Güncel toplam: ${total ?? "—"}` };
  });
}

const decisionSchema = z.object({
  decision: z.enum(["ACCEPT", "WAITLIST", "REJECT"]),
  reason: z.string().trim().max(500).transform((v) => v || undefined).optional(),
});

export async function decideAction(applicationId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const parsed = decisionSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, message: "Geçersiz karar." };
  return runAction(async () => {
    const { ip } = await clientInfo();
    const status = await decide(user, id.parse(applicationId), parsed.data.decision, parsed.data.reason, ip);
    revalidatePath("/panel/secim");
    revalidatePath(`/panel/basvurular/${applicationId}`);
    const label = status === "ACCEPTED" ? "kabul edildi, davet e-postası gönderildi" : status === "WAITLISTED" ? "yedek listeye alındı" : "reddedildi";
    return { ok: true, message: `Başvuru ${label}.` };
  });
}

export async function applySuggestionsAction(eventId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const r = await applySuggestions(user, id.parse(eventId), ip);
    revalidatePath("/panel/secim");
    return { ok: true, message: `${r.accepted} aday kabul edildi, ${r.waitlisted} aday yedek listeye alındı.` };
  });
}

export async function inviteReserveAction(eventId: string, category: "PROGRAMMER" | "DESIGNER", _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await inviteNextReserve(user, id.parse(eventId), z.enum(["PROGRAMMER", "DESIGNER"]).parse(category), ip);
    revalidatePath("/panel/secim");
    return { ok: true, message: "Sıradaki yedek aday davet edildi." };
  });
}

export async function respondInvitationAction(applicationId: string, accept: boolean, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await respondInvitation(user, id.parse(applicationId), accept === true, ip);
    revalidatePath("/panel");
    return { ok: true, message: accept ? "Katılımın onaylandı. Kampta görüşürüz!" : "Davet reddedildi. Yerin yedek adaya geçecek." };
  });
}
