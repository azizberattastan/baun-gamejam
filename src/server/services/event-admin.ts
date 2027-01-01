import "server-only";
import { DEFAULT_AWARD_CATEGORIES, DEFAULT_JURY_CRITERIA } from "@/lib/jury-defaults";
import { Prisma, type EventRole, type EventStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { hashPassword } from "@/lib/auth/password";
import { ROLE_LABELS, assertEventRole, organizedEventIds } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { randomToken, sha256 } from "@/lib/crypto";
import { appUrl } from "@/lib/email";
import { AppError, ForbiddenError } from "@/lib/errors";
import { defaultLayout, readLayout, type EventLayout } from "@/lib/event-layout";
import { saveBrandImage } from "@/lib/files";
import { validateWeights } from "@/lib/scoring";
import { recomputeTotal } from "@/server/services/selection";
import { sendMail } from "./mailer";
import { notify } from "./notifications";

const TZ = "+03:00"; // Europe/Istanbul (yaz saati uygulaması yok)

/** <input type="datetime-local"> değeri (İstanbul saati) → Date */
export function parseLocal(v: string | undefined | null): Date | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const d = new Date(`${v}:00${TZ}`);
  return Number.isNaN(d.getTime()) ? null : d;
}
/** Date → datetime-local değeri (İstanbul saati) */
export function toLocalInput(d: Date | null | undefined): string {
  if (!d) return "";
  return new Date(d.getTime() + 3 * 3600_000).toISOString().slice(0, 16);
}

