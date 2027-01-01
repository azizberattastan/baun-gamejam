import "server-only";
import nodemailer from "nodemailer";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

const MAX_ATTEMPTS = 5;

/** Demo hesaba gönderilmeyen iletinin kuyrukta görünen açıklaması. */
export const DEMO_SKIP_NOTE = "Alıcı sentetik demo hesap: gerçek e-posta gönderilmez.";

/**
 * Örnek (seed) hesapların adresleri gerçek bir alan adında ama uydurmadır. Gerçek SMTP açıkken bu
 * adreslere ileti göndermek, var olmayan ya da başkasına ait posta kutularına yazmak olur.
 */
export async function isDemoRecipient(email: string) {
  return (await db.user.count({ where: { email: email.toLowerCase(), isDemo: true } })) > 0;
}

function transport() {
  if (!env.SMTP_HOST) return null;
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });
}

export type OutboxMessage = { to: string; subject: string; body: string; template: string; eventId?: string | null };

/**
 * E-posta önce kuyruğa yazılır, sonra gönderilmeye çalışılır. Gönderim hatası iş kaydını geri
 * almaz; FAILED kalır ve yeniden denenir (kabul testi 04). Gönderim isteği bekletmez.
 */
export async function enqueueEmail(msg: OutboxMessage) {
  const row = await db.emailOutbox.create({ data: msg });
  void deliver(row.id).catch(() => {});
  return row.id;
}

/** Toplu kuyruğa alma (duyuru, hatırlatma): tek sorguyla yazılır, gönderim arka planda sırayla yapılır. */
export async function enqueueEmails(msgs: OutboxMessage[]) {
  if (msgs.length === 0) return 0;
  const rows = await db.emailOutbox.createManyAndReturn({ data: msgs, select: { id: true } });
  void (async () => {
    for (const r of rows) await deliver(r.id);
  })().catch(() => {});
  return rows.length;
}

export async function deliver(id: string) {
  const row = await db.emailOutbox.findUnique({ where: { id } });
  if (!row || row.status === "SENT" || row.status === "SKIPPED" || row.attempts >= MAX_ATTEMPTS) return;
  const t = transport();
  try {
    if (t) {
      if (await isDemoRecipient(row.to)) {
        await db.emailOutbox.update({ where: { id }, data: { status: "SKIPPED", lastError: DEMO_SKIP_NOTE } });
        return;
      }
      await t.sendMail({ from: env.SMTP_FROM, to: row.to, subject: row.subject, text: row.body });
    } else if (env.NODE_ENV === "development") {
      // SMTP ayarlanmamış (yalnızca geliştirme): e-posta sunucu konsoluna yazılır.
      console.info(`\n📧 [dev-email] Kime: ${row.to}\nKonu: ${row.subject}\n${row.body}\n`);
    } else if (env.NODE_ENV === "production") {
      // Üretimde gövde ASLA loglanmaz (sıfırlama/aktivasyon bağlantıları içerir). SMTP yoksa gönderim
      // başarısız sayılır; ileti kuyrukta kalır ve SMTP ayarlandığında yeniden denenir.
      throw new Error("SMTP ayarlanmamış: e-posta gönderilemedi.");
    }
    await db.emailOutbox.update({
      where: { id },
      data: { status: "SENT", sentAt: new Date(), attempts: { increment: 1 }, lastError: null },
    });
  } catch (err) {
    await db.emailOutbox.update({
      where: { id },
      data: { status: "FAILED", attempts: { increment: 1 }, lastError: String(err).slice(0, 500) },
    });
  }
}

/** Başarısız ya da bekleyen e-postaları yeniden dener (panelden ve zamanlanmış görevden çağrılır). */
export async function retryFailedEmails(scope?: { eventId: string }) {
  const failed = await db.emailOutbox.findMany({
    where: { status: { in: ["FAILED", "PENDING"] }, attempts: { lt: MAX_ATTEMPTS }, ...(scope ? { eventId: scope.eventId } : {}) },
    take: 50,
    orderBy: { createdAt: "asc" },
  });
  for (const row of failed) await deliver(row.id);
  return failed.length;
}

export const MAX_EMAIL_ATTEMPTS = MAX_ATTEMPTS;

export function appUrl(path: string) {
  return new URL(path, env.APP_URL).toString();
}
