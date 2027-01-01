import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { organizedEventIds } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { deletePrivateFile } from "@/lib/files";
import { purgeRateLimits } from "@/lib/rate-limit";
import { cutoff, readRetention, validateRetention, type RetentionPolicy } from "@/lib/account-rules";

function assertAdmin(user: CurrentUser) {
  if (!user.isSystemAdmin) throw new ForbiddenError();
}
const isAnyOrganizer = (user: CurrentUser) => {
  const ids = organizedEventIds(user);
  return ids === "ALL" || ids.length > 0;
};

// ─────────────────────────── Fakülte ve bölüm listeleri ───────────────────────────

/**
 * Listeler tüm etkinliklerde ortaktır.
 *  - Ekleme: herhangi bir etkinliğin organizatörü (eksik bölüm başvuruyu engellemesin).
 *  - Yeniden adlandırma, pasifleştirme, silme: yalnızca sistem yöneticisi (geçmiş başvuruları etkiler).
 * Başvurusu olan kayıt silinemez; pasifleştirilir ve yeni başvuru formunda görünmez.
 */
export function listFacultiesAdmin(user: CurrentUser) {
  if (!isAnyOrganizer(user)) throw new ForbiddenError();
  return db.faculty.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { applications: true } }, departments: { orderBy: { name: "asc" }, include: { _count: { select: { applications: true } } } } },
  });
}

const cleanName = (raw: string) => {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < 3 || name.length > 120) throw new AppError("Ad 3 ile 120 karakter arasında olmalı.");
  return name;
};
const isUnique = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

export async function addFaculty(user: CurrentUser, rawName: string, ip: string) {
  if (!isAnyOrganizer(user)) throw new ForbiddenError();
  const name = cleanName(rawName);
  try {
    const f = await db.faculty.create({ data: { name } });
    await audit({ actorId: user.id, action: "faculty.create", entity: "Faculty", entityId: f.id, ip, meta: { name } });
    return f.id;
  } catch (e) {
    if (isUnique(e)) throw new AppError("Bu adla bir fakülte zaten var.");
    throw e;
  }
}

export async function addDepartment(user: CurrentUser, facultyId: string, rawName: string, ip: string) {
  if (!isAnyOrganizer(user)) throw new ForbiddenError();
  const name = cleanName(rawName);
  if (!(await db.faculty.findUnique({ where: { id: facultyId }, select: { id: true } }))) throw new NotFoundError("Fakülte bulunamadı.");
  try {
    const d = await db.department.create({ data: { facultyId, name } });
    await audit({ actorId: user.id, action: "department.create", entity: "Department", entityId: d.id, ip, meta: { name } });
    return d.id;
  } catch (e) {
    if (isUnique(e)) throw new AppError("Bu fakültede aynı adla bir bölüm zaten var.");
    throw e;
  }
}

export async function updateFaculty(user: CurrentUser, id: string, input: { name: string; isActive: boolean }, ip: string) {
  assertAdmin(user);
  try {
    await db.faculty.update({ where: { id }, data: { name: cleanName(input.name), isActive: input.isActive } });
  } catch (e) {
    if (isUnique(e)) throw new AppError("Bu adla bir fakülte zaten var.");
    if ((e as { code?: string }).code === "P2025") throw new NotFoundError("Fakülte bulunamadı.");
    throw e;
  }
  await audit({ actorId: user.id, action: "faculty.update", entity: "Faculty", entityId: id, ip, meta: { isActive: input.isActive } });
}

export async function updateDepartment(user: CurrentUser, id: string, input: { name: string; isActive: boolean }, ip: string) {
  assertAdmin(user);
  try {
    await db.department.update({ where: { id }, data: { name: cleanName(input.name), isActive: input.isActive } });
  } catch (e) {
    if (isUnique(e)) throw new AppError("Bu fakültede aynı adla bir bölüm zaten var.");
    if ((e as { code?: string }).code === "P2025") throw new NotFoundError("Bölüm bulunamadı.");
    throw e;
  }
  await audit({ actorId: user.id, action: "department.update", entity: "Department", entityId: id, ip, meta: { isActive: input.isActive } });
}

