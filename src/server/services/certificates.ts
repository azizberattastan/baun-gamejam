import "server-only";
import { randomBytes } from "node:crypto";
import { Prisma, type CertificateTemplate } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { assertEventRole, hasEventRole } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { renderCertificatePdf } from "@/lib/certificate-pdf";
import {
  CERTIFICATE_KINDS, CERTIFICATE_META, activeKeyOf, certificateNumber, composeCertificate, dateRange, defaultTemplate, ineligibleReason, normalizeNumber, trNumber,
  validateCertificateTemplate, type CertificateKindKey, type CertificateStyle, type CertificateTemplateData, type Facts,
} from "@/lib/certificate-rules";
import { appUrl } from "@/lib/email";
import { AppError, NotFoundError } from "@/lib/errors";
import { placeLabel, resultsVisible } from "@/lib/jury-rules";
import { sendMailMany } from "./mailer";
import { notify } from "./notifications";
import { attendanceSummary } from "./training";

// ─────────────────────────── Şablonlar ───────────────────────────

const toData = (r: CertificateTemplate): CertificateTemplateData => ({
  enabled: r.enabled, title: r.title, body: r.body, design: r.design === "classic" ? "classic" : "arcade", signer1Name: r.signer1Name, signer1Title: r.signer1Title,
  signer2Name: r.signer2Name, signer2Title: r.signer2Title, minAttendance: r.minAttendance, requireSubmission: r.requireSubmission, minCount: r.minCount, autoIssue: r.autoIssue,
});

async function templateFor(eventId: string, kind: CertificateKindKey): Promise<CertificateTemplateData> {
  const row = await db.certificateTemplate.findUnique({ where: { eventId_kind: { eventId, kind } } });
  return row ? toData(row) : defaultTemplate(kind);
}

export async function saveCertificateTemplate(user: CurrentUser, eventId: string, kind: CertificateKindKey, input: CertificateTemplateData, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const err = validateCertificateTemplate(kind, input);
  if (err) throw new AppError(err);
  const data = { ...input, title: input.title.trim(), body: input.body.trim() };
  await db.certificateTemplate.upsert({ where: { eventId_kind: { eventId, kind } }, update: data, create: { ...data, eventId, kind } });
  await audit({ actorId: user.id, action: "certificate.template", entity: "Event", entityId: eventId, ip, meta: { kind, autoIssue: input.autoIssue } });
}

// ─────────────────────────── Koşul değerlendirme ───────────────────────────

export type Candidate = { userId: string; name: string; refKey: string; detail: string; vars: Record<string, string>; reason: string | null };

const eventSelect = {
  id: true, name: true, year: true, status: true, applicationStart: true, trainingStart: true, trainingEnd: true, jamStart: true, jamEnd: true, resultsAt: true, resultsFinalizedAt: true,
  attendanceThreshold: true, activeTheme: { select: { primaryColor: true, accentColor: true } },
} satisfies Prisma.EventSelect;
type EventRow = Prisma.EventGetPayload<{ select: typeof eventSelect }>;
const personSelect = { id: true, firstName: true, lastName: true } as const;
const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();