function slugify(s: string) {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" };
  return s.toLocaleLowerCase("tr").replace(/[çğıöşü]/g, (c) => map[c]).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

export function canCreateEvents(user: CurrentUser) {
  const ids = organizedEventIds(user);
  return ids === "ALL" || ids.length > 0;
}

/** Yeni etkinlik (taslak). İsteğe bağlı olarak önceki bir etkinliğin tüm ayarları kopyalanır. */
export async function createEvent(user: CurrentUser, input: { name: string; year: number; copyFromId?: string }, ip: string) {
  if (!canCreateEvents(user)) throw new ForbiddenError();
  const source = input.copyFromId
    ? await db.event.findUnique({
        where: { id: input.copyFromId },
        include: { applicationFields: true, criteria: true, faqs: true, sponsors: true, activeTheme: true, creativeFields: true, juryCriteria: { orderBy: { sortOrder: "asc" } }, awardCategories: { orderBy: { sortOrder: "asc" } }, certificateTemplates: true, budgetCategories: true },
      })
    : null;
  if (input.copyFromId) {
    if (!source) throw new AppError("Kopyalanacak etkinlik bulunamadı.");
    assertEventRole(user, source.id, ["ORGANIZER"]);
  }

  let slug = slugify(input.name) || "etkinlik";
  if (await db.event.findUnique({ where: { slug } })) slug = `${slug}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
  const start = new Date(Date.now() + 14 * 86400_000);
  const end = new Date(start.getTime() + 21 * 86400_000);

  return db.$transaction(async (tx) => {
    const event = await tx.event.create({
      data: {
        slug, name: input.name, year: input.year, status: "DRAFT",
        tagline: source?.tagline, description: source?.description ?? "Etkinlik açıklamasını buraya yazın.",
        location: source?.location ?? "Balıkesir Üniversitesi", contactEmail: source?.contactEmail ?? user.email,
        contactPhone: source?.contactPhone, rules: source?.rules,
        quotaProgrammer: source?.quotaProgrammer ?? 16, quotaDesigner: source?.quotaDesigner ?? 8,
        priorityClassYears: source?.priorityClassYears ?? [2, 3],
        priorityClassBonus: source?.priorityClassBonus ?? 5, priorityRejectedBonus: source?.priorityRejectedBonus ?? 5,
        confirmDays: source?.confirmDays ?? 5,
        teamCount: source?.teamCount ?? 8, teamProgrammers: source?.teamProgrammers ?? 2, teamDesigners: source?.teamDesigners ?? 1,
        attendanceThreshold: source?.attendanceThreshold ?? 80, lateAfterMinutes: source?.lateAfterMinutes ?? 15, lateCountsAsPresent: source?.lateCountsAsPresent ?? true,
        creativeFields: { create: (source?.creativeFields ?? DEFAULT_CREATIVE).map(({ label, type, sortOrder }) => ({ label, type, sortOrder })) },
        applicationStart: start, applicationEnd: end, // tarihler kopyalanmaz; yeni etkinlik için yeniden girilir
        copiedFromId: source?.id,
        applicationFields: {
          create: (source?.applicationFields ?? DEFAULT_FIELDS).map(({ key, label, visible, required, sortOrder }) => ({ key, label, visible, required, sortOrder })),
        },
        criteria: { create: (source?.criteria ?? DEFAULT_CRITERIA).map(({ name, weight, maxScore, sortOrder }) => ({ name, weight, maxScore, sortOrder })) },
        faqs: { create: (source?.faqs ?? []).map(({ question, answer, sortOrder }) => ({ question, answer, sortOrder })) },
        // Sponsorların adı ve logosu kopyalanır; destek tutarları yeni etkinlik için yeniden girilir.
        sponsors: { create: (source?.sponsors ?? []).map(({ name, logoUrl, logoFileId, url, tier, sortOrder, isPublic }) => ({ name, logoUrl, logoFileId, url, tier, sortOrder, isPublic })) },
        members: { create: { userId: user.id, role: "ORGANIZER", title: "Organizatör" } },
      },
    });
    // Jüri kriterleri ve ödül kategorileri: kopyalanan etkinlikten, yoksa varsayılanlardan (panelden değiştirilebilir).
    const juryCriteria = source?.juryCriteria.length ? source.juryCriteria : DEFAULT_JURY_CRITERIA;
    const criterionIdByName = new Map<string, string>();
    for (const [i, c] of juryCriteria.entries()) {
      const row = await tx.juryCriterion.create({ data: { eventId: event.id, name: c.name, description: c.description ?? null, weight: c.weight, minScore: c.minScore, maxScore: c.maxScore, sortOrder: i } });
      criterionIdByName.set(c.name, row.id);
    }
    const categories = source?.awardCategories.length
      ? source.awardCategories.map((c) => ({ ...c, criterion: source.juryCriteria.find((x) => x.id === c.criterionId)?.name }))
      : DEFAULT_AWARD_CATEGORIES;
    for (const [i, c] of categories.entries()) {
      await tx.awardCategory.create({
        data: { eventId: event.id, name: c.name, description: c.description ?? null, kind: c.kind, places: c.places ?? 1, sortOrder: i, criterionId: c.criterion ? (criterionIdByName.get(c.criterion) ?? null) : null },
      });
    }
    // Belge şablonları da kopyalanır; otomatik verme bilinçli olarak kapalı başlar.
    if (source?.certificateTemplates.length) {
      await tx.certificateTemplate.createMany({
        data: source.certificateTemplates.map((c) => ({
          eventId: event.id, kind: c.kind, enabled: c.enabled, title: c.title, body: c.body, design: c.design, signer1Name: c.signer1Name, signer1Title: c.signer1Title,
          signer2Name: c.signer2Name, signer2Title: c.signer2Title, minAttendance: c.minAttendance, requireSubmission: c.requireSubmission, minCount: c.minCount, autoIssue: false,
        })),
      });
    }
    // Bütçe kategorileri ve planlanan tutarlar kopyalanır; gerçekleşen kalemler kopyalanmaz.
    if (source?.budgetCategories.length) {
      await tx.budgetCategory.createMany({ data: source.budgetCategories.map((c) => ({ eventId: event.id, kind: c.kind, name: c.name, planned: c.planned, sortOrder: c.sortOrder })) });
    }
    const t = source?.activeTheme;
    const theme = await tx.eventTheme.create({
      data: {
        eventId: event.id, version: 1,
        ...(t ? { primaryColor: t.primaryColor, accentColor: t.accentColor, backgroundStyle: t.backgroundStyle, fontFamily: t.fontFamily, logoFileId: t.logoFileId, coverFileId: t.coverFileId, layout: readLayout(t.layout) as unknown as Prisma.InputJsonValue } : { layout: defaultLayout() as unknown as Prisma.InputJsonValue }),
      },
    });
    await tx.event.update({ where: { id: event.id }, data: { activeThemeId: theme.id } });
    await audit({ actorId: user.id, action: "event.create", entity: "Event", entityId: event.id, ip, meta: { copiedFrom: source?.id ?? null } }, tx);
    return event;
  });
}

const DEFAULT_FIELDS = [
  { key: "github", label: "GitHub profili", visible: true, required: false, sortOrder: 0 },
  { key: "portfolio", label: "Portfolyo bağlantısı", visible: true, required: false, sortOrder: 1 },
  { key: "experience", label: "Önceki oyun geliştirme deneyimi", visible: true, required: false, sortOrder: 2 },
  { key: "technologies", label: "Bildiğin teknoloji ve araçlar", visible: true, required: false, sortOrder: 3 },
  { key: "motivation", label: "Katılım motivasyonu", visible: true, required: false, sortOrder: 4 },
];
const DEFAULT_CREATIVE = [
  { label: "1. kavram", type: "CONCEPT" as const, sortOrder: 0 },
  { label: "2. kavram", type: "CONCEPT" as const, sortOrder: 1 },
  { label: "1. renk", type: "COLOR" as const, sortOrder: 2 },
  { label: "2. renk", type: "COLOR" as const, sortOrder: 3 },
  { label: "Bir cümle", type: "SENTENCE" as const, sortOrder: 4 },
];
const DEFAULT_CRITERIA = [
  { name: "Not ortalaması", weight: new Prisma.Decimal(20), maxScore: 10, sortOrder: 0 },
  { name: "Teknik yetkinlik / portfolyo", weight: new Prisma.Decimal(35), maxScore: 10, sortOrder: 1 },
  { name: "Oyun geliştirme deneyimi", weight: new Prisma.Decimal(25), maxScore: 10, sortOrder: 2 },
  { name: "Motivasyon", weight: new Prisma.Decimal(20), maxScore: 10, sortOrder: 3 },
];

export type GeneralInput = {
  name: string; year: number; tagline?: string; description: string; location: string;
  contactEmail: string; contactPhone?: string; rules?: string; status: EventStatus;
};

export async function updateGeneral(user: CurrentUser, eventId: string, input: GeneralInput, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const before = await db.event.findUniqueOrThrow({ where: { id: eventId }, select: { status: true } });
  // Arşivlenen etkinlik kalıcı kayıttır; yeniden yayına alınamaz (geçmiş kayıtların bütünlüğü).
  if (before.status === "ARCHIVED" && input.status !== "ARCHIVED") throw new AppError("Arşivlenmiş etkinlik yeniden açılamaz.");
  await db.event.update({
    where: { id: eventId },
    data: { ...input, tagline: input.tagline ?? null, contactPhone: input.contactPhone ?? null, rules: input.rules ?? null },
  });
  await audit({ actorId: user.id, action: "event.update", entity: "Event", entityId: eventId, ip, meta: { status: input.status, from: before.status } });
}

export type ScheduleInput = {
  applicationStart: Date; applicationEnd: Date; trainingStart: Date | null; trainingEnd: Date | null;
  jamStart: Date | null; jamEnd: Date | null; resultsAt: Date | null; themeRevealAt: Date | null; jamTheme?: string;
  quotaProgrammer: number; quotaDesigner: number; confirmDays: number;
  priorityClassYears: number[]; priorityClassBonus: number; priorityRejectedBonus: number;
  attendanceThreshold: number; lateAfterMinutes: number; lateCountsAsPresent: boolean;
};

export async function updateSchedule(user: CurrentUser, eventId: string, s: ScheduleInput, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  // Aşamalar zaman sırasına uymalı.
  const order: [string, Date | null][] = [
    ["Başvuru başlangıcı", s.applicationStart], ["Başvuru bitişi", s.applicationEnd], ["Eğitim başlangıcı", s.trainingStart],
    ["Eğitim bitişi", s.trainingEnd], ["Game Jam başlangıcı", s.jamStart], ["Game Jam bitişi", s.jamEnd], ["Sonuç açıklama", s.resultsAt],
  ];
  let prev: [string, Date] | null = null;
  for (const [label, d] of order) {
    if (!d) continue;
    if (prev && d <= prev[1]) throw new AppError(`"${label}" tarihi "${prev[0]}" tarihinden sonra olmalı.`);
    prev = [label, d];
  }
  // Kontenjan, hâlihazırda kabul edilmiş aday sayısının altına indirilemez.
  const seated = await db.application.groupBy({ by: ["category"], where: { eventId, status: { in: ["ACCEPTED", "CONFIRMED"] } }, _count: true });
  const count = (c: string) => seated.find((x) => x.category === c)?._count ?? 0;
  if (s.quotaProgrammer < count("PROGRAMMER") || s.quotaDesigner < count("DESIGNER")) {
    throw new AppError("Kontenjan, kabul edilmiş aday sayısından az olamaz.");
  }
  await db.event.update({
    where: { id: eventId },
    data: { ...s, jamTheme: s.jamTheme ?? null, priorityClassBonus: new Prisma.Decimal(s.priorityClassBonus), priorityRejectedBonus: new Prisma.Decimal(s.priorityRejectedBonus) },
  });
  await audit({ actorId: user.id, action: "event.schedule", entity: "Event", entityId: eventId, ip });
  // Öncelik kuralları değişmiş olabilir: puanlar yeniden hesaplanır.
  const apps = await db.application.findMany({ where: { eventId, totalScore: { not: null } }, select: { id: true } });
  for (const a of apps) await recomputeTotal(a.id);
}

export type ThemeInput = { primaryColor: string; accentColor: string; backgroundStyle: string; fontFamily: string };
export type ThemeExtras = {
  /** Sayfa düzeni; verilmezse etkin temanınki korunur */
  layout?: EventLayout;
  /** Yeni logo/kapak dosyası (yoksa etkin temanınki korunur) */
  logo?: File | null;
  cover?: File | null;
  removeLogo?: boolean;
  removeCover?: boolean;
};

/**
 * Tema değişikliği yeni bir sürüm oluşturur; eski sürümler silinmez (geçmiş temalar korunur).
 * Logo, kapak ve sayfa düzeni de temanın parçasıdır: yeni sürüm, değiştirilmeyenleri etkin sürümden devralır.
 */
export async function saveTheme(user: CurrentUser, eventId: string, t: ThemeInput, ip: string, extras: ThemeExtras = {}) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  // Dosyalar işlemden önce doğrulanıp kaydedilir (geçersiz görsel hiçbir şeyi değiştirmeden reddedilir).
  const logo = extras.logo && extras.logo.size > 0 ? await saveBrandImage(extras.logo, user.id, 512) : null;
  const cover = extras.cover && extras.cover.size > 0 ? await saveBrandImage(extras.cover, user.id, 2000) : null;
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${eventId} FOR UPDATE`; // sürüm numarası yarışmasın
    const last = await tx.eventTheme.aggregate({ where: { eventId }, _max: { version: true } });
    const current = await tx.event.findUnique({ where: { id: eventId }, select: { activeTheme: { select: { logoFileId: true, coverFileId: true, layout: true } } } });
    const theme = await tx.eventTheme.create({
      data: {
        eventId, version: (last._max.version ?? 0) + 1, ...t,
        logoFileId: logo ? logo.id : extras.removeLogo ? null : (current?.activeTheme?.logoFileId ?? null),
        coverFileId: cover ? cover.id : extras.removeCover ? null : (current?.activeTheme?.coverFileId ?? null),
        layout: (extras.layout ?? readLayout(current?.activeTheme?.layout)) as unknown as Prisma.InputJsonValue,
      },
    });
    await tx.event.update({ where: { id: eventId }, data: { activeThemeId: theme.id } });
    await audit({ actorId: user.id, action: "event.theme", entity: "EventTheme", entityId: theme.id, ip, meta: { version: theme.version } }, tx);
  });
}

