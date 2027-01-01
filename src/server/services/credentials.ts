import "server-only";
import type { AuthTokenType } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { hashPassword } from "@/lib/auth/password";
import { randomToken, sha256 } from "@/lib/crypto";

/**
 * Tek kullanımlık, süreli kimlik bilgileri: e-posta doğrulama, şifre sıfırlama ve hesap aktivasyonu.
 * Veritabanında yalnızca bağlantıdaki anahtarın SHA-256 özeti tutulur; ham anahtar yalnızca e-postadadır.
 */

/** Yeni bağlantı üretir; aynı türden eski, kullanılmamış bağlantılar geçersiz kılınır. */
export async function issueToken(userId: string, type: AuthTokenType, ttlMs: number) {
  await db.authToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: new Date() } });
  const token = randomToken();
  await db.authToken.create({ data: { userId, type, tokenHash: sha256(token), expiresAt: new Date(Date.now() + ttlMs) } });
  return token;
}

/**
 * Bağlantıyı tüketir (kabul testi 05 — geçici kimlik bilgisi yeniden kullanılamaz).
 * Koşullu güncelleme ("kullanılmamışsa kullanıldı yap") sayesinde aynı bağlantıyla eş zamanlı iki
 * istek gelse bile yalnızca biri başarılı olur. Yanlış tür, süresi dolmuş ya da kullanılmış bağlantı → null.
 */
export async function consumeToken(token: string, type: AuthTokenType, now = new Date()) {
  if (token.length < 20 || token.length > 100) return null;
  const row = await db.authToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.type !== type || row.usedAt || row.expiresAt < now) return null;
  const res = await db.authToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
  return res.count === 1 ? row : null;
}

/**
 * Şifre sıfırlama ya da aktivasyon bağlantısıyla yeni şifre belirler. Bağlantı tüketilir, kullanıcının
 * TÜM oturumları kapatılır (ele geçirilmiş oturum varsa düşer) ve "şifre değiştirmeli" işareti kalkar.
 * Pasif hesabın bağlantısı işlem yapmaz.
 */
export async function setPasswordWithToken(token: string, password: string, ip: string): Promise<boolean> {
  const row = (await consumeToken(token, "PASSWORD_RESET")) ?? (await consumeToken(token, "ACTIVATION"));
  if (!row) return false;
  const user = await db.user.findUnique({ where: { id: row.userId }, select: { isActive: true } });
  if (!user?.isActive) return false;
  await db.user.update({
    where: { id: row.userId },
    data: {
      passwordHash: await hashPassword(password), mustChangePassword: false,
      // Aktivasyon bağlantısı e-postaya gittiği için adres de doğrulanmış sayılır.
      ...(row.type === "ACTIVATION" ? { emailVerifiedAt: new Date() } : {}),
    },
  });
  await db.session.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit({ actorId: row.userId, action: row.type === "ACTIVATION" ? "auth.activate" : "auth.password_reset", entity: "User", entityId: row.userId, ip });
  return true;
}

/** E-posta doğrulama bağlantısını tüketir ve adresi doğrulanmış işaretler. */
export async function verifyEmailWithToken(token: string, ip: string): Promise<boolean> {
  const row = await consumeToken(token, "EMAIL_VERIFY");
  if (!row) return false;
  await db.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: new Date() } });
  await audit({ actorId: row.userId, action: "auth.email_verified", entity: "User", entityId: row.userId, ip });
  return true;
}
