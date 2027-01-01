"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import type { CertificateKindKey } from "@/lib/certificate-rules";
import { type ActionState, runAction } from "@/lib/errors";
import * as svc from "@/server/services/certificates";

const expired: ActionState = { ok: false, message: "Oturumunuz sona ermiş. Lütfen tekrar giriş yapın." };
async function actor() {
  const user = await getCurrentUser();
  return user && !user.mustChangePassword ? user : null;
}
const kindSchema = z.enum(["PARTICIPANT", "INSTRUCTOR", "ASSISTANT_INSTRUCTOR", "JURY", "AWARD"]);
const str = (fd: FormData, name: string, max: number) => String(fd.get(name) ?? "").trim().slice(0, max);
/** Boş alan null, sayı olmayan değer NaN olur (doğrulama kuralı reddeder). */
const num = (v: string) => (v === "" ? null : Number(v));

export async function saveCertificateTemplateAction(eventId: string, kind: CertificateKindKey, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.saveCertificateTemplate(user, eventId, kindSchema.parse(kind), {
      enabled: fd.get("enabled") === "on", autoIssue: fd.get("autoIssue") === "on", requireSubmission: fd.get("requireSubmission") === "on",
      title: str(fd, "title", 200), body: str(fd, "body", 2000), design: fd.get("design") === "classic" ? "classic" : "arcade",
      signer1Name: str(fd, "signer1Name", 200) || null, signer1Title: str(fd, "signer1Title", 200) || null,
      signer2Name: str(fd, "signer2Name", 200) || null, signer2Title: str(fd, "signer2Title", 200) || null,
      minAttendance: num(str(fd, "minAttendance", 10)), minCount: num(str(fd, "minCount", 10)) ?? 1,
    }, ip);
    revalidatePath("/panel/belgeler");
    return { ok: true, message: "Şablon kaydedildi. Daha önce verilmiş belgeler değişmez." };
  });
}

export async function issueEligibleAction(eventId: string, kind: CertificateKindKey, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const n = await svc.issueEligible(user, eventId, kindSchema.parse(kind), ip);
    revalidatePath("/panel/belgeler");
    return { ok: true, message: n ? `${n} belge verildi; sahiplerine bildirildi.` : "Belge bekleyen uygun kişi yok." };
  });
}

export async function issueOneAction(eventId: string, kind: CertificateKindKey, userId: string, refKey: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const c = await svc.issueOne(user, eventId, kindSchema.parse(kind), userId, refKey, str(fd, "note", 300) || undefined, ip);
    revalidatePath("/panel/belgeler");
    return { ok: true, message: `Belge verildi: ${c.number}` };
  });
}

export async function revokeCertificateAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.revokeCertificate(user, id, str(fd, "reason", 300), ip);
    revalidatePath("/panel/belgeler");
    return { ok: true, message: "Belge iptal edildi; doğrulamada artık geçersiz görünür." };
  });
}