/** Yalnızca hiç başvuruda kullanılmamış kayıt silinir (veritabanı kısıtı da bunu zorlar). */
export async function deleteFaculty(user: CurrentUser, id: string, ip: string) {
  assertAdmin(user);
  const f = await db.faculty.findUnique({ where: { id }, select: { _count: { select: { applications: true, departments: true } } } });
  if (!f) throw new NotFoundError("Fakülte bulunamadı.");
  if (f._count.applications > 0) throw new AppError("Bu fakülteyle yapılmış başvurular var; silmek yerine pasifleştir.");
  if (f._count.departments > 0) throw new AppError("Önce fakültenin bölümlerini sil.");
  await db.faculty.delete({ where: { id } });
  await audit({ actorId: user.id, action: "faculty.delete", entity: "Faculty", entityId: id, ip });
}

export async function deleteDepartment(user: CurrentUser, id: string, ip: string) {
  assertAdmin(user);
  const d = await db.department.findUnique({ where: { id }, select: { _count: { select: { applications: true } } } });
  if (!d) throw new NotFoundError("Bölüm bulunamadı.");
  if (d._count.applications > 0) throw new AppError("Bu bölümle yapılmış başvurular var; silmek yerine pasifleştir.");
  await db.department.delete({ where: { id } });
  await audit({ actorId: user.id, action: "department.delete", entity: "Department", entityId: id, ip });
}

// ─────────────────────────── Veri saklama ve silme ───────────────────────────

const RETENTION_KEY = "retention";
const RETENTION_RUN_KEY = "retention.lastRun";

export async function getRetention(): Promise<RetentionPolicy> {
  const row = await db.systemSetting.findUnique({ where: { key: RETENTION_KEY } });
  return readRetention(row?.value);
}

export async function saveRetention(user: CurrentUser, input: Record<string, unknown>, ip: string) {
  assertAdmin(user);
  const r = validateRetention(input);
  if (!r.ok) throw new AppError(Object.values(r.errors)[0]);
  await db.systemSetting.upsert({ where: { key: RETENTION_KEY }, create: { key: RETENTION_KEY, value: r.value, updatedById: user.id }, update: { value: r.value, updatedById: user.id } });
  await audit({ actorId: user.id, action: "retention.update", entity: "SystemSetting", entityId: RETENTION_KEY, ip, meta: r.value });
  return r.value;
}

/**
 * Saklama süresi dolan kişisel veriyi siler. Tekrar çalıştırılabilir: her adım yalnızca süresi dolmuş ve
 * henüz silinmemiş kayıtlara dokunur.
 *  - Arşivlenmiş etkinliklerin transkript dosyaları (dosya içeriği silinir; kayıt "silindi" olarak kalır)
 *  - Gönderilmiş e-postaların içeriği, giriş denemeleri, kapanmış oturumlar, kullanılmış bağlantılar, eski denetim kayıtları
 */
