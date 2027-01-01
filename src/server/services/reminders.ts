import "server-only";
import type { ReminderKind } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { assertEventRole } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { appUrl } from "@/lib/email";
import type { TemplateKey } from "@/lib/email-templates";
import { AppError } from "@/lib/errors";
import { fmtDate } from "@/lib/event-phase";
import { REMINDER_KINDS, REMINDER_META, reminderDue, reminderKey, validateReminderHours, type ReminderKindKey } from "@/lib/notify-rules";
import { isUniversityEmail } from "./applications";
import { missingByJuror } from "./jury";
import { sendMailMany } from "./mailer";
import { notify } from "./notifications";

export type ReminderSetting = { kind: ReminderKindKey; enabled: boolean; hoursBefore: number; sendEmail: boolean };

/** Etkinliğin hatırlatma ayarları: kayıt yoksa varsayılan süre, açık ve e-postalı. */
export async function getReminderSettings(eventId: string): Promise<ReminderSetting[]> {
  const rows = await db.reminderRule.findMany({ where: { eventId } });
  return REMINDER_KINDS.map((kind) => {
    const row = rows.find((r) => r.kind === kind);
    return { kind, enabled: row?.enabled ?? true, hoursBefore: row?.hoursBefore ?? REMINDER_META[kind].hoursBefore, sendEmail: row?.sendEmail ?? true };
  });
}

export async function saveReminderSettings(user: CurrentUser, eventId: string, items: ReminderSetting[], ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  for (const i of items) {
    if (!(REMINDER_KINDS as readonly string[]).includes(i.kind)) throw new AppError("Geçersiz hatırlatma türü.");
    const err = validateReminderHours(i.hoursBefore);
    if (err) throw new AppError(`${REMINDER_META[i.kind].label}: ${err}`);
  }
  await db.$transaction(async (tx) => {
    for (const i of items) {
      const data = { enabled: i.enabled, hoursBefore: i.hoursBefore, sendEmail: i.sendEmail };
      await tx.reminderRule.upsert({ where: { eventId_kind: { eventId, kind: i.kind as ReminderKind } }, update: data, create: { ...data, eventId, kind: i.kind as ReminderKind } });
    }
    await audit({ actorId: user.id, action: "reminder.settings", entity: "Event", entityId: eventId, ip }, tx);
  });
}

type Person = { id: string; email: string; firstName: string };

/**
 * Tek bir hatırlatmayı dağıtır. Bildirim kişi başı tekil anahtarla yazılır; e-posta yalnızca
 * bildirimi YENİ oluşan kişilere gider. Görev kaç kez çalışırsa çalışsın aynı hatırlatma bir kez ulaşır.
 */
async function remind(o: {
  eventId: string; kind: ReminderKindKey; key: string; people: Person[]; title: string; body: string; href: string;
  template: TemplateKey; vars: (p: Person) => Record<string, string>; sendEmail: boolean;
}) {
  if (o.people.length === 0) return 0;
  const created = new Set(await notify({ userIds: o.people.map((p) => p.id), eventId: o.eventId, kind: `reminder.${o.kind}`, title: o.title, body: o.body, href: o.href, dedupeKey: o.key }));
  if (o.sendEmail) await sendMailMany(o.template, o.eventId, o.people.filter((p) => created.has(p.id)).map((p) => ({ to: p.email, vars: o.vars(p) })));
  return created.size;
}

const person = { id: true, email: true, firstName: true } as const;

/**
 * Zamanı gelen hatırlatmaları gönderir (arka plan görevi; organizatör panelden de çalıştırabilir).
 * Yalnızca yayındaki etkinlikler taranır.
 */
