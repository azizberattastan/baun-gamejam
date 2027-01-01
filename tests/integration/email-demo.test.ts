/**
 * Gerçek SMTP açıkken sentetik demo hesaplara e-posta gönderilmez — gerçek veritabanında.
 * SMTP sunucusu sahtedir: nodemailer taşıyıcısı yerine çağrıları kaydeden bir casus kullanılır.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { sendMail } = vi.hoisted(() => {
  // env modülü içe aktarılmadan önce: SMTP tanımlıymış gibi davran.
  process.env.SMTP_HOST = "smtp.demo-test.invalid";
  return { sendMail: vi.fn(async () => ({ messageId: "test" })) };
});
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));

import { DEMO_SKIP_NOTE, MAX_EMAIL_ATTEMPTS, deliver, enqueueEmails, isDemoRecipient, retryFailedEmails } from "@/lib/email";
import { createFactory, db } from "../support/factory";

const f = createFactory("ed");
const mail: Record<string, string> = {};
const created: string[] = [];
let eventId = "";

async function queue(to: string, over: { status?: "PENDING" | "FAILED"; attempts?: number } = {}) {
  const row = await db.emailOutbox.create({ data: { to, subject: "Deneme", body: "Gizli bağlantı", template: "announcement", eventId, ...over } });
  created.push(row.id);
  return row.id;
}
const state = (id: string) => db.emailOutbox.findUniqueOrThrow({ where: { id }, select: { status: true, attempts: true, lastError: true, sentAt: true } });

beforeAll(async () => {
  eventId = await f.event("posta");
  const demo = await f.user("demo", { isDemo: true });
  const real = await f.user("gercek");
  mail.demo = (await f.as(demo)).email;
  mail.real = (await f.as(real)).email;
  mail.external = `${f.run}.disari@example.com`;
});
beforeEach(() => sendMail.mockClear());
afterAll(async () => {
  await db.emailOutbox.deleteMany({ where: { OR: [{ id: { in: created } }, { to: { startsWith: f.run } }] } });
  await f.cleanup();
});

describe("demo hesaplara e-posta gönderilmez", () => {
  it("demo hesabı adresinden tanır (büyük/küçük harf fark etmez); gerçek ve kayıtsız adresler demo değildir", async () => {
    expect(await isDemoRecipient(mail.demo)).toBe(true);
    expect(await isDemoRecipient(mail.demo.toUpperCase())).toBe(true);
    expect(await isDemoRecipient(mail.real)).toBe(false);
    expect(await isDemoRecipient(mail.external)).toBe(false);
  });

  it("demo alıcıya SMTP çağrısı yapılmaz; ileti 'gönderilmedi' olarak işaretlenir, 'gönderildi' sayılmaz", async () => {
    const id = await queue(mail.demo);
    await deliver(id);
    expect(sendMail).not.toHaveBeenCalled();
    expect(await state(id)).toEqual({ status: "SKIPPED", attempts: 0, lastError: DEMO_SKIP_NOTE, sentAt: null });
  });

  it("gerçek hesaba ve kayıtlı olmayan adrese ileti gönderilir", async () => {
    const a = await queue(mail.real);
    const b = await queue(mail.external);
    await deliver(a);
    await deliver(b);
    expect(sendMail.mock.calls.map((c) => (c as unknown as [{ to: string }])[0].to)).toEqual([mail.real, mail.external]);
    expect(await state(a)).toMatchObject({ status: "SENT", attempts: 1, lastError: null });
    expect((await state(a)).sentAt).toBeInstanceOf(Date);
  });

  it("atlanan ileti yeniden denemeye girmez; bekleyen demo iletisi yeniden denemede atlanır", async () => {
    const skipped = await queue(mail.demo);
    await deliver(skipped);
    const failedDemo = await queue(mail.demo, { status: "FAILED", attempts: 1 });
    const failedReal = await queue(mail.real, { status: "FAILED", attempts: 1 });
    sendMail.mockClear();
    // Yalnızca bu testin etkinliği yeniden denenir: yerel demo verisindeki kuyruğa dokunulmaz.
    expect(await retryFailedEmails({ eventId })).toBe(2);
    expect(await state(skipped)).toMatchObject({ status: "SKIPPED", attempts: 0 });
    expect(await state(failedDemo)).toMatchObject({ status: "SKIPPED", attempts: 1, lastError: DEMO_SKIP_NOTE });
    expect(await state(failedReal)).toMatchObject({ status: "SENT", attempts: 2 });
    const sentTo = sendMail.mock.calls.map((c) => (c as unknown as [{ to: string }])[0].to);
    expect(sentTo).toContain(mail.real);
    expect(sentTo).not.toContain(mail.demo);
  });

  it("toplu gönderimde yalnızca demo olmayan alıcılara gider", async () => {
    const n = await enqueueEmails([mail.demo, mail.real, mail.external].map((to) => ({ to, subject: `${f.run} toplu`, body: "Metin", template: "announcement" })));
    expect(n).toBe(3);
    const rows = async () => db.emailOutbox.findMany({ where: { subject: `${f.run} toplu` }, select: { to: true, status: true } });
    await vi.waitFor(async () => expect((await rows()).every((r) => r.status !== "PENDING")).toBe(true), { timeout: 15_000, interval: 200 });
    const byTo = Object.fromEntries((await rows()).map((r) => [r.to, r.status]));
    expect(byTo).toEqual({ [mail.demo]: "SKIPPED", [mail.real]: "SENT", [mail.external]: "SENT" });
    await db.emailOutbox.deleteMany({ where: { subject: `${f.run} toplu` } });
  });

  it("deneme hakkı dolmuş ileti yine gönderilmez", async () => {
    const id = await queue(mail.real, { status: "FAILED", attempts: MAX_EMAIL_ATTEMPTS });
    await deliver(id);
    expect(sendMail).not.toHaveBeenCalled();
    expect(await state(id)).toMatchObject({ status: "FAILED", attempts: MAX_EMAIL_ATTEMPTS });
  });
});
