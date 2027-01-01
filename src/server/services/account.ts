import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { allowedEmailDomains } from "@/lib/env";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import type { CurrentUser } from "@/lib/auth/session";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { randomToken, sha256 } from "@/lib/crypto";
import { deleteMediaFiles, deletePrivateFile } from "@/lib/files";
import { anonymizedIdentity, deletionBlockers, describeUserAgent, type ProfileInput } from "@/lib/account-rules";

/**
 * Hesap ve kullanıcı yönetimi.
 *  - Herkes yalnızca KENDİ profilini, oturumlarını ve hesabını yönetir (kimlik her zaman oturumdan gelir).
 *  - Başkasının hesabı üzerindeki işlemler yalnızca sistem yöneticisine açıktır ve denetim kaydına yazılır.
 */

function assertAdmin(user: CurrentUser) {
  if (!user.isSystemAdmin) throw new ForbiddenError();
}

// ─────────────────────────── Profil ───────────────────────────

export const getProfile = (userId: string) =>
  db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { firstName: true, lastName: true, email: true, phone: true, studentNo: true, bio: true, github: true, portfolio: true, createdAt: true, emailVerifiedAt: true },
  });

export async function updateProfile(user: CurrentUser, input: ProfileInput, ip: string) {
  await db.user.update({ where: { id: user.id }, data: input });
  // Denetim kaydına yalnızca hangi alanların değiştiği yazılır; değerler (telefon vb.) yazılmaz.
  const changed = (["firstName", "lastName", "phone"] as const).filter((k) => (user[k] ?? null) !== input[k]);
  await audit({ actorId: user.id, action: "user.profile_update", entity: "User", entityId: user.id, ip, meta: { changed } });
}

// ─────────────────────────── Oturumlar ───────────────────────────

/** Kullanıcının açık oturumları. Oturum kimliği (anahtar özeti) istemciye verilmez; kısa bir gösterim kimliği üretilir. */
export async function listSessions(userId: string, currentToken: string | undefined) {
  const currentId = currentToken ? sha256(currentToken) : null;
  const rows = await db.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    select: { id: true, ip: true, userAgent: true, createdAt: true, expiresAt: true },
  });
  return rows.map((s) => ({ ref: sha256(s.id).slice(0, 24), device: describeUserAgent(s.userAgent), ip: s.ip, createdAt: s.createdAt, expiresAt: s.expiresAt, current: s.id === currentId }));
}

/** Kendi oturumlarından birini kapatır. `ref`, listSessions'ın verdiği gösterim kimliğidir. */
export async function revokeSession(user: CurrentUser, ref: string, ip: string) {
  const rows = await db.session.findMany({ where: { userId: user.id, revokedAt: null }, select: { id: true } });
  const target = rows.find((s) => sha256(s.id).slice(0, 24) === ref);
  if (!target) throw new NotFoundError("Oturum bulunamadı.");
  await db.session.updateMany({ where: { id: target.id, userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit({ actorId: user.id, action: "auth.session_revoke", entity: "User", entityId: user.id, ip });
}

// ─────────────────────────── Hesap silme (kişisel verinin silinmesi) ───────────────────────────

export async function deletionStatus(userId: string) {
  const [user, roles, unpaid] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { isSystemAdmin: true } }),
    db.eventMember.findMany({ where: { userId, event: { status: "PUBLISHED" } }, select: { role: true, event: { select: { name: true } } } }),
    db.earning.count({ where: { userId, status: { in: ["PENDING", "APPROVED"] } } }),
  ]);
  return deletionBlockers({ isSystemAdmin: user.isSystemAdmin, activeRoles: roles.map((r) => ({ eventName: r.event.name, role: r.role })), unpaidEarnings: unpaid });
}

/**
 * Kişisel veriyi siler; kullanıcı satırı ilişkisel bütünlük için kalır ama kişiyle ilişkilendirilemez hale gelir.
 * Silinenler: ad, e-posta, telefon, öğrenci no, profil, şifre, oturumlar, bildirimler, başvurulardaki kişisel
 * alanlar ve serbest metinler, transkript dosyaları, organizatör notları, paylaşılan fotoğraf/videolar,
 * yorumlar, beğeniler, etiketler ve bu adrese gönderilmiş e-postalar.
 * Kalanlar (adı gösterilmeden): puanlar, takım/oyun kayıtları, hakediş ve verilmiş belgeler (resmî kayıt).
 */
