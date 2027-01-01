/**
 * Demo belgeleri (tamamı sentetik). Metin ve numara uygulamanın kendi kural modülüyle üretilir.
 */
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { activeKeyOf, certificateNumber, composeCertificate, dateRange, defaultTemplate, type CertificateKindKey, type CertificateTemplateData } from "../src/lib/certificate-rules";
import { placeLabel } from "../src/lib/jury-rules";

const SIGNERS = { signer1Name: "Deniz Organizatör", signer1Title: "Etkinlik Koordinatörü", signer2Name: "Ece Koordinatör", signer2Title: "Düzenleme Kurulu" };

/** Etkinliğe imzalı şablonlar ekler (yoksa). */
export async function seedCertificateTemplates(db: PrismaClient, eventId: string, over: Partial<Record<CertificateKindKey, Partial<CertificateTemplateData>>> = {}) {
  for (const kind of ["PARTICIPANT", "INSTRUCTOR", "ASSISTANT_INSTRUCTOR", "JURY", "AWARD"] as const) {
    const data = { ...defaultTemplate(kind), ...SIGNERS, ...over[kind] };
    await db.certificateTemplate.upsert({ where: { eventId_kind: { eventId, kind } }, update: {}, create: { eventId, kind, ...data } });
  }
}

/** Tamamlanmış etkinlik için katılım, jüri ve ödül belgeleri; biri iptal edilip yeniden verilmiş. Etkinlikte belge varsa hiçbir şey yapmaz. */
export async function seedArchiveCertificates(db: PrismaClient, eventId: string, organizerId: string, issuedAt: Date) {
  if ((await db.certificate.count({ where: { eventId } })) > 0) return 0;
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId }, include: { activeTheme: true, certificateTemplates: true } });
  const vars = { etkinlik: event.name, yil: String(event.year), tarihler: dateRange(event.trainingStart!, event.jamEnd!) };
  const person = { select: { id: true, firstName: true, lastName: true } } as const;
  const issue = async (kind: CertificateKindKey, p: { id: string; firstName: string; lastName: string }, refKey: string, extra: Record<string, string>, revoked?: { at: Date; reason: string }) => {
    const t = event.certificateTemplates.find((x) => x.kind === kind)!;
    const name = `${p.firstName} ${p.lastName}`;
    const c = composeCertificate({ ...t, design: t.design as "arcade" }, event.activeTheme, { ...vars, ad_soyad: name, ...extra });
    await db.certificate.create({
      data: {
        number: certificateNumber(event.year, randomBytes(11)), eventId, userId: p.id, kind, refKey, recipientName: name, ...c, issuedById: organizerId, issuedAt,
        activeKey: revoked ? null : activeKeyOf(eventId, p.id, kind, refKey), ...(revoked ? { revokedAt: revoked.at, revokedById: organizerId, revokeReason: revoked.reason } : {}),
      },
    });
  };
  const members = await db.teamMember.findMany({ where: { eventId }, orderBy: { userId: "asc" }, select: { user: person, team: { select: { name: true } } } });
  for (const [i, m] of members.entries()) {
    if (i === 0) await issue("PARTICIPANT", m.user, "", { takim: m.team.name }, { at: new Date(issuedAt.getTime() + 2 * 86_400_000), reason: "Belgede takım adı eksikti; düzeltilerek yeniden verildi." });
    await issue("PARTICIPANT", m.user, "", { takim: m.team.name });
  }
  const jurors = await db.eventMember.findMany({ where: { eventId, role: "JURY" }, select: { user: person } });
  for (const j of jurors) {
    const n = await db.juryEvaluation.count({ where: { eventId, jurorId: j.user.id, status: "SUBMITTED" } });
    if (n) await issue("JURY", j.user, "", { oyun_sayisi: String(n) });
  }
  const awards = await db.award.findMany({ where: { category: { eventId } }, include: { category: true, game: { include: { team: { include: { members: { select: { user: person } } } } } } } });
  for (const a of awards) for (const m of a.game.team.members) {
    await issue("AWARD", m.user, a.id, { odul: a.category.kind === "RANKING" ? `${a.category.name} – ${placeLabel(a.place)}` : a.category.name, oyun: a.game.title, takim: a.game.team.name });
  }
  return db.certificate.count({ where: { eventId } });
}