/** Bir belge türü için adaylar: kim, hangi değerlerle, koşulu sağlıyor mu (sağlamıyorsa nedeni). */
async function candidatesFor(event: EventRow, kind: CertificateKindKey, t: CertificateTemplateData, now: Date): Promise<Candidate[]> {
  const start = event.trainingStart ?? event.jamStart ?? event.applicationStart;
  const end = event.jamEnd ?? event.trainingEnd;
  const base = { etkinlik: event.name, yil: String(event.year), tarihler: dateRange(start, end ?? start) };
  const make = (p: { id: string; firstName: string; lastName: string }, refKey: string, detail: string, extra: Record<string, string>, facts: Facts): Candidate => ({
    userId: p.id, name: fullName(p), refKey, detail, vars: { ...base, ad_soyad: fullName(p), ...extra }, reason: ineligibleReason(kind, t, event.attendanceThreshold, facts),
  });

  if (kind === "PARTICIPANT") {
    const [summary, teams] = await Promise.all([
      attendanceSummary(event.id),
      db.teamMember.findMany({ where: { eventId: event.id }, select: { userId: true, team: { select: { name: true, game: { select: { title: true, finalSubmissionId: true } } } } } }),
    ]);
    const teamOf = new Map(teams.map((m) => [m.userId, m.team]));
    return summary.rows.map((p) => {
      const team = teamOf.get(p.id);
      return make(p, "", `Devam: %${trNumber(p.rate)}${team ? ` · ${team.name}` : ""}`,
        { devam_orani: trNumber(p.rate), oturum_sayisi: String(summary.sessions), takim: team?.name ?? "—", oyun: team?.game?.title ?? "—" },
        { timeReached: !!end && now > end, attendance: p.rate, submitted: !!team?.game?.finalSubmissionId });
    });
  }

  if (kind === "INSTRUCTOR" || kind === "ASSISTANT_INSTRUCTOR") {
    // Yalnızca yapılmış (başlamış) eğitimler sayılır; süre onaylandıysa gerçekleşen, yoksa planlanan süredir.
    const rows = await db.trainingInstructor.findMany({
      where: { role: kind, training: { eventId: event.id, startsAt: { lte: now } }, user: { memberships: { some: { eventId: event.id } } } },
      orderBy: { training: { startsAt: "asc" } },
      select: { user: { select: personSelect }, training: { select: { title: true, plannedMinutes: true, actualMinutes: true, durationApprovedAt: true } } },
    });
    const byUser = new Map<string, typeof rows>();
    for (const r of rows) byUser.set(r.user.id, [...(byUser.get(r.user.id) ?? []), r]);
    const last = event.trainingEnd ?? event.jamStart ?? end;
    return [...byUser.values()].map((list) => {
      const minutes = list.reduce((s, r) => s + (r.training.durationApprovedAt && r.training.actualMinutes !== null ? r.training.actualMinutes : r.training.plannedMinutes), 0);
      const hours = trNumber(minutes / 60);
      return make(list[0].user, "", `${list.length} eğitim · ${hours} saat`, { egitim_sayisi: String(list.length), egitim_saati: hours, egitimler: list.map((r) => r.training.title).join(", ") }, { timeReached: !!last && now > last, count: list.length });
    });
  }

  if (kind === "JURY") {
    const [jurors, counts] = await Promise.all([
      db.eventMember.findMany({ where: { eventId: event.id, role: "JURY" }, orderBy: { createdAt: "asc" }, select: { user: { select: personSelect } } }),
      db.juryEvaluation.groupBy({ by: ["jurorId"], where: { eventId: event.id, status: "SUBMITTED" }, _count: true }),
    ]);
    return jurors.map(({ user }) => {
      const n = counts.find((c) => c.jurorId === user.id)?._count ?? 0;
      return make(user, "", `${n} onaylı değerlendirme`, { oyun_sayisi: String(n) }, { timeReached: !!event.jamEnd && now > event.jamEnd, count: n });
    });
  }

  // Ödül: açıklanmadan önce kazananlar organizatör dışında kimseye sızmasın diye aday listesi de boştur
  if (!resultsVisible(event, now)) return [];
  const awards = await db.award.findMany({
    where: { category: { eventId: event.id } }, orderBy: [{ category: { sortOrder: "asc" } }, { place: "asc" }],
    select: { id: true, place: true, category: { select: { name: true, kind: true } }, game: { select: { title: true, team: { select: { name: true, members: { select: { user: { select: personSelect } } } } } } } },
  });
  return awards.flatMap((a) => {
    const odul = a.category.kind === "RANKING" ? `${a.category.name} – ${placeLabel(a.place)}` : a.category.name;
    return a.game.team.members.map(({ user }) => make(user, a.id, `${odul} · ${a.game.title}`, { odul, oyun: a.game.title, takim: a.game.team.name }, { timeReached: true }));
  });
}

// ─────────────────────────── Belge verme ───────────────────────────

type Issued = { id: string; number: string; userId: string; title: string };

/**
 * Belgeleri yazar. Kişi/tür/ödül başına tek geçerli belge veritabanı kısıtıyla (activeKey) garanti edilir:
 * iki organizatör ya da görev aynı anda verse de ikinci kayıt sessizce atlanır.
 */