async function anonymize(userId: string, actorId: string, ip: string, self: boolean) {
  const target = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true, anonymizedAt: true } });
  if (!target) throw new NotFoundError("Kullanıcı bulunamadı.");
  if (target.anonymizedAt) throw new AppError("Bu hesabın verileri zaten silinmiş.");

  const ident = anonymizedIdentity(userId);
  const [transcripts, posts] = await Promise.all([
    db.storedFile.findMany({ where: { ownerId: userId, kind: "transcript", purgedAt: null }, select: { id: true, storedName: true } }),
    db.mediaPost.findMany({ where: { authorId: userId }, select: { id: true, fileId: true, file: { select: { storedName: true } } } }),
  ]);
  const apps = await db.application.findMany({ where: { userId }, select: { id: true } });
  const unusable = await hashPassword(randomToken());

  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        ...ident, phone: null, studentNo: null, bio: null, github: null, portfolio: null, passwordHash: unusable,
        isActive: false, isSystemAdmin: false, mustChangePassword: false, anonymizedAt: new Date(), deactivatedAt: new Date(),
        deactivationReason: self ? "Hesap sahibi verilerini sildi" : "Veriler yönetici tarafından silindi",
      },
    });
    await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.authToken.deleteMany({ where: { userId } });
    await tx.notification.deleteMany({ where: { userId } });
    for (const a of apps) {
      await tx.application.update({
        where: { id: a.id },
        data: { fullName: "Silinmiş Kullanıcı", studentNo: `silindi-${a.id}`, phone: "", email: ident.email, github: null, portfolio: null, experience: null, technologies: null, motivation: null },
      });
    }
    await tx.applicationNote.deleteMany({ where: { applicationId: { in: apps.map((a) => a.id) } } });
    await tx.storedFile.updateMany({ where: { id: { in: transcripts.map((f) => f.id) } }, data: { purgedAt: new Date(), originalName: "silindi.pdf" } });
    await tx.mediaComment.deleteMany({ where: { authorId: userId } });
    await tx.mediaLike.deleteMany({ where: { userId } });
    await tx.mediaTag.deleteMany({ where: { userId } });
    await tx.mediaPost.deleteMany({ where: { authorId: userId } });
    await tx.storedFile.deleteMany({ where: { id: { in: posts.map((p) => p.fileId) } } });
    await tx.emailOutbox.deleteMany({ where: { to: target.email } });
    await tx.loginAttempt.deleteMany({ where: { email: target.email } });
    await audit({ actorId, action: "user.anonymize", entity: "User", entityId: userId, ip, meta: { self, applications: apps.length, transcripts: transcripts.length, media: posts.length } }, tx);
  });
  // Dosyalar veritabanı işlemi tamamlandıktan sonra diskten silinir.
  await Promise.all([...transcripts.map((f) => deletePrivateFile(f.storedName)), ...posts.map((p) => deleteMediaFiles(p.file.storedName))]);
}

/** Kullanıcının kendi hesabını silmesi: şifre yeniden doğrulanır, engel varsa açıklanır. */
export async function deleteOwnAccount(user: CurrentUser, password: string, ip: string) {
  const row = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
  if (!(await verifyPassword(password, row.passwordHash))) throw new AppError("Şifre hatalı.");
  const blockers = await deletionStatus(user.id);
  if (blockers.length) throw new AppError(blockers[0]);
  await anonymize(user.id, user.id, ip, true);
}

// ─────────────────────────── Sistem yöneticisi: kullanıcı yönetimi ───────────────────────────

export type UserFilter = { q?: string; status?: "active" | "passive" | "admin" | "unverified" | "deleted"; page?: number };
export const USERS_PAGE = 20;

export async function listUsers(admin: CurrentUser, filter: UserFilter) {
  assertAdmin(admin);
  const q = filter.q?.trim().slice(0, 80);
  const where: Prisma.UserWhereInput = {
    ...(filter.status === "deleted" ? { anonymizedAt: { not: null } } : { anonymizedAt: null }),
    ...(filter.status === "active" ? { isActive: true } : {}),
    ...(filter.status === "passive" ? { isActive: false } : {}),
    ...(filter.status === "admin" ? { isSystemAdmin: true } : {}),
    ...(filter.status === "unverified" ? { emailVerifiedAt: null } : {}),
    ...(q
      ? {
          OR: [
            { email: { contains: q.toLowerCase() } },
            { studentNo: { contains: q } },
            ...q.split(/\s+/).slice(0, 3).flatMap((w) => [{ firstName: { contains: w, mode: "insensitive" as const } }, { lastName: { contains: w, mode: "insensitive" as const } }]),
          ],
        }
      : {}),
  };
  const page = Math.max(1, Math.floor(filter.page ?? 1));
  const [total, rows, counts] = await Promise.all([
    db.user.count({ where }),
    db.user.findMany({
      where, orderBy: [{ isSystemAdmin: "desc" }, { createdAt: "desc" }], skip: (page - 1) * USERS_PAGE, take: USERS_PAGE,
      select: {
        id: true, email: true, firstName: true, lastName: true, studentNo: true, isSystemAdmin: true, isActive: true, isDemo: true, emailVerifiedAt: true,
        mustChangePassword: true, createdAt: true, deactivatedAt: true, deactivationReason: true, anonymizedAt: true,
        memberships: { select: { role: true, event: { select: { name: true } } } },
        _count: { select: { sessions: { where: { revokedAt: null, expiresAt: { gt: new Date() } } }, applications: true } },
      },
    }),
    db.user.groupBy({ by: ["isActive"], where: { anonymizedAt: null }, _count: true }),
  ]);
  return {
    total, page, pages: Math.max(1, Math.ceil(total / USERS_PAGE)), rows,
    summary: { active: counts.find((c) => c.isActive)?._count ?? 0, passive: counts.find((c) => !c.isActive)?._count ?? 0 },
  };
}

