import "server-only";
import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

/**
 * Genel (ziyaretçiye açık) etkinlik sorguları. `jamTheme` asla doğrudan seçilmez;
 * yalnızca `revealedJamTheme` ile, açıklanma zamanı geçtiyse döndürülür (kabul testi 11).
 */
const publicEventSelect = {
  id: true, slug: true, name: true, year: true, tagline: true, description: true, location: true,
  contactEmail: true, contactPhone: true, rules: true, status: true,
  quotaProgrammer: true, quotaDesigner: true,
  applicationStart: true, applicationEnd: true, trainingStart: true, trainingEnd: true,
  jamStart: true, jamEnd: true, resultsAt: true, themeRevealAt: true,
  activeTheme: true,
} satisfies Prisma.EventSelect;

export type PublicEvent = Prisma.EventGetPayload<{ select: typeof publicEventSelect }>;

const visible = { status: { in: ["PUBLISHED", "ARCHIVED"] } } satisfies Prisma.EventWhereInput;

export const listPublicEvents = cache(async () =>
  db.event.findMany({
    where: visible,
    select: { ...publicEventSelect, _count: { select: { applications: true } } },
    orderBy: [{ year: "desc" }, { applicationStart: "desc" }],
  }),
);

/** Ana sayfada öne çıkan etkinlik: yayındaki en yakın/aktif etkinlik. */
export const getFeaturedEvent = cache(async () =>
  db.event.findFirst({
    where: { status: "PUBLISHED" },
    select: publicEventSelect,
    orderBy: { applicationStart: "desc" },
  }),
);

/**
 * `previewFor`: taslak ön izlemesi. Verilen etkinlik kimlikleri (kullanıcının organizatörü olduğu
 * etkinlikler) için yayın durumu filtresi uygulanmaz; başkası taslağı göremez.
 */
export const getPublicEventBySlug = cache(async (slug: string, previewFor?: string[] | "ALL") => {
  const where: Prisma.EventWhereInput =
    previewFor === "ALL" ? { slug } : previewFor?.length ? { slug, OR: [visible, { id: { in: previewFor } }] } : { slug, ...visible };
  const event = await db.event.findFirst({
    where,
    select: {
      ...publicEventSelect,
      // Destek tutarları (nakdi/ayni) genel sayfaya ASLA seçilmez.
      sponsors: { where: { isPublic: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, tier: true, url: true, logoUrl: true, logoFileId: true } },
      faqs: { orderBy: { sortOrder: "asc" } },
      members: {
        where: { isPublic: true, role: { in: ["ORGANIZER", "INSTRUCTOR", "ASSISTANT_INSTRUCTOR", "JURY"] } },
        select: { role: true, title: true, user: { select: { firstName: true, lastName: true } } },
      },
      _count: { select: { applications: true } },
    },
  });
  return event;
});

export async function revealedJamTheme(eventId: string, now = new Date()): Promise<string | null> {
  const e = await db.event.findUnique({ where: { id: eventId }, select: { jamTheme: true, themeRevealAt: true } });
  if (!e?.jamTheme || !e.themeRevealAt || e.themeRevealAt > now) return null;
  return e.jamTheme;
}

export const getPlatformStats = cache(async () => {
  const [events, applications, archived] = await Promise.all([
    db.event.count({ where: visible }),
    db.application.count(),
    db.event.count({ where: { status: "ARCHIVED" } }),
  ]);
  return { events, applications, archived };
});

// ─────────────────────────── Etkinlik arşivi (genel) ───────────────────────────