async function writeCertificates(event: EventRow, kind: CertificateKindKey, t: CertificateTemplateData, list: Candidate[], by: { id: string | null; note?: string; ip?: string }): Promise<Issued[]> {
  if (list.length === 0) return [];
  const created = await db.certificate.createManyAndReturn({
    skipDuplicates: true,
    data: list.map((c) => {
      const { title, body, style } = composeCertificate(t, event.activeTheme, c.vars);
      return {
        number: certificateNumber(event.year, randomBytes(11)), eventId: event.id, userId: c.userId, kind, refKey: c.refKey, activeKey: activeKeyOf(event.id, c.userId, kind, c.refKey),
        recipientName: c.name, title, body, style, issuedById: by.id, overrideNote: by.note ?? null,
      };
    }),
    select: { id: true, number: true, userId: true, title: true },
  });
  if (created.length === 0) return [];
  await audit({ actorId: by.id, action: "certificate.issue", entity: "Event", entityId: event.id, ip: by.ip, meta: { kind, count: created.length, auto: !by.id, note: by.note ?? null } });
  const users = new Map((await db.user.findMany({ where: { id: { in: created.map((c) => c.userId) }, isActive: true }, select: { id: true, email: true, firstName: true } })).map((u) => [u.id, u]));
  for (const c of created) {
    if (users.has(c.userId)) await notify({ userIds: [c.userId], eventId: event.id, kind: "certificate", title: `${event.name}: belgen hazır`, body: `${c.title} · ${c.number}`, href: "/panel/belgeler", dedupeKey: `certificate:${c.id}` });
  }
  await sendMailMany("certificate_issued", event.id, created.flatMap((c) => {
    const u = users.get(c.userId);
    return u ? [{ to: u.email, vars: { ad: u.firstName, etkinlik: event.name, belge: c.title, belge_no: c.number, link: appUrl("/panel/belgeler") } }] : [];
  }));
  return created;
}

const loadEvent = (eventId: string) => db.event.findUniqueOrThrow({ where: { id: eventId }, select: eventSelect });
const refOf = (c: { userId: string; refKey: string }) => `${c.userId}:${c.refKey}`;

/** Koşulu sağlayıp hiç belge almamış kişiler. İptal edilmiş belgesi olana toplu/otomatik yeniden belge verilmez. */
async function pendingCandidates(event: EventRow, kind: CertificateKindKey, t: CertificateTemplateData, now: Date) {
  const [candidates, existing] = await Promise.all([
    candidatesFor(event, kind, t, now),
    db.certificate.findMany({ where: { eventId: event.id, kind }, select: { userId: true, refKey: true } }),
  ]);
  const has = new Set(existing.map(refOf));
  return candidates.filter((c) => !c.reason && !has.has(refOf(c)));
}

/** Koşulu sağlayan herkese toplu belge (organizatör). */
export async function issueEligible(user: CurrentUser, eventId: string, kind: CertificateKindKey, ip: string, now = new Date()) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const [event, t] = await Promise.all([loadEvent(eventId), templateFor(eventId, kind)]);
  if (!t.enabled) throw new AppError("Bu belge türü kapalı; önce şablondan açın.");
  return (await writeCertificates(event, kind, t, await pendingCandidates(event, kind, t, now), { id: user.id, ip })).length;
}

/**
 * Tek kişiye belge: iptal sonrası yeniden verme ya da koşulu sağlamayana gerekçeyle istisna.
 * Ödül belgesi yalnızca gerçekten kazanılmış ödül için verilir (aday listesinde olmayan kişiye verilemez).
 */
export async function issueOne(user: CurrentUser, eventId: string, kind: CertificateKindKey, userId: string, refKey: string, note: string | undefined, ip: string, now = new Date()) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const [event, t] = await Promise.all([loadEvent(eventId), templateFor(eventId, kind)]);
  if (!t.enabled) throw new AppError("Bu belge türü kapalı; önce şablondan açın.");
  const c = (await candidatesFor(event, kind, t, now)).find((x) => x.userId === userId && x.refKey === refKey);
  if (!c) throw new NotFoundError("Bu belge türü için uygun kişi bulunamadı.");
  if (c.reason && !note) throw new AppError(`${c.reason} Yine de vermek için gerekçe yazın.`);
  const [created] = await writeCertificates(event, kind, t, [c], { id: user.id, note, ip });
  if (!created) throw new AppError("Bu kişinin bu türden geçerli bir belgesi zaten var.");
  return created;
}

