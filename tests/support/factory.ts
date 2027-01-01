/**
 * Entegrasyon testleri için sentetik veri üreticileri. Her test dosyası kendi `run` kimliğiyle
 * veri oluşturur ve `cleanup()` ile yalnızca kendi verisini siler.
 */
import { Prisma, type ApplicantCategory, type ApplicationStatus, type EventRole } from "@prisma/client";
import type { CurrentUser } from "@/lib/auth/session";

// Servislerle aynı istemci kullanılır (yerel gömülü veritabanı tek oturum paylaşır).
export { db } from "@/lib/db";
import { db } from "@/lib/db";
export const IP = "127.0.0.1";
export const DAY = 86_400_000;

export function createFactory(prefix: string) {
  const run = `${prefix}${Date.now()}`;
  const userIds: string[] = [];
  const eventIds: string[] = [];
  let seq = 0;

  async function user(key: string, extra: Partial<Prisma.UserUncheckedCreateInput> = {}) {
    const u = await db.user.create({
      data: { email: `${run}.${key}@ogr.balikesir.edu.tr`, firstName: key, lastName: "Test", passwordHash: "x", emailVerifiedAt: new Date(), ...extra },
    });
    userIds.push(u.id);
    return u.id;
  }

  /** Servislerin beklediği oturum kullanıcısı; roller çağrı anında veritabanından okunur (gerçek istekteki gibi). */
  async function as(id: string): Promise<CurrentUser> {
    return db.user.findUniqueOrThrow({
      where: { id },
      select: {
        id: true, email: true, firstName: true, lastName: true, phone: true, studentNo: true, isSystemAdmin: true, isActive: true,
        mustChangePassword: true, emailVerifiedAt: true, memberships: { select: { eventId: true, role: true } },
      },
    });
  }

  async function event(slug: string, data: Partial<Prisma.EventUncheckedCreateInput> = {}) {
    const e = await db.event.create({
      data: {
        slug: `${run}-${slug}`, name: `Test ${slug}`, year: 2030, description: "entegrasyon testi", location: "Lab", contactEmail: "t@example.com",
        status: "PUBLISHED", applicationStart: new Date(Date.now() - DAY), applicationEnd: new Date(Date.now() + DAY), ...data,
      },
    });
    eventIds.push(e.id);
    return e.id;
  }

  const member = (eventId: string, userId: string, role: EventRole) => db.eventMember.create({ data: { eventId, userId, role } });

  async function application(eventId: string, userId: string, over: { category?: ApplicantCategory; status?: ApplicationStatus } = {}) {
    const fac = await db.faculty.findFirstOrThrow({ include: { departments: true } });
    const n = `${run}${++seq}`;
    const file = await db.storedFile.create({
      data: { ownerId: userId, kind: "transcript", originalName: "t.pdf", storedName: `${n}.pdf`, mimeType: "application/pdf", size: 10, sha256: "x" },
    });
    const a = await db.application.create({
      data: {
        eventId, userId, fullName: "Test Aday", studentNo: n, phone: "05550000000", email: `${n}@ogr.balikesir.edu.tr`,
        facultyId: fac.id, departmentId: fac.departments[0].id, classYear: 3, gpa: new Prisma.Decimal("3.00"),
        category: over.category ?? "PROGRAMMER", status: over.status ?? "SUBMITTED", transcriptFileId: file.id,
      },
    });
    return a.id;
  }

  /** Katılımı onaylanmış katılımcı: başvuru CONFIRMED + KATILIMCI rolü. */
  async function participant(eventId: string, key: string, category: ApplicantCategory) {
    const id = await user(key);
    await application(eventId, id, { category, status: "CONFIRMED" });
    await member(eventId, id, "PARTICIPANT");
    return id;
  }

  async function cleanup() {
    await db.earning.deleteMany({ where: { training: { eventId: { in: eventIds } } } });
    await db.application.deleteMany({ where: { eventId: { in: eventIds } } });
    await db.storedFile.deleteMany({ where: { ownerId: { in: userIds } } });
    await db.event.deleteMany({ where: { id: { in: eventIds } } });
    await db.emailOutbox.deleteMany({ where: { to: { startsWith: run } } });
    await db.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
  }

  return { run, user, as, event, member, application, participant, cleanup };
}