export async function activateTheme(user: CurrentUser, eventId: string, themeId: string, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const theme = await db.eventTheme.findUnique({ where: { id: themeId } });
  if (!theme || theme.eventId !== eventId) throw new AppError("Tema bu etkinliğe ait değil."); // başka etkinliğin teması atanamaz
  await db.event.update({ where: { id: eventId }, data: { activeThemeId: themeId } });
  await audit({ actorId: user.id, action: "event.theme_activate", entity: "EventTheme", entityId: themeId, ip });
}

export async function saveFields(user: CurrentUser, eventId: string, fields: { key: string; visible: boolean; required: boolean }[], ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  await db.$transaction(
    fields.map((f) =>
      db.applicationFieldConfig.updateMany({ where: { eventId, key: f.key }, data: { visible: f.visible, required: f.visible && f.required } }),
    ),
  );
  await audit({ actorId: user.id, action: "event.fields", entity: "Event", entityId: eventId, ip });
}

export type CriterionInput = { id?: string; name: string; weight: number; maxScore: number; remove?: boolean };

/** Kriterler ve ağırlıklar. Toplam 100 değilse reddedilir; puanlanmış kriter silinemez. */
export async function saveCriteria(user: CurrentUser, eventId: string, items: CriterionInput[], ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const kept = items.filter((i) => !i.remove);
  const err = validateWeights(kept.map((i) => i.weight));
  if (err) throw new AppError(err);
  if (new Set(kept.map((i) => i.name.toLocaleLowerCase("tr"))).size !== kept.length) throw new AppError("Kriter adları benzersiz olmalı.");

  const existing = await db.evaluationCriterion.findMany({ where: { eventId }, include: { _count: { select: { scores: true } } } });
  const byId = new Map(existing.map((c) => [c.id, c]));
  for (const i of items) if (i.id && !byId.has(i.id)) throw new ForbiddenError(); // başka etkinliğin kriteri
  for (const i of items.filter((x) => x.remove && x.id)) {
    if (byId.get(i.id!)!._count.scores > 0) throw new AppError(`"${byId.get(i.id!)!.name}" kriterine puan verilmiş; silinemez.`);
  }

  await db.$transaction(async (tx) => {
    for (const i of items.filter((x) => x.remove && x.id)) await tx.evaluationCriterion.delete({ where: { id: i.id } });
    // Benzersiz (eventId, name) kısıtına takılmamak için önce geçici adlar
    for (const i of kept.filter((x) => x.id)) await tx.evaluationCriterion.update({ where: { id: i.id }, data: { name: `__tmp_${i.id}` } });
    let order = 0;
    for (const i of kept) {
      const data = { name: i.name, weight: new Prisma.Decimal(i.weight), maxScore: i.maxScore, sortOrder: order++ };
      if (i.id) await tx.evaluationCriterion.update({ where: { id: i.id }, data });
      else await tx.evaluationCriterion.create({ data: { ...data, eventId } });
    }
    await audit({ actorId: user.id, action: "event.criteria", entity: "Event", entityId: eventId, ip }, tx);
  });
  const apps = await db.application.findMany({ where: { eventId, scores: { some: {} } }, select: { id: true } });
  for (const a of apps) await recomputeTotal(a.id);
}