/** Belge iptali: geri alınamaz; gerekirse yeni numarayla yeniden verilir. İptal edilen belge doğrulamada geçersiz görünür (kabul testi 22). */
export async function revokeCertificate(user: CurrentUser, id: string, reason: string, ip: string) {
  const c = await db.certificate.findUnique({ where: { id }, select: { id: true, eventId: true, userId: true, title: true, number: true, event: { select: { name: true } } } });
  if (!c || !hasEventRole(user, c.eventId, ["ORGANIZER"])) throw new NotFoundError("Belge bulunamadı.");
  if (reason.trim().length < 5) throw new AppError("İptal gerekçesi yazın (en az 5 karakter).");
  await db.$transaction(async (tx) => {
    const done = await tx.certificate.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date(), revokedById: user.id, revokeReason: reason.trim(), activeKey: null } });
    if (done.count === 0) throw new AppError("Bu belge zaten iptal edilmiş.");
    await audit({ actorId: user.id, action: "certificate.revoke", entity: "Certificate", entityId: id, ip, meta: { number: c.number, reason: reason.trim() } }, tx);
  });
  await notify({ userIds: [c.userId], eventId: c.eventId, kind: "certificate", title: `${c.event.name}: “${c.title}” belgen iptal edildi`, body: `Belge no: ${c.number}. Gerekçe: ${reason.trim()}`, href: "/panel/belgeler" });
}

/** Otomatik verme açık olan şablonlar için, koşulu yeni sağlayanlara belge tanımlar (arka plan görevi). */
export async function runAutoIssue(now = new Date(), onlyEventId?: string) {
  const rows = await db.certificateTemplate.findMany({ where: { autoIssue: true, enabled: true, event: { status: { in: ["PUBLISHED", "ARCHIVED"] } }, ...(onlyEventId ? { eventId: onlyEventId } : {}) } });
  let issued = 0;
  for (const row of rows) {
    const event = await loadEvent(row.eventId);
    const t = toData(row);
    issued += (await writeCertificates(event, row.kind, t, await pendingCandidates(event, row.kind, t, now), { id: null })).length;
  }
  return issued;
}

// ─────────────────────────── Okuma ───────────────────────────

/** Organizatör panosu: şablon, adaylar (koşul durumuyla) ve verilmiş belgeler. */
export async function getCertificateBoard(user: CurrentUser, eventId: string, kind: CertificateKindKey, now = new Date()) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const [event, templates, counts, issued] = await Promise.all([
    loadEvent(eventId),
    db.certificateTemplate.findMany({ where: { eventId } }),
    db.certificate.groupBy({ by: ["kind"], where: { eventId, revokedAt: null }, _count: true }),
    db.certificate.findMany({
      where: { eventId, kind }, orderBy: [{ issuedAt: "desc" }, { recipientName: "asc" }],
      select: { id: true, number: true, userId: true, refKey: true, recipientName: true, title: true, issuedAt: true, issuedById: true, overrideNote: true, revokedAt: true, revokeReason: true },
    }),
  ]);
  const row = templates.find((t) => t.kind === kind);
  const template = row ? toData(row) : defaultTemplate(kind);
  const candidates = await candidatesFor(event, kind, template, now);
  const active = new Set(issued.filter((c) => !c.revokedAt).map(refOf));
  const revoked = new Set(issued.filter((c) => c.revokedAt).map(refOf));
  const waiting = candidates.filter((c) => !active.has(refOf(c))).map((c) => ({ ...c, wasRevoked: revoked.has(refOf(c)) }));
  return {
    event, template, issued,
    kinds: CERTIFICATE_KINDS.map((k) => ({ kind: k, issued: counts.find((c) => c.kind === k)?._count ?? 0, enabled: templates.find((t) => t.kind === k)?.enabled ?? true, auto: templates.find((t) => t.kind === k)?.autoIssue ?? false })),
    eligible: waiting.filter((c) => !c.reason && !c.wasRevoked), others: waiting.filter((c) => c.reason || c.wasRevoked),
  };
}

/** Kişinin kendi belgeleri: tüm etkinlikler, iptal edilenler dahil (geçmiş belgeler). */
export const listMyCertificates = (user: CurrentUser) =>
  db.certificate.findMany({
    where: { userId: user.id }, orderBy: { issuedAt: "desc" },
    select: { id: true, number: true, kind: true, title: true, body: true, issuedAt: true, revokedAt: true, revokeReason: true, event: { select: { name: true, slug: true } } },
  });

