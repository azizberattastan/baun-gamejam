"use server";

/**
 * Kimlik doğrulama işlemleri (Server Actions).
 * CSRF: Next.js Server Action'ları yalnızca POST kabul eder ve Origin/Host başlığını
 * karşılaştırır; ek olarak oturum çerezi SameSite=Lax'tır.
 */
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { appUrl } from "@/lib/email";
import { sendMail } from "@/server/services/mailer";
import { issueToken, setPasswordWithToken, verifyEmailWithToken } from "@/server/services/credentials";
import { allowedEmailDomains } from "@/lib/env";
import { type ActionState, runAction } from "@/lib/errors";
import { fakeVerify, hashPassword, verifyPassword } from "@/lib/auth/password";
import {
  SESSION_COOKIE, clientInfo, createSession, destroySession, getCurrentUser, revokeAllSessions,
} from "@/lib/auth/session";
import { enforceRateLimit, isLoginBlocked, recordLoginAttempt, tooManyRecent } from "@/lib/rate-limit";
import {
  changePasswordSchema, fieldErrors, loginSchema, registerSchema, resetRequestSchema, resetSchema,
} from "@/lib/validation";

const VERIFY_TTL = 24 * 60 * 60 * 1000;
const RESET_TTL = 30 * 60 * 1000;

/** Açık yönlendirme (open redirect) engeli: yalnızca site içi göreli yollar. */
function safeNext(v: FormDataEntryValue | null) {
  const s = typeof v === "string" ? v : "";
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\") ? s : "/panel";
}

export async function loginAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrors(parsed.error) };
  const { email, password } = parsed.data;
  const next = safeNext(formData.get("next"));

  const result = await runAction(async () => {
    const { ip } = await clientInfo();
    if (await isLoginBlocked(email, ip)) {
      return { ok: false, message: "Çok fazla başarısız deneme. Lütfen 15 dakika sonra tekrar deneyin." };
    }
    const user = await db.user.findUnique({ where: { email } });
    const valid = user ? await verifyPassword(password, user.passwordHash) : await fakeVerify(password);
    await recordLoginAttempt(email, ip, valid && !!user?.isActive);

    // Hesap var/yok ayrımı yapılmaz (kullanıcı adı tespiti engeli).
    if (!user || !valid) return { ok: false, message: "E-posta veya şifre hatalı." };
    if (!user.isActive) return { ok: false, message: "Hesabınız pasif durumda. Organizatörle iletişime geçin." };

    await createSession(user.id);
    await audit({ actorId: user.id, action: "auth.login", entity: "User", entityId: user.id, ip });
    return { ok: true };
  });
  if (!result.ok) return result;
  redirect(next);
}

export async function registerAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = registerSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrors(parsed.error) };
  const { email, password, firstName, lastName } = parsed.data;

  const domain = email.split("@")[1];
  if (!allowedEmailDomains.includes(domain)) {
    return {
      ok: false,
      fieldErrors: { email: [`Yalnızca üniversite e-postası kabul edilir (@${allowedEmailDomains[0]}).`] },
    };
  }

  return runAction(async () => {
    const { ip } = await clientInfo();
    if (await tooManyRecent("auth.register", ip, 5, 60 * 60 * 1000)) {
      return { ok: false, message: "Bu ağdan çok fazla kayıt denemesi yapıldı. Daha sonra tekrar deneyin." };
    }
    const exists = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (exists) {
      // Hesap tespiti yapılmasın diye aynı başarılı mesaj gösterilir.
      return { ok: true, message: "Doğrulama bağlantısı e-posta adresine gönderildi." };
    }
    const user = await db.user.create({
      data: { email, firstName, lastName, passwordHash: await hashPassword(password) },
    });
    const token = await issueToken(user.id, "EMAIL_VERIFY", VERIFY_TTL);
    await audit({ actorId: user.id, action: "auth.register", entity: "User", entityId: user.id, ip });
    await sendMail("email_verify", { to: email, vars: { ad: firstName, link: appUrl(`/dogrula?token=${token}`) } });
    return { ok: true, message: "Doğrulama bağlantısı e-posta adresine gönderildi." };
  });
}

/**
 * Doğrulama butonla (POST) yapılır, sayfa açılışında (GET) değil: e-posta tarayıcılarının
 * bağlantıyı önceden açması token'ı tüketmesin.
 */
