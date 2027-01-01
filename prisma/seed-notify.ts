/**
 * Demo duyuruları ve bildirimleri (tamamı sentetik). Yayınlanmış duyurular için hedef kitleye
 * bildirim satırları da yazılır; bir kısmı okunmuş işaretlenir ki okunma durumu görülebilsin.
 */
import type { EventRole, PrismaClient } from "@prisma/client";

export type SeedAnnouncement = {
  title: string; body: string; audience: (EventRole | "APPLICANT")[]; isPublic?: boolean; pinned?: boolean; sendEmail?: boolean;
  /** Yayın zamanı: geçmiş = yayında, gelecek = planlı, null = taslak */
  publishAt: Date | null;
};

async function audienceIds(db: PrismaClient, eventId: string, audience: string[]) {
  const all = audience.length === 0;
  const roles = audience.filter((a) => a !== "APPLICANT") as EventRole[];
  const members = all || roles.length ? await db.eventMember.findMany({ where: { eventId, ...(all ? {} : { role: { in: roles } }) }, select: { userId: true } }) : [];
  const applicants = all || audience.includes("APPLICANT") ? await db.application.findMany({ where: { eventId, status: { notIn: ["CONFIRMED", "WITHDRAWN"] } }, select: { userId: true } }) : [];
  return [...new Set([...members, ...applicants].map((x) => x.userId))];
}

/** Etkinlikte hiç duyuru yoksa verilenleri ekler. */
export async function seedAnnouncements(db: PrismaClient, eventId: string, authorId: string, items: SeedAnnouncement[]) {
  if ((await db.announcement.count({ where: { eventId } })) > 0) return 0;
  const now = new Date();
  for (const [i, item] of items.entries()) {
    const published = !!item.publishAt && item.publishAt <= now;
    const a = await db.announcement.create({
      data: {
        eventId, authorId, title: item.title, body: item.body, audience: item.audience, isPublic: item.isPublic ?? false, pinned: item.pinned ?? false,
        sendEmail: item.sendEmail ?? false, publishAt: item.publishAt, dispatchedAt: published ? item.publishAt : null, createdAt: item.publishAt ?? now,
      },
    });
    if (!published) continue;
    const userIds = (await audienceIds(db, eventId, item.audience)).filter((u) => u !== authorId);
    await db.notification.createMany({
      skipDuplicates: true,
      data: userIds.map((userId, k) => ({
        userId, eventId, kind: "announcement", title: item.title, body: item.body.slice(0, 600), href: `/panel/duyurular?d=${a.id}`, announcementId: a.id,
        dedupeKey: `announcement:${a.id}`, createdAt: item.publishAt!,
        // Eski duyurular çoğunlukla okunmuş, sonuncusu okunmamış görünsün
        readAt: i < items.length - 2 && k % 3 !== 0 ? new Date(item.publishAt!.getTime() + (k + 1) * 900_000) : null,
      })),
    });
  }
  return items.length;
}