/** Genel sayfalarda kişi adı: "Ad S." — arşivde tam ad yerine kısaltılmış biçim yayımlanır. */
const shortName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName.slice(0, 1)}.`;

/**
 * Etkinlik sayfasının "kalıcı kayıt" bölümleri: eğitim programı, takımlar ve istatistikler.
 * Yalnızca yayımlanabilir veri seçilir: öğrenci numarası, e-posta, telefon, GNO, başvuru metinleri,
 * devam oranları, ücretler ve değerlendirme notları bu sorgularda YOKTUR. Takımlar ancak organizatör
 * açıkladıktan sonra (teamsPublishedAt) görünür; verisi silinmiş kullanıcılar listelenmez.
 */
export const getEventRecord = cache(async (eventId: string, now = new Date()) => {
  const event = await db.event.findUnique({ where: { id: eventId }, select: { teamsPublishedAt: true, jamStart: true, status: true } });
  if (!event) return null;
  const teamsVisible = !!event.teamsPublishedAt && event.teamsPublishedAt <= now;
  const [trainings, teams, counts] = await Promise.all([
    db.training.findMany({
      where: { eventId }, orderBy: { startsAt: "asc" },
      select: {
        id: true, title: true, description: true, location: true, startsAt: true, plannedMinutes: true,
        instructors: { where: { user: { anonymizedAt: null } }, select: { role: true, user: { select: { firstName: true, lastName: true } } }, orderBy: { role: "asc" } },
      },
    }),
    teamsVisible
      ? db.team.findMany({
          where: { eventId }, orderBy: { name: "asc" },
          select: {
            id: true, name: true, description: true, logoUrl: true,
            members: { where: { user: { anonymizedAt: null } }, select: { category: true, user: { select: { firstName: true, lastName: true } } }, orderBy: { joinedAt: "asc" } },
            game: { select: { slug: true, title: true, status: true } },
          },
        })
      : Promise.resolve([]),
    Promise.all([
      db.application.count({ where: { eventId } }),
      db.eventMember.count({ where: { eventId, role: "PARTICIPANT" } }),
      db.team.count({ where: { eventId } }),
      db.game.count({ where: { eventId, status: "PUBLISHED" } }),
      db.mediaPost.count({ where: { eventId, visibility: "PUBLIC", status: "VISIBLE" } }),
      db.certificate.count({ where: { eventId, revokedAt: null } }),
      db.publicVote.count({ where: { eventId } }),
    ]),
  ]);
  const [applications, participants, teamCount, games, media, certificates, votes] = counts;
  return {
    program: trainings.map((t) => ({
      id: t.id, title: t.title, description: t.description, location: t.location, startsAt: t.startsAt, minutes: t.plannedMinutes,
      staff: t.instructors.map((i) => ({ name: `${i.user.firstName} ${i.user.lastName}`, role: i.role })),
    })),
    teams: teams.map((t) => ({
      id: t.id, name: t.name, description: t.description, logoUrl: t.logoUrl,
      members: t.members.map((m) => ({ name: shortName(m.user), category: m.category })),
      game: t.game && t.game.status === "PUBLISHED" ? { slug: t.game.slug, title: t.game.title } : null,
    })),
    stats: {
      applications, participants, teams: teamsVisible ? teamCount : 0, games, media, certificates, votes,
      trainingHours: Math.round((trainings.reduce((s, t) => s + t.plannedMinutes, 0) / 60) * 10) / 10, trainings: trainings.length,
    },
  };
});

/**
 * Arşiv araması: tamamlanıp arşivlenmiş etkinlikler; ad, slogan, açıklama, konum ve (açıklanmış) yarışma
 * temasında arama, yıla göre süzme. Arama sunucuda, parametreli sorguyla yapılır.
 */
export async function searchArchive(filter: { q?: string; year?: number }, now = new Date()) {
  const q = filter.q?.trim().slice(0, 60);
  const base: Prisma.EventWhereInput = { status: "ARCHIVED" };
  const where: Prisma.EventWhereInput = {
    ...base,
    ...(filter.year ? { year: filter.year } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } }, { tagline: { contains: q, mode: "insensitive" } },
            { description: { contains: q, mode: "insensitive" } }, { location: { contains: q, mode: "insensitive" } },
            // Tema yalnızca açıklanmışsa aranabilir (erken sızmasın)
            { jamTheme: { contains: q, mode: "insensitive" }, themeRevealAt: { lte: now } },
            { games: { some: { status: "PUBLISHED", title: { contains: q, mode: "insensitive" } } } },
          ],
        }
      : {}),
  };
  const [rows, years] = await Promise.all([
    db.event.findMany({
      where, orderBy: [{ year: "desc" }, { applicationStart: "desc" }],
      select: {
        ...publicEventSelect, jamTheme: true, resultsFinalizedAt: true,
        _count: { select: { teams: true, games: { where: { status: "PUBLISHED" } }, members: { where: { role: "PARTICIPANT" } }, mediaPosts: { where: { visibility: "PUBLIC", status: "VISIBLE" } } } },
        gameResults: { where: { rank: 1 }, take: 1, select: { game: { select: { title: true, slug: true, team: { select: { name: true } } } } } },
      },
    }),
    db.event.findMany({ where: base, distinct: ["year"], select: { year: true }, orderBy: { year: "desc" } }),
  ]);
  return {
    years: years.map((y) => y.year),
    events: rows.map(({ jamTheme, resultsFinalizedAt, gameResults, ...e }) => ({
      ...e,
      // Tema ve kazanan yalnızca açıklandıysa döner
      jamTheme: jamTheme && e.themeRevealAt && e.themeRevealAt <= now ? jamTheme : null,
      winner: resultsFinalizedAt && e.resultsAt && e.resultsAt <= now ? (gameResults[0]?.game ?? null) : null,
    })),
  };
}

/**
 * Ana sayfa vitrini: sonuçları AÇIKLANMIŞ en güncel etkinliğin kürsüsü ve platform sayıları.
 * Açıklanma zamanı gelmemiş sonuçlar bu sorguya girmez.
 */
export const getHomeShowcase = cache(async (now = new Date()) => {
  const latest = await db.event.findFirst({
    where: { ...visible, resultsFinalizedAt: { not: null }, OR: [{ resultsAt: null }, { resultsAt: { lte: now } }] },
    orderBy: [{ resultsAt: "desc" }],
    select: {
      slug: true, name: true, year: true, activeTheme: true,
      gameResults: {
        where: { rank: { lte: 3 } }, orderBy: { rank: "asc" }, take: 3,
        select: { rank: true, finalScore: true, voteCount: true, game: { select: { slug: true, title: true, status: true, genre: true, team: { select: { name: true } }, images: { where: { kind: "COVER" }, select: { fileId: true }, take: 1 } } } },
      },
    },
  });
  const [participants, games, teams] = await Promise.all([
    db.eventMember.findMany({ where: { role: "PARTICIPANT", event: visible }, distinct: ["userId"], select: { userId: true } }).then((r) => r.length),
    db.game.count({ where: { status: "PUBLISHED" } }),
    db.team.count({ where: { event: { ...visible, teamsPublishedAt: { not: null } } } }),
  ]);
  return {
    podium: latest && latest.gameResults.length ? { event: { slug: latest.slug, name: latest.name, year: latest.year, activeTheme: latest.activeTheme }, rows: latest.gameResults.filter((r) => r.game.status === "PUBLISHED") } : null,
    counts: { participants, games, teams },
  };
});