export async function verifyEmailAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const token = String(formData.get("token") ?? "");
  if (token.length < 20 || token.length > 100) return { ok: false, message: "Bağlantı geçersiz." };
  return runAction(async () => {
    const { ip } = await clientInfo();
    if (!(await verifyEmailWithToken(token, ip))) return { ok: false, message: "Bağlantı geçersiz, kullanılmış veya süresi dolmuş." };
    return { ok: true, message: "E-posta adresin doğrulandı. Artık başvuru yapabilirsin!" };
  });
}

export async function resendVerificationAction(): Promise<ActionState> {
  return runAction(async () => {
    const user = await getCurrentUser();
    if (!user) return { ok: false, message: "Önce giriş yapın." };
    if (user.emailVerifiedAt) return { ok: true, message: "E-postanız zaten doğrulanmış." };
    const { ip } = await clientInfo();
    if (await tooManyRecent("auth.verify_resend", ip, 3)) {
      return { ok: false, message: "Çok fazla istek. Lütfen birkaç dakika sonra tekrar deneyin." };
    }
    const token = await issueToken(user.id, "EMAIL_VERIFY", VERIFY_TTL);
    await audit({ actorId: user.id, action: "auth.verify_resend", entity: "User", entityId: user.id, ip });
    await sendMail("email_verify", { to: user.email, vars: { ad: user.firstName, link: appUrl(`/dogrula?token=${token}`) } });
    return { ok: true, message: "Yeni doğrulama bağlantısı gönderildi." };
  });
}

export async function requestResetAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = resetRequestSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrors(parsed.error) };
  const generic: ActionState = { ok: true, message: "Bu adrese kayıtlı bir hesap varsa sıfırlama bağlantısı gönderildi." };

  return runAction(async () => {
    const { ip } = await clientInfo();
    if (await tooManyRecent("auth.reset_request", ip, 5)) return generic;
    const user = await db.user.findUnique({ where: { email: parsed.data.email } });
    await audit({ actorId: user?.id, action: "auth.reset_request", entity: "User", entityId: user?.id, ip });
    if (user?.isActive) {
      const token = await issueToken(user.id, "PASSWORD_RESET", RESET_TTL);
      await sendMail("password_reset", { to: user.email, vars: { ad: user.firstName, link: appUrl(`/sifre-sifirla?token=${token}`) } });
    }
    return generic;
  });
}

export async function resetPasswordAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = resetSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrors(parsed.error) };
  const result = await runAction(async () => {
    // Aynı sayfa hem şifre sıfırlama hem de yeni ekip üyesi aktivasyonu için kullanılır.
    const { ip } = await clientInfo();
    await enforceRateLimit("reset-submit", ip, 10, 900);
    if (!(await setPasswordWithToken(parsed.data.token, parsed.data.password, ip))) {
      return { ok: false, message: "Bağlantı geçersiz veya süresi dolmuş. Yeni bir sıfırlama isteği oluşturun." };
    }
    return { ok: true };
  });
  if (!result.ok) return result;
  redirect("/giris?sifirlandi=1");
}

export async function changePasswordAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = changePasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrors(parsed.error) };
  return runAction(async () => {
    const me = await getCurrentUser();
    if (!me) return { ok: false, message: "Oturumunuz sona ermiş." };
    const user = await db.user.findUniqueOrThrow({ where: { id: me.id } });
    if (!(await verifyPassword(parsed.data.current, user.passwordHash))) {
      return { ok: false, fieldErrors: { current: ["Mevcut şifre hatalı."] } };
    }
    if (await verifyPassword(parsed.data.password, user.passwordHash)) {
      return { ok: false, fieldErrors: { password: ["Yeni şifre eskisiyle aynı olamaz."] } };
    }
    await db.user.update({
      where: { id: me.id },
      data: { passwordHash: await hashPassword(parsed.data.password), mustChangePassword: false },
    });
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    await revokeAllSessions(me.id, token); // diğer cihazlardaki oturumlar kapanır
    const { ip } = await clientInfo();
    await audit({ actorId: me.id, action: "auth.password_change", entity: "User", entityId: me.id, ip });
    return { ok: true, message: "Şifreniz güncellendi. Diğer cihazlardaki oturumlar kapatıldı." };
  });
}

export async function logoutAction() {
  const user = await getCurrentUser();
  await destroySession();
  if (user) await audit({ actorId: user.id, action: "auth.logout", entity: "User", entityId: user.id });
  redirect("/");
}
