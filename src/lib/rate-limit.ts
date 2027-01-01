import "server-only";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS_PER_EMAIL = 5;
const MAX_FAILS_PER_IP = 20;

/** Başarısız giriş denemelerini veritabanından sayar; çok sunuculu ortamda da tutarlıdır. */
export async function isLoginBlocked(email: string, ip: string): Promise<boolean> {
  const since = new Date(Date.now() - WINDOW_MS);
  const [byEmail, byIp] = await Promise.all([
    db.loginAttempt.count({ where: { email, success: false, createdAt: { gte: since } } }),
    db.loginAttempt.count({ where: { ip, success: false, createdAt: { gte: since } } }),
  ]);
  return byEmail >= MAX_FAILS_PER_EMAIL || byIp >= MAX_FAILS_PER_IP;
}

export async function recordLoginAttempt(email: string, ip: string, success: boolean) {
  await db.loginAttempt.create({ data: { email, ip, success } });
}

/** Genel amaçlı basit sayaç (ör. şifre sıfırlama e-postası, kayıt) — denetim kaydı üzerinden. */
export async function tooManyRecent(action: string, ip: string, max: number, windowMs = WINDOW_MS) {
  const count = await db.auditLog.count({
    where: { action, ip, createdAt: { gte: new Date(Date.now() - windowMs) } },
  });
  return count >= max;
}

/**
 * Genel API hız sınırı (sabit pencere). Sayaç tek SQL ifadesiyle atomik artırılır; eş zamanlı
 * isteklerde ve birden fazla sunucuda da doğru sayar. Sınır aşıldıysa `false` döner.
 */
export async function rateLimit(bucket: string, key: string, max: number, windowSec: number): Promise<boolean> {
  const windowStart = Math.floor(Date.now() / (windowSec * 1000)) * windowSec;
  const id = `${bucket}:${key}:${windowStart}`.slice(0, 190);
  const expiresAt = new Date((windowStart + windowSec) * 1000);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" ("key", "count", "expiresAt") VALUES (${id}, 1, ${expiresAt})
    ON CONFLICT ("key") DO UPDATE SET "count" = "RateLimit"."count" + 1
    RETURNING "count"`;
  return Number(rows[0].count) <= max;
}

/** Sınır aşıldıysa kullanıcıya gösterilecek hatayı fırlatır. */
export async function enforceRateLimit(bucket: string, key: string, max: number, windowSec: number) {
  if (!(await rateLimit(bucket, key, max, windowSec))) throw new AppError("Çok sık istek gönderdiniz. Lütfen biraz bekleyip tekrar deneyin.", 429);
}

/** Süresi dolmuş sayaçları temizler (zamanlanmış iş çağırır). */
export const purgeRateLimits = (now = new Date()) => db.rateLimit.deleteMany({ where: { expiresAt: { lt: now } } });

/**
 * Route handler'lar için: sınır aşıldıysa 429 yanıtı, aşılmadıysa null döner.
 *   const limited = await apiRateLimit("export", user.id, 20, 300); if (limited) return limited;
 */
export async function apiRateLimit(bucket: string, key: string, max: number, windowSec: number): Promise<Response | null> {
  if (await rateLimit(bucket, key, max, windowSec)) return null;
  return new Response(JSON.stringify({ error: "Çok sık istek gönderdiniz. Lütfen biraz bekleyin." }), {
    status: 429,
    headers: { "Content-Type": "application/json; charset=utf-8", "Retry-After": String(windowSec), "Cache-Control": "no-store" },
  });
}
