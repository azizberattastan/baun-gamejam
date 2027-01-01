import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { appUrl } from "@/lib/email";
import { allowedEmailDomains } from "@/lib/env";
import { AppError, NotFoundError } from "@/lib/errors";
import { saveTranscript } from "@/lib/files";
import type { CurrentUser } from "@/lib/auth/session";
import { OPTIONAL_FIELD_KEYS, type ApplicationInput } from "@/lib/validation";
import { sendMail } from "./mailer";
import { notify } from "./notifications";

export function isUniversityEmail(email: string) {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  return allowedEmailDomains.includes(domain);
}

/** Başvuru açık mı ve kullanıcı başvurabilir mi? Formu göstermeden önce ve kayıtta kontrol edilir. */
export async function getApplicationContext(slug: string, user: CurrentUser) {
  const event = await db.event.findFirst({
    where: { slug, status: "PUBLISHED" },
    select: {
      id: true, slug: true, name: true, year: true, applicationStart: true, applicationEnd: true,
      activeTheme: { select: { primaryColor: true, accentColor: true, fontFamily: true } },
      applicationFields: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!event) throw new NotFoundError("Etkinlik bulunamadı.");

  const now = new Date();
  const isOpen = now >= event.applicationStart && now <= event.applicationEnd;
  const existing = await db.application.findUnique({
    where: { eventId_userId: { eventId: event.id, userId: user.id } },
    include: { faculty: true, department: true, transcriptFile: { select: { originalName: true, size: true } } },
  });
  return { event, isOpen, existing };
}

export const listFaculties = () =>
  db.faculty.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, include: { departments: { where: { isActive: true }, orderBy: { name: "asc" } } } });

/**
 * Başvuru oluşturma/güncelleme.
 * - Yalnızca doğrulanmış üniversite e-postası (BAÜN öğrencisi şartı).
 * - Başvuru süresi dışında değişiklik yok.
 * - Mükerrer başvuru: (eventId,userId) ve (eventId,studentNo) benzersiz indeksleri — eş zamanlı
 *   iki istek gelse bile veritabanı ikincisini reddeder (P2002).
 * - Önceki yıllarda reddedilmiş başvuru tespit edilir (değerlendirmede öncelik için işaretlenir).
 */
export async function submitApplication(
  user: CurrentUser,
  slug: string,
  input: ApplicationInput,
  transcript: File | null,
  ip: string,
) {
  if (!isUniversityEmail(user.email)) throw new AppError("Başvuru için üniversite e-posta adresi gerekir.");
  if (!user.emailVerifiedAt) throw new AppError("Başvurmadan önce e-posta adresinizi doğrulamalısınız.");

  const { event, isOpen, existing } = await getApplicationContext(slug, user);
  if (!isOpen) throw new AppError("Bu etkinliğin başvuru dönemi açık değil.");
  if (existing && !["SUBMITTED", "UNDER_REVIEW"].includes(existing.status)) {
    throw new AppError("Başvurunuz değerlendirildiği için artık güncellenemez.");
  }

  // Dinamik alan ayarları: zorunlu işaretli isteğe bağlı alanlar boş olamaz, gizli alanlar kaydedilmez.
  const cfg = new Map(event.applicationFields.map((f) => [f.key, f]));
  const optional: Partial<Record<(typeof OPTIONAL_FIELD_KEYS)[number], string | null>> = {};
  for (const key of OPTIONAL_FIELD_KEYS) {
    const c = cfg.get(key);
    const visible = c ? c.visible : true;
    if (!visible) {
      optional[key] = null;
      continue;
    }
    if (c?.required && !input[key]) throw new AppError(`"${c.label}" alanı bu etkinlik için zorunludur.`);
    optional[key] = input[key] ?? null;
  }

  const dept = await db.department.findUnique({ where: { id: input.departmentId } });
  if (!dept || dept.facultyId !== input.facultyId) throw new AppError("Bölüm seçilen fakülteye ait değil.");
  if (!dept.isActive) throw new AppError("Seçilen bölüm artık listede değil; lütfen bölümünü yeniden seç.");

  if (!existing && !transcript?.size) throw new AppError("Transkript dosyası zorunludur.");
  const file = transcript && transcript.size > 0 ? await saveTranscript(transcript, user.id) : null;

  const data = {
    fullName: input.fullName,
    studentNo: input.studentNo,
    phone: input.phone,
    email: user.email,
    facultyId: input.facultyId,
    departmentId: input.departmentId,
    classYear: input.classYear,
    gpa: new Prisma.Decimal(input.gpa.toFixed(2)),
    category: input.category,
    ...optional,
  };

  try {
    const app = await db.$transaction(async (tx) => {
      const saved = existing
        ? await tx.application.update({
            where: { id: existing.id },
            data: { ...data, ...(file ? { transcriptFileId: file.id } : {}) },
          })
        : await tx.application.create({
            data: { ...data, eventId: event.id, userId: user.id, transcriptFileId: file!.id },
          });
      await tx.user.update({ where: { id: user.id }, data: { phone: input.phone, studentNo: input.studentNo } });
      await audit(
        { actorId: user.id, action: existing ? "application.update" : "application.create", entity: "Application", entityId: saved.id, ip },
        tx,
      );
      return saved;
    });

    if (!existing) {
      await sendMail("application_received", { to: user.email, eventId: event.id, vars: { ad: user.firstName, etkinlik: event.name, link: appUrl("/panel") } });
      await notify({ userIds: [user.id], eventId: event.id, kind: "application", title: `${event.name}: başvurun alındı`, body: "Başvuru süresi bitene kadar bilgilerini güncelleyebilirsin.", href: "/panel" });
    }
    return app;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const target = String(err.meta?.target ?? "");
      if (target.includes("studentNo") && target.includes("eventId")) {
        throw new AppError("Bu öğrenci numarasıyla bu etkinliğe zaten başvuru yapılmış.");
      }
      if (target.includes("studentNo")) throw new AppError("Bu öğrenci numarası başka bir hesapta kayıtlı.");
      throw new AppError("Bu etkinliğe zaten başvurdunuz.");
    }
    throw err;
  }
}

/** Kullanıcının daha önceki etkinliklerde reddedilmiş başvurusu var mı (öncelik kuralı için). */
export async function previouslyRejected(studentNo: string, currentEventId: string) {
  return db.application.count({
    where: { studentNo, status: "REJECTED", NOT: { eventId: currentEventId } },
  });
}

export function listMyApplications(userId: string) {
  return db.application.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, status: true, category: true, createdAt: true, updatedAt: true, confirmDeadline: true,
      event: { select: { slug: true, name: true, year: true, applicationEnd: true, activeTheme: { select: { primaryColor: true } } } },
    },
  });
}
