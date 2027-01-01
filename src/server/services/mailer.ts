import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { hasEventRole } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { MAX_EMAIL_ATTEMPTS, enqueueEmail, enqueueEmails, retryFailedEmails } from "@/lib/email";
import { EMAIL_TEMPLATES, templateDef, type TemplateKey } from "@/lib/email-templates";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { cleanSubject, renderTemplate, validateTemplate } from "@/lib/notify-rules";

/** Şablon kapsamı: "global" (tüm site) ya da bir etkinliğin kimliği. */
export const GLOBAL_SCOPE = "global";

/** Geçerli şablon: etkinliğe özel kayıt → genel kayıt → koddaki varsayılan. */
async function resolveTemplate(key: TemplateKey, eventId?: string | null) {
  const def = templateDef(key)!;
  const scopes = def.scope === "event" && eventId ? [eventId, GLOBAL_SCOPE] : [GLOBAL_SCOPE];
  const rows = await db.emailTemplate.findMany({ where: { key, scope: { in: scopes } }, select: { scope: true, subject: true, body: true } });
  const row = rows.find((r) => r.scope === eventId) ?? rows.find((r) => r.scope === GLOBAL_SCOPE);
  return { subject: row?.subject ?? def.subject, body: row?.body ?? def.body };
}

type Vars = Record<string, string>;
const build = (tpl: { subject: string; body: string }, key: string, eventId: string | null | undefined, to: string, vars: Vars) => ({
  to, template: key, eventId: eventId ?? null, subject: cleanSubject(renderTemplate(tpl.subject, vars)), body: renderTemplate(tpl.body, vars),
});

/** Şablonlu tek e-posta. */
export async function sendMail(key: TemplateKey, opts: { to: string; eventId?: string | null; vars: Vars }) {
  return enqueueEmail(build(await resolveTemplate(key, opts.eventId), key, opts.eventId, opts.to, opts.vars));
}

/** Aynı şablonla çok alıcıya gönderim: şablon bir kez çözülür, kuyruğa tek sorguyla yazılır. */
export async function sendMailMany(key: TemplateKey, eventId: string | null, recipients: { to: string; vars: Vars }[]) {
  if (recipients.length === 0) return 0;
  const tpl = await resolveTemplate(key, eventId);
  return enqueueEmails(recipients.map((r) => build(tpl, key, eventId, r.to, r.vars)));
}

// ─────────────────────────── Şablon yönetimi ───────────────────────────

/** Genel şablonları yalnızca sistem yöneticisi, etkinlik şablonlarını o etkinliğin organizatörü yönetir. */
function assertScope(user: CurrentUser, scope: string) {
  const ok = scope === GLOBAL_SCOPE ? user.isSystemAdmin : hasEventRole(user, scope, ["ORGANIZER"]);
  if (!ok) throw new ForbiddenError();
}

export async function listTemplates(user: CurrentUser, scope: string) {
  assertScope(user, scope);
  const defs = EMAIL_TEMPLATES.filter((d) => scope === GLOBAL_SCOPE || d.scope === "event");
  const rows = await db.emailTemplate.findMany({ where: { scope: { in: scope === GLOBAL_SCOPE ? [GLOBAL_SCOPE] : [scope, GLOBAL_SCOPE] } } });
  return defs.map((d) => {
    const own = rows.find((r) => r.key === d.key && r.scope === scope);
    const inherited = scope !== GLOBAL_SCOPE ? rows.find((r) => r.key === d.key && r.scope === GLOBAL_SCOPE) : undefined;
    return {
      key: d.key, label: d.label, description: d.description, scope: d.scope, variables: d.variables, required: d.required, sample: d.sample,
      subject: own?.subject ?? inherited?.subject ?? d.subject, body: own?.body ?? inherited?.body ?? d.body,
      source: own ? ("custom" as const) : inherited ? ("global" as const) : ("default" as const),
      updatedAt: own?.updatedAt ?? null,
    };
  });
}

export async function saveTemplate(user: CurrentUser, scope: string, key: string, input: { subject: string; body: string }, ip: string) {
  assertScope(user, scope);
  const def = templateDef(key);
  if (!def) throw new NotFoundError("Şablon bulunamadı.");
  if (def.scope === "system" && scope !== GLOBAL_SCOPE) throw new ForbiddenError("Hesap şablonları yalnızca genel kapsamda değiştirilebilir.");
  const err = validateTemplate(def, input.subject, input.body);
  if (err) throw new AppError(err);
  const data = { subject: input.subject.trim(), body: input.body.trim(), updatedById: user.id };
  await db.emailTemplate.upsert({ where: { scope_key: { scope, key } }, update: data, create: { ...data, scope, key } });
  await audit({ actorId: user.id, action: "template.save", entity: "EmailTemplate", entityId: `${scope}:${key}`, ip });
}

/** Özelleştirmeyi siler; şablon bir üst düzeydeki (genel ya da varsayılan) metne döner. */
export async function resetTemplate(user: CurrentUser, scope: string, key: string, ip: string) {
  assertScope(user, scope);
  const removed = await db.emailTemplate.deleteMany({ where: { scope, key } });
  if (removed.count) await audit({ actorId: user.id, action: "template.reset", entity: "EmailTemplate", entityId: `${scope}:${key}`, ip });
}

// ─────────────────────────── Gönderim durumu ───────────────────────────

/**
 * E-posta kuyruğunun durumu. Gövde döndürülmez: doğrulama ve sıfırlama bağlantıları gizli bilgidir.
 * Organizatör yalnızca kendi etkinliğinin gönderimlerini görür.
 */
export async function getOutbox(user: CurrentUser, scope: string) {
  assertScope(user, scope);
  const where = scope === GLOBAL_SCOPE ? {} : { eventId: scope };
  const [counts, recent] = await Promise.all([
    db.emailOutbox.groupBy({ by: ["status"], where, _count: true }),
    db.emailOutbox.findMany({
      where, orderBy: { createdAt: "desc" }, take: 40,
      select: { id: true, to: true, subject: true, template: true, status: true, attempts: true, lastError: true, createdAt: true, sentAt: true },
    }),
  ]);
  const count = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  return {
    sent: count("SENT"), failed: count("FAILED"), pending: count("PENDING"), skipped: count("SKIPPED"), maxAttempts: MAX_EMAIL_ATTEMPTS,
    recent,
  };
}

export async function retryOutbox(user: CurrentUser, scope: string, ip: string) {
  assertScope(user, scope);
  const n = await retryFailedEmails(scope === GLOBAL_SCOPE ? undefined : { eventId: scope });
  await audit({ actorId: user.id, action: "email.retry", entity: "EmailOutbox", entityId: scope, ip, meta: { count: n } });
  return n;
}