/**
 * Ekibe üye ekleme. Kullanıcı yoksa hesap açılır ve süreli, tek kullanımlık
 * aktivasyon bağlantısı gönderilir (geçici şifre e-postayla dolaşmaz).
 */
export async function addMember(user: CurrentUser, eventId: string, input: { email: string; firstName?: string; lastName?: string; role: EventRole; title?: string }, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  if (input.role === "PARTICIPANT") throw new AppError("Katılımcılar başvuru ve kabul süreciyle eklenir.");
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId }, select: { name: true } });

  let target = await db.user.findUnique({ where: { email: input.email } });
  let created = false;
  if (!target) {
    if (!input.firstName || !input.lastName) throw new AppError("Bu e-postayla hesap yok. Yeni hesap açmak için ad ve soyad girin.");
    target = await db.user.create({
      data: {
        email: input.email, firstName: input.firstName, lastName: input.lastName,
        passwordHash: await hashPassword(randomToken(24)), // kimsenin bilmediği rastgele şifre
        mustChangePassword: true,
      },
    });
    created = true;
  }
  try {
    await db.eventMember.create({ data: { eventId, userId: target.id, role: input.role, title: input.title ?? null } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AppError("Bu kişi bu role zaten sahip.");
    throw e;
  }
  await audit({ actorId: user.id, action: "event.member_add", entity: "Event", entityId: eventId, ip, meta: { userId: target.id, role: input.role, created } });
  await notify({ userIds: [target.id], eventId, kind: "role", title: `${event.name}: yeni rolün var`, body: `${ROLE_LABELS[input.role]} olarak eklendin.`, href: "/panel" });

  if (created) {
    const token = randomToken();
    await db.authToken.create({ data: { userId: target.id, type: "ACTIVATION", tokenHash: sha256(token), expiresAt: new Date(Date.now() + 72 * 3600_000) } });
    await sendMail("activation", { to: target.email, eventId, vars: { ad: target.firstName, etkinlik: event.name, link: appUrl(`/sifre-sifirla?token=${token}`) } });
  } else {
    await sendMail("member_added", { to: target.email, eventId, vars: { ad: target.firstName, etkinlik: event.name, link: appUrl("/panel") } });
  }
}

export async function removeMember(user: CurrentUser, eventId: string, memberId: string, ip: string) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const m = await db.eventMember.findUnique({ where: { id: memberId } });
  if (!m || m.eventId !== eventId) throw new AppError("Üye bulunamadı.");
  if (m.role === "ORGANIZER") {
    const organizers = await db.eventMember.count({ where: { eventId, role: "ORGANIZER" } });
    if (organizers <= 1) throw new AppError("Etkinliğin en az bir organizatörü kalmalı.");
  }
  await db.eventMember.delete({ where: { id: memberId } });
  await audit({ actorId: user.id, action: "event.member_remove", entity: "Event", entityId: eventId, ip, meta: { userId: m.userId, role: m.role } });
}
