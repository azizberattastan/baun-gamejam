import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { assertEventRole } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { AppError, NotFoundError } from "@/lib/errors";
import { saveBrandImage } from "@/lib/files";

/**
 * Etkinlik sayfası içerikleri: sponsorlar ve sık sorulan sorular.
 * Her işlem etkinlik organizatörlüğü ister; kayıt başka etkinliğe aitse "bulunamadı" döner (IDOR).
 */

export type SponsorInput = {
  name: string; tier: string; url: string | null; sortOrder: number; isPublic: boolean;
  cashAmount: number | null; inKindNote: string | null; inKindValue: number | null;
};

function checkSponsor(i: SponsorInput) {
  if (i.name.length < 2 || i.name.length > 100) throw new AppError("Sponsor adı 2 ile 100 karakter arasında olmalı.");
  if (i.tier.length < 2 || i.tier.length > 40) throw new AppError("Kategori 2 ile 40 karakter arasında olmalı.");
  if (i.url && !/^https:\/\/[^\s<>"']{3,190}$/i.test(i.url)) throw new AppError("Bağlantı https:// ile başlamalı.");
  if (!Number.isInteger(i.sortOrder) || i.sortOrder < 0 || i.sortOrder > 999) throw new AppError("Sıra 0 ile 999 arasında olmalı.");
  if (i.inKindValue !== null && !i.inKindNote) throw new AppError("Ayni desteğin ne olduğunu yaz (ör. 30 kişilik öğle yemeği).");
}
const money = (n: number | null) => (n === null ? null : new Prisma.Decimal(n));

export async function saveSponsor(user: CurrentUser, eventId: string, id: string | null, input: SponsorInput, logo: File | null, removeLogo: boolean, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  checkSponsor(input);
  if (id) {
    const existing = await db.sponsor.findUnique({ where: { id }, select: { eventId: true } });
    if (!existing || existing.eventId !== eventId) throw new NotFoundError("Sponsor bulunamadı.");
  }
  const file = logo && logo.size > 0 ? await saveBrandImage(logo, user.id, 600) : null;
  const data = {
    name: input.name, tier: input.tier, url: input.url, sortOrder: input.sortOrder, isPublic: input.isPublic,
    cashAmount: money(input.cashAmount), inKindNote: input.inKindNote, inKindValue: money(input.inKindValue),
    ...(file ? { logoFileId: file.id } : removeLogo ? { logoFileId: null } : {}),
  };
  const row = id ? await db.sponsor.update({ where: { id }, data }) : await db.sponsor.create({ data: { ...data, eventId } });
  // Tutarlar denetim kaydına yazılır: bütçeyi etkileyen değişiklik izlenebilir olmalı.
  await audit({ actorId: user.id, action: id ? "sponsor.update" : "sponsor.create", entity: "Sponsor", entityId: row.id, ip, meta: { cash: input.cashAmount, inKind: input.inKindValue } });
  return row.id;
}

export async function deleteSponsor(user: CurrentUser, eventId: string, id: string, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const r = await db.sponsor.deleteMany({ where: { id, eventId } });
  if (r.count === 0) throw new NotFoundError("Sponsor bulunamadı.");
  await audit({ actorId: user.id, action: "sponsor.delete", entity: "Sponsor", entityId: id, ip });
}

export type FaqInput = { question: string; answer: string; sortOrder: number };

export async function saveFaq(user: CurrentUser, eventId: string, id: string | null, input: FaqInput, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  if (input.question.length < 5 || input.question.length > 200) throw new AppError("Soru 5 ile 200 karakter arasında olmalı.");
  if (input.answer.length < 5 || input.answer.length > 1500) throw new AppError("Cevap 5 ile 1500 karakter arasında olmalı.");
  if (!Number.isInteger(input.sortOrder) || input.sortOrder < 0 || input.sortOrder > 999) throw new AppError("Sıra 0 ile 999 arasında olmalı.");
  if (id) {
    const r = await db.faqItem.updateMany({ where: { id, eventId }, data: input });
    if (r.count === 0) throw new NotFoundError("Soru bulunamadı.");
  } else {
    if ((await db.faqItem.count({ where: { eventId } })) >= 40) throw new AppError("Bir etkinlikte en fazla 40 soru olabilir.");
    id = (await db.faqItem.create({ data: { ...input, eventId } })).id;
  }
  await audit({ actorId: user.id, action: "faq.save", entity: "FaqItem", entityId: id, ip });
  return id;
}

export async function deleteFaq(user: CurrentUser, eventId: string, id: string, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const r = await db.faqItem.deleteMany({ where: { id, eventId } });
  if (r.count === 0) throw new NotFoundError("Soru bulunamadı.");
  await audit({ actorId: user.id, action: "faq.delete", entity: "FaqItem", entityId: id, ip });
}

/** Yönetim paneli için: tutarlar dahil tüm sponsor alanları (yalnızca organizatör). */
export async function listSponsorsAdmin(user: CurrentUser, eventId: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  return db.sponsor.findMany({ where: { eventId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
}

/**
 * Öğrenci durumunun doğrulanması: OBS entegrasyonu olmadığından organizatör transkripti inceleyip
 * "öğrencilik doğrulandı" işaretini kendisi koyar ya da kaldırır. Kim, ne zaman yaptı kayda geçer.
 */
export async function setStudentVerified(user: CurrentUser, applicationId: string, verified: boolean, ip: string) {
  const app = await db.application.findUnique({ where: { id: applicationId }, select: { eventId: true, studentVerified: true } });
  // Yetkisiz kullanıcıya başvurunun varlığı da sızdırılmaz.
  if (!app) throw new NotFoundError("Başvuru bulunamadı.");
  try {
    assertEventRole(user, app.eventId, ["ORGANIZER"]);
  } catch {
    throw new NotFoundError("Başvuru bulunamadı.");
  }
  if (app.studentVerified === verified) return;
  await db.application.update({ where: { id: applicationId }, data: { studentVerified: verified } });
  await audit({ actorId: user.id, action: verified ? "application.student_verify" : "application.student_unverify", entity: "Application", entityId: applicationId, ip });
}