export async function runReminders(now = new Date(), onlyEventId?: string) {
  const events = await db.event.findMany({
    where: { status: "PUBLISHED", ...(onlyEventId ? { id: onlyEventId } : {}) },
    select: { id: true, name: true, slug: true, applicationStart: true, applicationEnd: true, jamStart: true, jamEnd: true, resultsAt: true, resultsFinalizedAt: true },
  });
  const sent: Record<ReminderKindKey, number> = { APPLICATION_DEADLINE: 0, CONFIRMATION_DEADLINE: 0, TRAINING_START: 0, SUBMISSION_DEADLINE: 0, JURY_PENDING: 0 };

  for (const e of events) {
    const settings = new Map((await getReminderSettings(e.id)).map((s) => [s.kind, s]));
    const rule = (k: ReminderKindKey) => settings.get(k)!;
    const base = { eventId: e.id };

    // 1) Başvuru son günü: hesabı olup bu etkinliğe başvurmamış, etkinlikte rolü de olmayan öğrenciler
    let r = rule("APPLICATION_DEADLINE");
    if (r.enabled && now >= e.applicationStart && reminderDue(e.applicationEnd, r.hoursBefore, now)) {
      const people = (await db.user.findMany({
        where: { isActive: true, isSystemAdmin: false, emailVerifiedAt: { not: null }, applications: { none: { eventId: e.id } }, memberships: { none: { eventId: e.id } } },
        select: person,
      })).filter((p) => isUniversityEmail(p.email));
      sent.APPLICATION_DEADLINE += await remind({
        ...base, kind: "APPLICATION_DEADLINE", key: reminderKey("APPLICATION_DEADLINE", e.id, e.applicationEnd), people, sendEmail: r.sendEmail,
        title: `${e.name}: başvurular kapanıyor`, body: `Başvurular ${fmtDate(e.applicationEnd, true)} tarihinde kapanıyor. Henüz başvurmadın.`, href: `/etkinlikler/${e.slug}/basvuru`,
        template: "reminder_application", vars: (p) => ({ ad: p.firstName, etkinlik: e.name, son_tarih: fmtDate(e.applicationEnd, true), link: appUrl(`/etkinlikler/${e.slug}/basvuru`) }),
      });
    }

    // 2) Katılım onayı: kabul edilmiş, onay süresi dolmak üzere olan adaylar (başvuru başına ayrı son tarih)
    r = rule("CONFIRMATION_DEADLINE");
    if (r.enabled) {
      const pending = await db.application.findMany({
        where: { eventId: e.id, status: "ACCEPTED", confirmDeadline: { gt: now, lte: new Date(now.getTime() + r.hoursBefore * 3_600_000) }, user: { isActive: true } },
        select: { id: true, confirmDeadline: true, user: { select: person } },
      });
      for (const a of pending) {
        sent.CONFIRMATION_DEADLINE += await remind({
          ...base, kind: "CONFIRMATION_DEADLINE", key: reminderKey("CONFIRMATION_DEADLINE", a.id, a.confirmDeadline!), people: [a.user], sendEmail: r.sendEmail,
          title: `${e.name}: katılımını onayla`, body: `Katılım onayı için son tarih ${fmtDate(a.confirmDeadline, true)}. Onaylamazsan yerin yedek adaya geçer.`, href: "/panel",
          template: "reminder_confirmation", vars: (p) => ({ ad: p.firstName, etkinlik: e.name, son_tarih: fmtDate(a.confirmDeadline, true), link: appUrl("/panel") }),
        });
      }
    }

    // 3) Eğitim: başlamak üzere olan eğitimlerin katılımcıları ve eğitmenleri
    r = rule("TRAINING_START");
    if (r.enabled) {
      const trainings = await db.training.findMany({
        where: { eventId: e.id, startsAt: { gt: now, lte: new Date(now.getTime() + r.hoursBefore * 3_600_000) } },
        select: { id: true, title: true, location: true, startsAt: true },
      });
      for (const t of trainings) {
        const people = await db.user.findMany({
          where: { isActive: true, OR: [{ memberships: { some: { eventId: e.id, role: "PARTICIPANT" } } }, { trainingRoles: { some: { trainingId: t.id } } }] },
          select: person,
        });
        sent.TRAINING_START += await remind({
          ...base, kind: "TRAINING_START", key: reminderKey("TRAINING_START", t.id, t.startsAt), people, sendEmail: r.sendEmail,
          title: `Yaklaşan eğitim: ${t.title}`, body: `${fmtDate(t.startsAt, true)} · ${t.location}`, href: `/panel/egitimler/${t.id}`,
          template: "reminder_training", vars: (p) => ({ ad: p.firstName, egitim: t.title, zaman: fmtDate(t.startsAt, true), konum: t.location, link: appUrl(`/panel/egitimler/${t.id}`) }),
        });
      }
    }

    // 4) Oyun teslimi: yarışma sürerken, teslim bitişine az kala takım üyeleri (takımın teslim durumuyla)
    r = rule("SUBMISSION_DEADLINE");
    if (r.enabled && e.jamStart && e.jamEnd && now >= e.jamStart && reminderDue(e.jamEnd, r.hoursBefore, now)) {
      const teams = await db.team.findMany({
        where: { eventId: e.id },
        select: { id: true, name: true, game: { select: { finalSubmissionId: true } }, members: { where: { user: { isActive: true } }, select: { user: { select: person } } } },
      });
      for (const t of teams) {
        const status = t.game?.finalSubmissionId ? "teslim edildi (süre dolana kadar yeni sürüm yükleyebilirsiniz)" : "henüz teslim yok";
        sent.SUBMISSION_DEADLINE += await remind({
          ...base, kind: "SUBMISSION_DEADLINE", key: reminderKey("SUBMISSION_DEADLINE", e.id, e.jamEnd), people: t.members.map((m) => m.user), sendEmail: r.sendEmail,
          title: `${e.name}: teslim süresi doluyor`, body: `Teslim bitişi ${fmtDate(e.jamEnd, true)}. ${t.name}: ${status}.`, href: `/panel/takimlar/${t.id}/oyun`,
          template: "reminder_submission",
          vars: (p) => ({ ad: p.firstName, etkinlik: e.name, takim: t.name, son_tarih: fmtDate(e.jamEnd, true), durum: status, link: appUrl(`/panel/takimlar/${t.id}/oyun`) }),
        });
      }
    }

    // 5) Jüri: değerlendirme açıkken, sonuç açıklamaya az kala onaylanmamış değerlendirmesi olan jüri üyeleri
    r = rule("JURY_PENDING");
    if (r.enabled && e.jamEnd && now > e.jamEnd && !e.resultsFinalizedAt && reminderDue(e.resultsAt, r.hoursBefore, now)) {
      for (const j of await missingByJuror(e.id)) {
        sent.JURY_PENDING += await remind({
          ...base, kind: "JURY_PENDING", key: reminderKey("JURY_PENDING", e.id, e.resultsAt!), people: [j.user], sendEmail: r.sendEmail,
          title: `${e.name}: ${j.count} oyun değerlendirmeni bekliyor`, body: `Sonuçlar ${fmtDate(e.resultsAt, true)} tarihinde açıklanacak.`, href: "/panel/juri",
          template: "reminder_jury", vars: (p) => ({ ad: p.firstName, etkinlik: e.name, adet: String(j.count), son_tarih: fmtDate(e.resultsAt, true), link: appUrl("/panel/juri") }),
        });
      }
    }
  }
  return sent;
}

