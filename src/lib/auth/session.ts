import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { randomToken, sha256 } from "@/lib/crypto";
import { SESSION_COOKIE } from "./cookie-name";
import { env, isProd } from "@/lib/env";
import { clientIpFrom } from "@/lib/client-ip";

export { SESSION_COOKIE };
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function clientInfo() {
  const h = await headers();
  // İstemcinin kendi gönderdiği X-Forwarded-For değerlerine güvenilmez (bkz. client-ip.ts).
  const ip = clientIpFrom(h.get("x-forwarded-for"), env.TRUSTED_PROXY_HOPS, env.TRUSTED_PROXY_HOPS > 0 ? h.get("x-real-ip") : null);
  return { ip, userAgent: h.get("user-agent")?.slice(0, 300) ?? null };
}

export async function createSession(userId: string) {
  const token = randomToken();
  const { ip, userAgent } = await clientInfo();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.session.create({ data: { id: sha256(token), userId, expiresAt, ip, userAgent } });

  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true, // JavaScript okuyamaz (XSS ile çalınamaz)
    secure: isProd, // üretimde yalnızca HTTPS
    sameSite: "lax", // başka sitelerden gelen POST isteklerinde gönderilmez (CSRF)
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await db.session.updateMany({ where: { id: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
  }
  jar.delete(SESSION_COOKIE);
}

/** Kullanıcının tüm oturumlarını kapatır (şifre değişince / hesap pasifleşince). */
export async function revokeAllSessions(userId: string, exceptToken?: string) {
  await db.session.updateMany({
    where: { userId, revokedAt: null, ...(exceptToken ? { NOT: { id: sha256(exceptToken) } } : {}) },
    data: { revokedAt: new Date() },
  });
}

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/** İstek başına bir kez çalışır (React cache). Geçersiz/iptal/süresi dolmuş oturum → null. */
export const getCurrentUser = cache(async () => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = await db.session.findUnique({
    where: { id: sha256(token) },
    include: {
      user: {
        select: {
          id: true, email: true, firstName: true, lastName: true, phone: true, studentNo: true,
          isSystemAdmin: true, isActive: true, mustChangePassword: true, emailVerifiedAt: true,
          memberships: { select: { eventId: true, role: true } },
        },
      },
    },
  });
  if (!session || session.revokedAt || session.expiresAt < new Date() || !session.user.isActive) return null;
  return session.user;
});

export async function requireUser(next?: string) {
  const user = await getCurrentUser();
  if (!user) redirect(`/giris${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  return user;
}

/** Geçici şifreyle açılmış hesaplar, şifre değiştirmeden başka sayfaya geçemez. */
export async function requireActiveUser(next?: string) {
  const user = await requireUser(next);
  if (user.mustChangePassword) redirect("/panel/hesap");
  return user;
}