export const verifyUrl = (number: string) => appUrl(`/belge/${number}`);

/**
 * PDF: belgenin sahibi ve etkinliğin organizatörü indirebilir. İptal edilmiş belgeyi sahibi
 * indiremez; organizatör, üzerinde "İPTAL EDİLDİ" damgasıyla inceleyebilir.
 */
export async function certificatePdf(user: CurrentUser, id: string) {
  const c = await db.certificate.findUnique({ where: { id }, include: { event: { select: { name: true } } } });
  const organizer = !!c && hasEventRole(user, c.eventId, ["ORGANIZER"]);
  if (!c || (c.userId !== user.id && !organizer)) throw new NotFoundError("Belge bulunamadı.");
  if (c.revokedAt && !organizer) throw new AppError("Bu belge iptal edildi; indirilemez.", 410);
  const pdf = await renderCertificatePdf({
    number: c.number, recipientName: c.recipientName, title: c.title, body: c.body, eventName: c.event.name, style: c.style as unknown as CertificateStyle,
    issuedAt: c.issuedAt, verifyUrl: verifyUrl(c.number), stamp: c.revokedAt ? "İPTAL EDİLDİ" : undefined,
  });
  return { pdf, filename: `belge-${c.number}.pdf` };
}

/** Şablonun örnek verilerle ön izlemesi. Numarası geçersizdir ve üzerinde "ÖRNEKTİR" yazar; belge yerine geçmez. */
export async function previewPdf(user: CurrentUser, eventId: string, kind: CertificateKindKey) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const [event, t] = await Promise.all([loadEvent(eventId), templateFor(eventId, kind)]);
  const vars: Record<string, string> = { ...CERTIFICATE_META[kind].sample, etkinlik: event.name, yil: String(event.year) };
  const number = `BGJ${String(event.year % 100).padStart(2, "0")}-ORNE-K000-0000`;
  const pdf = await renderCertificatePdf({ ...composeCertificate(t, event.activeTheme, vars), number, recipientName: vars.ad_soyad, eventName: event.name, issuedAt: new Date(), verifyUrl: verifyUrl(number), stamp: "ÖRNEKTİR" });
  return { pdf, filename: `ornek-${kind.toLowerCase()}.pdf` };
}

// ─────────────────────────── Herkese açık doğrulama ───────────────────────────

const MISS_LIMIT = 20;
const MISS_WINDOW_MS = 15 * 60 * 1000;

export type Verification =
  | { status: "valid"; number: string; recipientName: string; title: string; kind: CertificateKindKey; eventName: string; eventSlug: string | null; issuedAt: Date }
  | { status: "revoked"; number: string; title: string; eventName: string; revokedAt: Date }
  | { status: "not_found" | "invalid_format" | "rate_limited" };

/**
 * Belge doğrulama (giriş gerekmez). Geçerli belgede yalnızca belgede zaten yazan bilgiler döner.
 * İptal edilmiş belgede ad ve gerekçe gösterilmez. Numaralar 55 bit rastgeledir; ayrıca art arda
 * çok sayıda bulunamayan numara deneyen adres bir süre engellenir (numara taramasına karşı).
 */
export async function verifyCertificate(input: string, ip: string): Promise<Verification> {
  const number = normalizeNumber(input);
  if (!number) return { status: "invalid_format" };
  const misses = await db.auditLog.count({ where: { action: "certificate.verify_miss", ip, createdAt: { gte: new Date(Date.now() - MISS_WINDOW_MS) } } });
  if (misses >= MISS_LIMIT) return { status: "rate_limited" };
  const c = await db.certificate.findUnique({ where: { number }, select: { number: true, recipientName: true, title: true, kind: true, issuedAt: true, revokedAt: true, event: { select: { name: true, slug: true, status: true } } } });
  if (!c) {
    await audit({ action: "certificate.verify_miss", entity: "Certificate", ip });
    return { status: "not_found" };
  }
  if (c.revokedAt) return { status: "revoked", number: c.number, title: c.title, eventName: c.event.name, revokedAt: c.revokedAt };
  return { status: "valid", number: c.number, recipientName: c.recipientName, title: c.title, kind: c.kind, eventName: c.event.name, eventSlug: c.event.status === "DRAFT" ? null : c.event.slug, issuedAt: c.issuedAt };
}
