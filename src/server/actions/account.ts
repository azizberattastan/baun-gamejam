"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, clientInfo, getCurrentUser, revokeAllSessions } from "@/lib/auth/session";
import { profileSchema } from "@/lib/account-rules";
import { type ActionState, runAction } from "@/lib/errors";
import { fieldErrors } from "@/lib/validation";
import { enforceRateLimit } from "@/lib/rate-limit";
import { audit } from "@/lib/audit";
import * as svc from "@/server/services/account";
import * as sys from "@/server/services/system";

const expired: ActionState = { ok: false, message: "Oturumunuz sona ermiş. Lütfen tekrar giriş yapın." };
const str = (fd: FormData, name: string, max: number) => String(fd.get(name) ?? "").trim().slice(0, max);

// ─────────────────────────── Kendi hesabım ───────────────────────────

export async function updateProfileAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return expired;
  const parsed = profileSchema.safeParse({
    firstName: str(fd, "firstName", 80), lastName: str(fd, "lastName", 80), phone: str(fd, "phone", 30),
    bio: str(fd, "bio", 400), github: str(fd, "github", 200), portfolio: str(fd, "portfolio", 300),
  });
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrors(parsed.error), message: "Lütfen işaretli alanları düzelt." };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await enforceRateLimit("profile", user.id, 20, 600);
    await svc.updateProfile(user, parsed.data, ip);
    revalidatePath("/panel", "layout");
    return { ok: true, message: "Profilin güncellendi." };
  });
}

export async function revokeSessionAction(ref: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.revokeSession(user, ref, ip);
    revalidatePath("/panel/hesap");
    return { ok: true, message: "Oturum kapatıldı." };
  });
}

export async function revokeOtherSessionsAction(_: ActionState, __: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    await revokeAllSessions(user.id, token);
    await audit({ actorId: user.id, action: "auth.sessions_revoke_others", entity: "User", entityId: user.id, ip });
    revalidatePath("/panel/hesap");
    return { ok: true, message: "Diğer cihazlardaki oturumlar kapatıldı." };
  });
}

export async function deleteAccountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return expired;
  if (str(fd, "confirm", 20).toLocaleUpperCase("tr-TR") !== "SİL") return { ok: false, message: "Onaylamak için kutuya SİL yaz." };
  const res = await runAction(async () => {
    const { ip } = await clientInfo();
    await enforceRateLimit("account-delete", user.id, 5, 900);
    await svc.deleteOwnAccount(user, String(fd.get("password") ?? ""), ip);
    (await cookies()).delete(SESSION_COOKIE);
    return { ok: true };
  });
  if (!res.ok) return res;
  redirect("/giris?notice=silindi");
}

// ─────────────────────────── Sistem yöneticisi: kullanıcılar ───────────────────────────

export async function setUserActiveAction(userId: string, active: boolean, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.setUserActive(user, userId, active, str(fd, "reason", 300), ip);
    revalidatePath("/panel/kullanicilar");
    return { ok: true, message: active ? "Hesap etkinleştirildi." : "Hesap pasifleştirildi; açık oturumları kapatıldı." };
  });
}

export async function setSystemAdminAction(userId: string, value: boolean, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.setSystemAdmin(user, userId, value, ip);
    revalidatePath("/panel/kullanicilar");
    return { ok: true, message: value ? "Yöneticilik verildi." : "Yöneticilik kaldırıldı." };
  });
}

export async function adminRevokeSessionsAction(userId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const n = await svc.adminRevokeSessions(user, userId, ip);
    revalidatePath("/panel/kullanicilar");
    return { ok: true, message: n ? `${n} oturum kapatıldı.` : "Açık oturum yoktu." };
  });
}

export async function adminVerifyEmailAction(userId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.adminVerifyEmail(user, userId, ip);
    revalidatePath("/panel/kullanicilar");
    return { ok: true, message: "E-posta doğrulanmış olarak işaretlendi." };
  });
}

export async function adminAnonymizeAction(userId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.adminAnonymize(user, userId, ip);
    revalidatePath("/panel/kullanicilar");
    return { ok: true, message: "Kişisel veriler silindi." };
  });
}

// ─────────────────────────── Sistem ayarları ───────────────────────────

export async function addFacultyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await sys.addFaculty(user, str(fd, "name", 200), ip);
    revalidatePath("/panel/sistem");
    return { ok: true, message: "Fakülte eklendi." };
  });
}

export async function addDepartmentAction(facultyId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await sys.addDepartment(user, facultyId, str(fd, "name", 200), ip);
    revalidatePath("/panel/sistem");
    return { ok: true, message: "Bölüm eklendi." };
  });
}

export async function updateFacultyAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await sys.updateFaculty(user, id, { name: str(fd, "name", 200), isActive: fd.get("isActive") === "on" }, ip);
    revalidatePath("/panel/sistem");
    return { ok: true, message: "Kaydedildi." };
  });
}

export async function updateDepartmentAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await sys.updateDepartment(user, id, { name: str(fd, "name", 200), isActive: fd.get("isActive") === "on" }, ip);
    revalidatePath("/panel/sistem");
    return { ok: true, message: "Kaydedildi." };
  });
}

export async function deleteFacultyAction(id: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await sys.deleteFaculty(user, id, ip);
    revalidatePath("/panel/sistem");
    return { ok: true, message: "Silindi." };
  });
}

export async function deleteDepartmentAction(id: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await sys.deleteDepartment(user, id, ip);
    revalidatePath("/panel/sistem");
    return { ok: true, message: "Silindi." };
  });
}

export async function saveRetentionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await sys.saveRetention(user, Object.fromEntries(fd), ip);
    revalidatePath("/panel/sistem");
    return { ok: true, message: "Saklama süreleri kaydedildi." };
  });
}

export async function runRetentionAction(_: ActionState, __: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const r = await sys.runRetentionNow(user, ip);
    revalidatePath("/panel/sistem");
    const total = Object.values(r).reduce((a, b) => a + b, 0);
    return { ok: true, message: total ? `Temizlik tamamlandı: ${r.transcripts} transkript, ${r.emails} e-posta, ${r.loginAttempts} giriş denemesi, ${r.sessions} oturum, ${r.auditLogs} denetim kaydı silindi.` : "Süresi dolmuş veri yok." };
  });
}