const STALE_RESULTS_MS = 72 * 3_600_000;

/**
 * Sonuçlar görünür olduğunda (kesinleşmiş + açıklama zamanı gelmiş) takım üyelerine, jüriye ve
 * organizatörlere bir kez haber verir. Çok eski sonuçlar (ör. içe aktarılan arşiv) için bildirim gönderilmez.
 */
export async function announceResults(now = new Date(), onlyEventId?: string) {
  const events = await db.event.findMany({
    where: {
      resultsFinalizedAt: { not: null }, resultsNotifiedAt: null, status: { in: ["PUBLISHED", "ARCHIVED"] },
      OR: [{ resultsAt: null }, { resultsAt: { lte: now } }], ...(onlyEventId ? { id: onlyEventId } : {}),
    },
    select: { id: true, name: true, slug: true, resultsAt: true, resultsFinalizedAt: true },
  });
  let notified = 0;
  for (const e of events) {
    const claimed = await db.event.updateMany({ where: { id: e.id, resultsNotifiedAt: null }, data: { resultsNotifiedAt: now } });
    if (claimed.count === 0) continue;
    const visibleSince = e.resultsAt && e.resultsAt > e.resultsFinalizedAt! ? e.resultsAt : e.resultsFinalizedAt!;
    if (now.getTime() - visibleSince.getTime() > STALE_RESULTS_MS) continue;
    const people = await db.user.findMany({
      where: { isActive: true, OR: [{ teamMemberships: { some: { eventId: e.id } } }, { memberships: { some: { eventId: e.id, role: { in: ["JURY", "ORGANIZER"] } } } }] },
      select: person,
    });
    const href = `/etkinlikler/${e.slug}/sonuclar`;
    const created = new Set(await notify({ userIds: people.map((p) => p.id), eventId: e.id, kind: "results", title: `${e.name}: sonuçlar açıklandı`, body: "Sıralama, ödüller ve jüri geri bildirimleri yayında.", href, dedupeKey: `results:${e.id}` }));
    await sendMailMany("results_announced", e.id, people.filter((p) => created.has(p.id)).map((p) => ({ to: p.email, vars: { ad: p.firstName, etkinlik: e.name, link: appUrl(href) } })));
    notified += created.size;
  }
  return notified;
}
