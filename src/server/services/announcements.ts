import "server-only";
import type { EventRole, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { assertEventRole, hasEventRole } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { appUrl } from "@/lib/email";
import { AppError, NotFoundError } from "@/lib/errors";
import { announcementState, audienceMatches, normalizeAudience, resolvePublishAt, type PublishMode } from "@/lib/notify-rules";
import { sendMailMany } from "./mailer";
import { notify } from "./notifications";

/** "Başvuru sahibi": başvurusu süren ya da sonuçlanmış ama katılımcıya dönüşmemiş kişi. */
const APPLICANT_STATUSES: Prisma.EnumApplicationStatusFilter = { notIn: ["CONFIRMED", "WITHDRAWN"] };

/** Duyurunun hedef kitlesindeki etkin kullanıcılar. Boş hedef kitle = etkinlikle ilişkili herkes. */
export async function audienceUserIds(eventId: string, audience: string[]): Promise<string[]> {
  const all = audience.length === 0;
  const roles = audience.filter((a) => a !== "APPLICANT");
  const [members, applicants] = await Promise.all([
    all || roles.length
      ? db.eventMember.findMany({ where: { eventId, user: { isActive: true }, ...(all ? {} : { role: { in: roles as EventRole[] } }) }, select: { userId: true } })
      : [],
    all || audience.includes("APPLICANT")
      ? db.application.findMany({ where: { eventId, status: APPLICANT_STATUSES, user: { isActive: true } }, select: { userId: true } })
      : [],
  ]);
  return [...new Set([...members, ...applicants].map((x) => x.userId))];
}

/** Kullanıcının etkinlik bazında hedef kitle anahtarları (rolleri + varsa "APPLICANT"). */
async function viewerKeysByEvent(user: CurrentUser) {
  const map = new Map<string, string[]>();
  for (const m of user.memberships) map.set(m.eventId, [...(map.get(m.eventId) ?? []), m.role]);
  const apps = await db.application.findMany({ where: { userId: user.id, status: APPLICANT_STATUSES }, select: { eventId: true } });
  for (const a of apps) map.set(a.eventId, [...(map.get(a.eventId) ?? []), "APPLICANT"]);
  return map;
}

export type AnnouncementInput = {
  id?: string; title: string; body: string; audience: string[]; isPublic: boolean; sendEmail: boolean; pinned: boolean;
  mode: PublishMode; publishAt: Date | null;
};

/**
 * Duyuru oluşturma / düzenleme (yalnızca organizatör). "Şimdi yayınla" hemen dağıtır; planlanan
 * duyuru zamanı gelince arka plan görevi tarafından dağıtılır. Dağıtılmış duyuruda yalnızca metin,
 * sabitleme ve herkese açıklık düzeltilebilir (hedef kitle ve zaman geriye dönük değiştirilemez).
 */
export async function saveAnnouncement(user: CurrentUser, eventId: string, input: AnnouncementInput, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const aud = normalizeAudience(input.audience);
  if (!aud.ok) throw new AppError(aud.error);
  const now = new Date();
  const text = { title: input.title.trim(), body: input.body.trim(), pinned: input.pinned, isPublic: input.isPublic };

  let id = input.id;
  if (id) {
    const existing = await db.announcement.findUnique({ where: { id }, select: { eventId: true, dispatchedAt: true } });
    if (!existing || existing.eventId !== eventId) throw new NotFoundError("Duyuru bulunamadı.");
    if (existing.dispatchedAt) {
      await db.announcement.update({ where: { id }, data: text });
      await audit({ actorId: user.id, action: "announcement.edit", entity: "Announcement", entityId: id, ip });
      return { id, dispatched: 0, state: "published" as const };
    }
  }
  const when = resolvePublishAt(input.mode, input.publishAt, now);
  if (!when.ok) throw new AppError(when.error);
  const data = { ...text, audience: aud.audience, sendEmail: input.sendEmail, publishAt: when.publishAt };
  if (id) await db.announcement.update({ where: { id }, data });
  else id = (await db.announcement.create({ data: { ...data, eventId, authorId: user.id } })).id;
  await audit({ actorId: user.id, action: `announcement.${input.mode}`, entity: "Announcement", entityId: id, ip, meta: { audience: aud.audience, publishAt: when.publishAt?.toISOString() ?? null } });
  const dispatched = input.mode === "now" ? await dispatchAnnouncement(id) : 0;
  return { id, dispatched, state: announcementState({ publishAt: when.publishAt }, now) };
}

export async function deleteAnnouncement(user: CurrentUser, id: string, ip: string) {
  const a = await db.announcement.findUnique({ where: { id }, select: { eventId: true, title: true } });
  if (!a || !hasEventRole(user, a.eventId, ["ORGANIZER"])) throw new NotFoundError("Duyuru bulunamadı.");
  await db.announcement.delete({ where: { id } }); // bildirimleri de silinir
  await audit({ actorId: user.id, action: "announcement.delete", entity: "Announcement", entityId: id, ip, meta: { title: a.title } });
}

/**
 * Yayın zamanı gelmiş duyuruyu hedef kitleye dağıtır: uygulama içi bildirim ve (istenmişse) e-posta.
 * Dağıtım tek sefer yapılır: `dispatchedAt` koşullu güncellemeyle "sahiplenilir", eş zamanlı iki
 * çalıştırmadan yalnızca biri devam eder. Bildirimlerde ayrıca kişi başı tekil anahtar vardır.
 */
export async function dispatchAnnouncement(id: string, now = new Date()): Promise<number> {
  const claimed = await db.announcement.updateMany({ where: { id, dispatchedAt: null, publishAt: { lte: now } }, data: { dispatchedAt: now } });
  if (claimed.count === 0) return 0;
  try {
    const a = await db.announcement.findUniqueOrThrow({ where: { id }, include: { event: { select: { name: true } } } });
    const userIds = (await audienceUserIds(a.eventId, a.audience)).filter((u) => u !== a.authorId);
    const created = await notify({
      userIds, eventId: a.eventId, kind: "announcement", title: a.title, body: a.body, href: `/panel/duyurular?d=${a.id}`, announcementId: a.id, dedupeKey: `announcement:${a.id}`,
    });
    if (a.sendEmail && created.length) {
      const users = await db.user.findMany({ where: { id: { in: created } }, select: { email: true, firstName: true } });
      await sendMailMany("announcement", a.eventId, users.map((u) => ({
        to: u.email, vars: { ad: u.firstName, etkinlik: a.event.name, baslik: a.title, metin: a.body, link: appUrl("/panel/duyurular") },
      })));
    }
    return created.length;
  } catch (err) {
    // Dağıtım yarıda kaldıysa sahiplenme geri alınır; sonraki çalıştırma kaldığı yerden sürdürür (mükerrer bildirim oluşmaz).
    await db.announcement.updateMany({ where: { id, dispatchedAt: now }, data: { dispatchedAt: null } });
    throw err;
  }
}

/** Zamanı gelmiş, henüz dağıtılmamış tüm duyurular (arka plan görevi). */
export async function dispatchDueAnnouncements(now = new Date(), eventId?: string) {
  const due = await db.announcement.findMany({ where: { dispatchedAt: null, publishAt: { lte: now }, ...(eventId ? { eventId } : {}) }, select: { id: true }, orderBy: { publishAt: "asc" }, take: 50 });
  let sent = 0;
  for (const a of due) sent += await dispatchAnnouncement(a.id, now);
  return { announcements: due.length, notifications: sent };
}

/**
 * Kullanıcıya gelen duyurular: yalnızca YAYINLANMIŞ ve kullanıcının o etkinlikteki rolüne/başvurusuna
 * hitap edenler. Planlanmış ya da başka role yazılmış duyuru dönmez.
 */
export async function listForViewer(user: CurrentUser, now = new Date()) {
  const keys = await viewerKeysByEvent(user);
  if (keys.size === 0) return [];
  const rows = await db.announcement.findMany({
    where: { eventId: { in: [...keys.keys()] }, publishAt: { lte: now } },
    orderBy: [{ pinned: "desc" }, { publishAt: "desc" }],
    take: 100,
    select: {
      id: true, eventId: true, title: true, body: true, audience: true, pinned: true, publishAt: true,
      event: { select: { name: true, slug: true } },
      author: { select: { firstName: true, lastName: true } },
      notifications: { where: { userId: user.id }, select: { id: true, readAt: true }, take: 1 },
    },
  });
  return rows
    .filter((a) => audienceMatches(a.audience, keys.get(a.eventId) ?? []))
    .map(({ notifications, ...a }) => ({ ...a, notificationId: notifications[0]?.id ?? null, unread: !!notifications[0] && !notifications[0].readAt }));
}

/** Organizatör görünümü: taslak ve planlananlar dahil tüm duyurular, alıcı ve okunma sayılarıyla. */
export async function listForOrganizer(user: CurrentUser, eventId: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const [rows, read] = await Promise.all([
    db.announcement.findMany({
      where: { eventId },
      orderBy: [{ publishAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
      include: { author: { select: { firstName: true, lastName: true } }, _count: { select: { notifications: true } } },
    }),
    db.notification.groupBy({ by: ["announcementId"], where: { eventId, announcementId: { not: null }, readAt: { not: null } }, _count: true }),
  ]);
  const readCount = new Map(read.map((r) => [r.announcementId, r._count]));
  return rows.map(({ _count, ...a }) => ({ ...a, recipients: _count.notifications, read: readCount.get(a.id) ?? 0 }));
}

/** Etkinlik sayfasında ziyaretçilere gösterilen duyurular: yalnızca yayınlanmış ve herkese açık olanlar. */
export const publicAnnouncements = (eventId: string, now = new Date()) =>
  db.announcement.findMany({
    where: { eventId, isPublic: true, publishAt: { lte: now } },
    orderBy: [{ pinned: "desc" }, { publishAt: "desc" }],
    take: 5,
    select: { id: true, title: true, body: true, pinned: true, publishAt: true },
  });