async function loadTarget(userId: string) {
  const t = await db.user.findUnique({ where: { id: userId }, select: { id: true, isSystemAdmin: true, isActive: true, anonymizedAt: true } });
  if (!t) throw new NotFoundError("Kullanıcı bulunamadı.");
  if (t.anonymizedAt) throw new AppError("Verileri silinmiş hesap üzerinde işlem yapılamaz.");
  return t;
}

/** Sistemde her zaman en az bir etkin yönetici kalmalıdır. */
async function assertAnotherAdminExists(exceptId: string) {
  const others = await db.user.count({ where: { isSystemAdmin: true, isActive: true, id: { not: exceptId } } });
  if (others === 0) throw new AppError("Sistemde en az bir etkin yönetici kalmalı.");
}

/** Hesabı pasifleştirir (oturumları anında kapanır) ya da yeniden etkinleştirir. */
export async function setUserActive(admin: CurrentUser, userId: string, active: boolean, reason: string, ip: string) {
  assertAdmin(admin);
  const t = await loadTarget(userId);
  if (!active) {
    if (t.id === admin.id) throw new AppError("Kendi hesabını pasifleştiremezsin.");
    if (reason.trim().length < 5) throw new AppError("Pasifleştirme gerekçesi yaz (en az 5 karakter).");
    if (t.isSystemAdmin) await assertAnotherAdminExists(t.id);
  }
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: active ? { isActive: true, deactivatedAt: null, deactivationReason: null } : { isActive: false, deactivatedAt: new Date(), deactivationReason: reason.trim().slice(0, 300) },
    });
    if (!active) await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit({ actorId: admin.id, action: active ? "user.activate" : "user.deactivate", entity: "User", entityId: userId, ip, meta: active ? undefined : { reason: reason.trim().slice(0, 300) } }, tx);
  });
}

export async function setSystemAdmin(admin: CurrentUser, userId: string, value: boolean, ip: string) {
  assertAdmin(admin);
  const t = await loadTarget(userId);
  if (t.isSystemAdmin === value) return;
  if (!value) {
    if (t.id === admin.id) throw new AppError("Kendi yöneticilik yetkini kaldıramazsın.");
    await assertAnotherAdminExists(t.id);
  } else if (!t.isActive) throw new AppError("Pasif hesaba yöneticilik verilemez.");
  await db.user.update({ where: { id: userId }, data: { isSystemAdmin: value } });
  // Yetki değişince eski oturumlar geçerli kalmasın.
  if (!value) await db.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit({ actorId: admin.id, action: value ? "user.grant_admin" : "user.revoke_admin", entity: "User", entityId: userId, ip });
}

/**
 * E-postayı yönetici eliyle doğrulanmış sayar. E-posta gönderimi çalışmadığında (SMTP ayarlı değilken)
 * ya da doğrulama e-postası kişiye ulaşmadığında kullanılır; işlem denetim kaydına yazılır.
 * Üniversite alan adı şartı burada da geçerlidir: yönetici, izinli olmayan bir adresi doğrulayamaz.
 */
export async function adminVerifyEmail(admin: CurrentUser, userId: string, ip: string) {
  assertAdmin(admin);
  await loadTarget(userId);
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, emailVerifiedAt: true } });
  if (u.emailVerifiedAt) throw new AppError("Bu hesabın e-postası zaten doğrulanmış.");
  if (!allowedEmailDomains.includes(u.email.split("@")[1] ?? "")) throw new AppError("Bu adres izinli üniversite alan adlarından değil; doğrulanamaz.");
  await db.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
  await db.authToken.updateMany({ where: { userId, type: "EMAIL_VERIFY", usedAt: null }, data: { usedAt: new Date() } });
  await audit({ actorId: admin.id, action: "user.verify_email_manual", entity: "User", entityId: userId, ip });
}

export async function adminRevokeSessions(admin: CurrentUser, userId: string, ip: string) {
  assertAdmin(admin);
  await loadTarget(userId);
  const r = await db.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit({ actorId: admin.id, action: "user.sessions_revoke", entity: "User", entityId: userId, ip, meta: { count: r.count } });
  return r.count;
}

/** Yöneticinin bir kullanıcının kişisel verisini silmesi (ör. yazılı silme talebi üzerine). */
export async function adminAnonymize(admin: CurrentUser, userId: string, ip: string) {
  assertAdmin(admin);
  if (userId === admin.id) throw new AppError("Kendi hesabını buradan silemezsin.");
  const blockers = await deletionStatus(userId);
  if (blockers.length) throw new AppError(blockers[0].replace(/görevin var/, "görevi var").replace(/silebilirsin/g, "silinebilir").replace(/kaydın var/, "kaydı var").replace("seni etkinlikten", "kişiyi etkinlikten"));
  await anonymize(userId, admin.id, ip, false);
}
