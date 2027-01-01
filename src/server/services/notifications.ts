import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { isInternalPath } from "@/lib/notify-rules";

type Tx = Prisma.TransactionClient | typeof db;

export type NotifyInput = {
  userIds: string[];
  eventId?: string | null;
  /** Tür: "announcement", "reminder.<tür>", "application", "team", "training", "jam", "support", "jury", "results", "role" */
  kind: string;
  title: string;
  body?: string;
  href?: string;
  announcementId?: string;
  /** Verilirse aynı kişiye aynı anahtarla ikinci bildirim oluşturulmaz (veritabanında tekil kısıt). */
  dedupeKey?: string;
};

/**
 * Uygulama içi bildirim oluşturur ve bildirimi GERÇEKTEN yeni oluşan kullanıcıların kimliklerini
 * döndürür (mükerrer anahtar nedeniyle atlananlar dönmez; e-posta yalnızca dönenlere gönderilir).
 */
export async function notify(input: NotifyInput, tx: Tx = db): Promise<string[]> {
  const userIds = [...new Set(input.userIds)];
  if (userIds.length === 0) return [];
  if (input.href && !isInternalPath(input.href)) throw new Error(`Bildirim bağlantısı site içi olmalı: ${input.href}`);
  const rows = await tx.notification.createManyAndReturn({
    data: userIds.map((userId) => ({
      userId, eventId: input.eventId ?? null, kind: input.kind, title: input.title.slice(0, 160), body: input.body?.slice(0, 600) ?? null,
      href: input.href ?? null, announcementId: input.announcementId ?? null, dedupeKey: input.dedupeKey ?? null,
    })),
    skipDuplicates: true,
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
}

const PAGE = 20;
const select = { id: true, kind: true, title: true, body: true, href: true, readAt: true, createdAt: true, event: { select: { name: true } } } satisfies Prisma.NotificationSelect;

/** Kullanıcının bildirim kutusu (sayfalı). Herkes yalnızca kendi bildirimlerini görür. */
export async function listNotifications(user: CurrentUser, opts: { page?: number; unreadOnly?: boolean } = {}) {
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const where = { userId: user.id, ...(opts.unreadOnly ? { readAt: null } : {}) };
  const [items, total, unread] = await Promise.all([
    db.notification.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE, select }),
    db.notification.count({ where }),
    db.notification.count({ where: { userId: user.id, readAt: null } }),
  ]);
  return { items, total, unread, page, pages: Math.max(1, Math.ceil(total / PAGE)) };
}

/** Başlıktaki zil için: okunmamış sayısı ve son bildirimler. */
export async function unreadSummary(userId: string) {
  const [unread, items] = await Promise.all([
    db.notification.count({ where: { userId, readAt: null } }),
    db.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 6, select }),
  ]);
  return { unread, items };
}

/** Okundu işaretler. Koşulda kullanıcı kimliği vardır: başkasının bildirimi değiştirilemez (IDOR). */
export async function markRead(user: CurrentUser, id: string) {
  const row = await db.notification.findFirst({ where: { id, userId: user.id }, select: { href: true, readAt: true } });
  if (!row) return null;
  if (!row.readAt) await db.notification.updateMany({ where: { id, userId: user.id, readAt: null }, data: { readAt: new Date() } });
  return { href: row.href && isInternalPath(row.href) ? row.href : null };
}

export async function markAllRead(user: CurrentUser) {
  return (await db.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } })).count;
}