export async function runRetention(now = new Date()) {
  const policy = await getRetention();
  const stale = await db.storedFile.findMany({
    where: {
      kind: "transcript", purgedAt: null,
      application: { event: { status: "ARCHIVED", updatedAt: { lt: cutoff(now, policy.transcriptDays) } } },
    },
    select: { id: true, storedName: true },
    take: 200,
  });
  for (const f of stale) {
    // Önce kayıt işaretlenir: işaretlenen dosya artık hiçbir istekte sunulmaz; sonra içerik diskten silinir.
    await db.storedFile.update({ where: { id: f.id }, data: { purgedAt: now } });
    await deletePrivateFile(f.storedName);
  }
  const [emails, logins, sessions, tokens, audits] = await Promise.all([
    db.emailOutbox.deleteMany({ where: { status: { in: ["SENT", "SKIPPED"] }, createdAt: { lt: cutoff(now, policy.emailDays) } } }),
    db.loginAttempt.deleteMany({ where: { createdAt: { lt: cutoff(now, policy.loginAttemptDays) } } }),
    db.session.deleteMany({ where: { OR: [{ expiresAt: { lt: cutoff(now, policy.sessionDays) } }, { revokedAt: { lt: cutoff(now, policy.sessionDays) } }] } }),
    db.authToken.deleteMany({ where: { expiresAt: { lt: cutoff(now, policy.sessionDays) } } }),
    db.auditLog.deleteMany({ where: { createdAt: { lt: cutoff(now, policy.auditDays) } } }),
  ]);
  await purgeRateLimits(now);
  const result = { transcripts: stale.length, emails: emails.count, loginAttempts: logins.count, sessions: sessions.count, tokens: tokens.count, auditLogs: audits.count };
  await db.systemSetting.upsert({
    where: { key: RETENTION_RUN_KEY },
    create: { key: RETENTION_RUN_KEY, value: { at: now.toISOString(), ...result } },
    update: { value: { at: now.toISOString(), ...result } },
  });
  if (Object.values(result).some((n) => n > 0)) await audit({ action: "retention.run", entity: "SystemSetting", entityId: RETENTION_KEY, meta: result });
  return result;
}

/** Zamanlayıcı dakikada bir çağırır; saklama işi günde bir kez çalışır. */
export async function runRetentionIfDue(now = new Date()) {
  const last = await lastRetentionRun();
  if (last && now.getTime() - last.at.getTime() < 24 * 60 * 60 * 1000) return "bekliyor";
  return runRetention(now);
}

export async function lastRetentionRun() {
  const row = await db.systemSetting.findUnique({ where: { key: RETENTION_RUN_KEY } });
  const v = row?.value as Record<string, unknown> | null | undefined;
  if (!v || typeof v.at !== "string") return null;
  return { at: new Date(v.at), counts: v as Record<string, number | string> };
}

export async function runRetentionNow(user: CurrentUser, ip: string) {
  assertAdmin(user);
  const r = await runRetention();
  await audit({ actorId: user.id, action: "retention.run_manual", entity: "SystemSetting", entityId: RETENTION_KEY, ip });
  return r;
}

// ─────────────────────────── Denetim kayıtları ───────────────────────────

export const AUDIT_PAGE = 40;

export async function listAudit(user: CurrentUser, filter: { q?: string; group?: string; page?: number }) {
  assertAdmin(user);
  const q = filter.q?.trim().slice(0, 80);
  const group = filter.group && /^[a-z_]{2,30}$/.test(filter.group) ? filter.group : undefined;
  const where: Prisma.AuditLogWhereInput = {
    ...(group ? { action: { startsWith: `${group}.` } } : {}),
    ...(q ? { OR: [{ action: { contains: q.toLowerCase() } }, { actor: { email: { contains: q.toLowerCase() } } }, { entityId: q }] } : {}),
  };
  const page = Math.max(1, Math.floor(filter.page ?? 1));
  const [total, rows, groups] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({
      where, orderBy: { createdAt: "desc" }, skip: (page - 1) * AUDIT_PAGE, take: AUDIT_PAGE,
      select: { id: true, action: true, entity: true, entityId: true, ip: true, createdAt: true, meta: true, actor: { select: { firstName: true, lastName: true, email: true } } },
    }),
    db.$queryRaw<{ grp: string; n: bigint }[]>`SELECT split_part("action", '.', 1) AS grp, count(*) AS n FROM "AuditLog" GROUP BY 1 ORDER BY 2 DESC LIMIT 30`,
  ]);
  return { total, page, pages: Math.max(1, Math.ceil(total / AUDIT_PAGE)), rows, groups: groups.map((g) => ({ group: g.grp, count: Number(g.n) })) };
}
