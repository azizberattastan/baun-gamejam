import "server-only";
import { Prisma, type ApplicantCategory, type CreativeType } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { hasEventRole } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { randomToken } from "@/lib/crypto";
import { appUrl } from "@/lib/email";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import {
  TeamRuleError, checkGeneration, generateTeams, validateConfig, validateCreativeValue, type Candidate, type Generation, type TeamConfig,
} from "@/lib/team-rules";
import { sendMailMany } from "./mailer";
import { notify } from "./notifications";

function requireOrganizer(user: CurrentUser, eventId: string) {
  if (!hasEventRole(user, eventId, ["ORGANIZER"])) throw new ForbiddenError();
}

/**
 * Takıma girebilecek kişiler: katılımını onaylamış (CONFIRMED) başvuru sahipleri.
 * Kategori başvurudan gelir; kaynak tek yerdir, böylece ayrılan katılımcı otomatik dışarıda kalır.
 */
export async function confirmedParticipants(eventId: string, tx: Prisma.TransactionClient | typeof db = db) {
  const rows = await tx.application.findMany({
    where: { eventId, status: "CONFIRMED" },
    select: { userId: true, category: true, user: { select: { firstName: true, lastName: true, email: true } } },
    orderBy: [{ user: { firstName: "asc" } }, { user: { lastName: "asc" } }],
  });
  return rows.map((r) => ({ id: r.userId, category: r.category, name: `${r.user.firstName} ${r.user.lastName}`, firstName: r.user.firstName, email: r.user.email }));
}

const configOf = (e: { teamCount: number; teamProgrammers: number; teamDesigners: number }): TeamConfig => ({
  teamCount: e.teamCount, programmers: e.teamProgrammers, designers: e.teamDesigners,
});

// ─────────────────────────── Yaratıcı girdiler ───────────────────────────

export type CreativeFieldInput = { id?: string; label: string; type: CreativeType; remove?: boolean };

/** Girdi alanları ve son tarih. Girdi verilmiş alan silinemez, türü değiştirilemez. */
export async function saveCreativeFields(user: CurrentUser, eventId: string, deadline: Date | null, items: CreativeFieldInput[], ip: string) {
  requireOrganizer(user, eventId);
  const kept = items.filter((i) => !i.remove);
  if (kept.length === 0) throw new AppError("En az bir girdi alanı olmalı.");
  if (kept.length > 12) throw new AppError("En fazla 12 girdi alanı tanımlanabilir.");
  const existing = await db.creativeField.findMany({ where: { eventId }, include: { _count: { select: { inputs: true } } } });
  const byId = new Map(existing.map((f) => [f.id, f]));
  for (const i of items) {
    if (!i.id) continue;
    const f = byId.get(i.id);
    if (!f) throw new ForbiddenError(); // başka etkinliğin alanı
    if (f._count.inputs > 0 && (i.remove || i.type !== f.type)) throw new AppError(`"${f.label}" alanına girdi verilmiş; silinemez ve türü değiştirilemez.`);
  }
  await db.$transaction(async (tx) => {
    for (const i of items.filter((x) => x.remove && x.id)) await tx.creativeField.delete({ where: { id: i.id } });
    let order = 0;
    for (const i of kept) {
      const data = { label: i.label, type: i.type, sortOrder: order++ };
      if (i.id) await tx.creativeField.update({ where: { id: i.id }, data });
      else await tx.creativeField.create({ data: { ...data, eventId } });
    }
    await tx.event.update({ where: { id: eventId }, data: { creativeDeadline: deadline } });
    await audit({ actorId: user.id, action: "creative.fields", entity: "Event", entityId: eventId, ip }, tx);
  });
}

/**
 * Katılımcının girdileri. Son tarihe kadar düzenlenebilir; boş bırakılan alanın kaydı silinir
 * (eksik girdi takibinde "eksik" görünür).
 */
export async function submitCreativeInputs(user: CurrentUser, eventId: string, values: Record<string, string>, ip: string) {
  const isParticipant = user.memberships.some((m) => m.eventId === eventId && m.role === "PARTICIPANT");
  if (!isParticipant) throw new ForbiddenError("Yalnızca katılımı onaylanmış katılımcılar girdi verebilir.");
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId }, select: { creativeDeadline: true, creativeFields: true } });
  if (event.creativeDeadline && event.creativeDeadline < new Date()) throw new AppError("Yaratıcı girdilerin son tarihi geçti; artık düzenlenemez.");

  const errors: Record<string, string[]> = {};
  const toSave: { fieldId: string; value: string }[] = [];
  const toClear: string[] = [];
  for (const f of event.creativeFields) {
    const raw = (values[f.id] ?? "").trim();
    if (raw === "") {
      toClear.push(f.id);
      continue;
    }
    const err = validateCreativeValue(f.type, raw);
    if (err) errors[f.id] = [err];
    else toSave.push({ fieldId: f.id, value: f.type === "COLOR" ? raw.toLowerCase() : raw });
  }
  if (Object.keys(errors).length) return { ok: false as const, errors };

  await db.$transaction(async (tx) => {
    await tx.creativeInput.deleteMany({ where: { userId: user.id, fieldId: { in: toClear } } });
    for (const s of toSave) {
      await tx.creativeInput.upsert({
        where: { fieldId_userId: { fieldId: s.fieldId, userId: user.id } },
        update: { value: s.value },
        create: { fieldId: s.fieldId, userId: user.id, value: s.value },
      });
    }
    await audit({ actorId: user.id, action: "creative.submit", entity: "Event", entityId: eventId, ip }, tx);
  });
  return { ok: true as const, saved: toSave.length, total: event.creativeFields.length };
}

/** Kullanıcının kendi girdileri (başkasının girdisi bu fonksiyondan asla dönmez). */
export async function myCreativeInputs(userId: string, eventId: string) {
  const rows = await db.creativeInput.findMany({ where: { userId, field: { eventId } }, select: { fieldId: true, value: true } });
  return new Map(rows.map((r) => [r.fieldId, r.value]));
}

/**
 * Eksik girdi takibi (organizatör). İçerik DÖNMEZ; yalnızca kimin kaç alanı doldurduğu döner:
 * girdiler takım oluşana kadar herkesten, sonrasında takım dışındaki herkesten gizlidir.
 */
export async function creativeStatus(user: CurrentUser, eventId: string) {
  requireOrganizer(user, eventId);
  const [people, total, counts] = await Promise.all([
    confirmedParticipants(eventId),
    db.creativeField.count({ where: { eventId } }),
    db.creativeInput.groupBy({ by: ["userId"], where: { field: { eventId } }, _count: true }),
  ]);
  const done = new Map(counts.map((c) => [c.userId, c._count]));
  return { total, rows: people.map((p) => ({ id: p.id, name: p.name, category: p.category, filled: done.get(p.id) ?? 0 })) };
}

// ─────────────────────────── Takım oluşturma ───────────────────────────

export async function saveTeamConfig(user: CurrentUser, eventId: string, config: TeamConfig, ip: string) {
  requireOrganizer(user, eventId);
  const err = validateConfig(config);
  if (err) throw new AppError(err);
  if (config.teamCount > 100 || config.programmers > 20 || config.designers > 20) throw new AppError("Takım ayarları makul sınırların dışında.");
  await db.event.update({ where: { id: eventId }, data: { teamCount: config.teamCount, teamProgrammers: config.programmers, teamDesigners: config.designers } });
  await audit({ actorId: user.id, action: "team.config", entity: "Event", entityId: eventId, ip, meta: config });
}

/** Ön izleme: dağılım hesaplanır ve geçmişe yazılır ama takımlar henüz OLUŞMAZ. */
export async function previewTeams(user: CurrentUser, eventId: string, ip: string) {
  requireOrganizer(user, eventId);
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId }, select: { teamCount: true, teamProgrammers: true, teamDesigners: true } });
  const config = configOf(event);
  const seed = randomToken(9);
  let result: Generation;
  try {
    result = generateTeams(await confirmedParticipants(eventId), config, seed);
  } catch (e) {
    if (e instanceof TeamRuleError) throw new AppError(e.message); // yetersiz katılımcı: takım üretilmez
    throw e;
  }
  const gen = await db.teamGeneration.create({ data: { eventId, actorId: user.id, seed, config, result } });
  await audit({ actorId: user.id, action: "team.preview", entity: "TeamGeneration", entityId: gen.id, ip });
  return gen.id;
}

/**
 * Ön izlemeyi uygular: takımlar oluşturulur ve katılımcılara açıklanır.
 * Uygulamadan hemen önce dağılım güncel katılımcı listesi ve ayarlarla YENİDEN denetlenir
 * (ön izlemeden sonra biri ayrılmış ya da ayar değişmiş olabilir). Game Jam başladıktan sonra
 * toptan yeniden oluşturma yapılamaz; yalnızca gerekçeli manuel değişiklik mümkündür.
 */
export async function applyGeneration(user: CurrentUser, generationId: string, ip: string) {
  const gen = await db.teamGeneration.findUnique({ where: { id: generationId } });
  if (!gen) throw new NotFoundError("Ön izleme bulunamadı.");
  requireOrganizer(user, gen.eventId);
  if (gen.appliedAt) throw new AppError("Bu dağılım zaten uygulanmış.");
  const result = gen.result as unknown as Generation;

  const { people, eventName } = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${gen.eventId} FOR UPDATE`; // aynı anda iki uygulama yarışmasın
    const event = await tx.event.findUniqueOrThrow({
      where: { id: gen.eventId },
      select: { name: true, jamStart: true, teamCount: true, teamProgrammers: true, teamDesigners: true, _count: { select: { teams: true } } },
    });
    if (event._count.teams > 0 && event.jamStart && event.jamStart <= new Date()) {
      throw new AppError("Game Jam başladı; takımlar toptan yeniden oluşturulamaz. Gerekçeli manuel değişiklik yapın.");
    }
    const config = configOf(event);
    // Alan alan karşılaştırılır: PostgreSQL jsonb anahtar sırasını korumaz, metin karşılaştırması yanıltır.
    const saved = gen.config as unknown as TeamConfig;
    if (saved.teamCount !== config.teamCount || saved.programmers !== config.programmers || saved.designers !== config.designers) throw new AppError("Takım ayarları ön izlemeden sonra değişti. Yeniden ön izleme oluşturun.");
    const candidates = await confirmedParticipants(gen.eventId, tx);
    const problem = checkGeneration(result, candidates as Candidate[], config);
    if (problem) throw new AppError(problem);

    const category = new Map(candidates.map((c) => [c.id, c.category as ApplicantCategory]));
    await tx.team.deleteMany({ where: { eventId: gen.eventId } }); // önceki dağılım (varsa) yerini yenisine bırakır
    for (const t of result.teams) {
      await tx.team.create({
        data: {
          eventId: gen.eventId, name: `Takım ${t.index}`,
          members: { create: t.memberIds.map((id) => ({ eventId: gen.eventId, userId: id, category: category.get(id)! })) },
        },
      });
    }
    await tx.teamGeneration.update({ where: { id: gen.id }, data: { appliedAt: new Date() } });
    await tx.event.update({ where: { id: gen.eventId }, data: { teamsPublishedAt: new Date() } });
    await audit({ actorId: user.id, action: "team.apply", entity: "TeamGeneration", entityId: gen.id, ip, meta: { teams: result.teams.length, replaced: event._count.teams } }, tx);
    return { people: candidates.filter((c) => result.teams.some((t) => t.memberIds.includes(c.id))), eventName: event.name };
  });

  await notify({ userIds: people.map((p) => p.id), eventId: gen.eventId, kind: "team", title: `${eventName}: takımın belli oldu`, body: "Takımını ve takım arkadaşlarını görebilirsin.", href: "/panel/takimlar" });
  await sendMailMany("team_assigned", gen.eventId, people.map((p) => ({ to: p.email, vars: { ad: p.firstName, etkinlik: eventName, link: appUrl("/panel/takimlar") } })));
  return result.teams.length;
}

/** Gerekçeli manuel değişiklik: katılımcıyı başka takıma taşı, takıma ekle ya da takımdan çıkar. */
export async function moveMember(user: CurrentUser, eventId: string, userId: string, toTeamId: string | null, reason: string, ip: string) {
  requireOrganizer(user, eventId);
  const person = (await confirmedParticipants(eventId)).find((p) => p.id === userId);
  if (!person) throw new AppError("Bu kişi etkinliğin onaylı katılımcısı değil.");
  const toTeam = toTeamId ? await db.team.findUnique({ where: { id: toTeamId } }) : null;
  if (toTeamId && (!toTeam || toTeam.eventId !== eventId)) throw new AppError("Hedef takım bu etkinliğe ait değil.");

  await db.$transaction(async (tx) => {
    const current = await tx.teamMember.findUnique({ where: { eventId_userId: { eventId, userId } }, include: { team: { select: { name: true } } } });
    if ((current?.teamId ?? null) === toTeamId) throw new AppError("Katılımcı zaten bu durumda.");
    if (toTeam) {
      await tx.teamMember.upsert({
        where: { eventId_userId: { eventId, userId } },
        update: { teamId: toTeam.id },
        create: { teamId: toTeam.id, eventId, userId, category: person.category },
      });
    } else if (current) {
      await tx.teamMember.delete({ where: { id: current.id } });
    }
    await tx.teamChange.create({ data: { eventId, actorId: user.id, userId, fromTeam: current?.team.name ?? null, toTeam: toTeam?.name ?? null, reason } });
    await audit({ actorId: user.id, action: "team.move", entity: "Event", entityId: eventId, ip, meta: { userId, from: current?.teamId ?? null, to: toTeamId, reason } }, tx);
  });
}

/**
 * Katılımcının etkinlikten ayrılması: takım üyeliği ve KATILIMCI rolü kaldırılır, başvuru
 * "geri çekildi" olur. Roller her istekte veritabanından okunduğu için ayrılan kişinin takım
 * alanına ve eğitimlere erişimi bir sonraki isteğinde kesilir (kabul testi 12).
 */
export async function removeParticipant(user: CurrentUser, eventId: string, userId: string, reason: string, ip: string) {
  requireOrganizer(user, eventId);
  await db.$transaction(async (tx) => {
    const app = await tx.application.findUnique({ where: { eventId_userId: { eventId, userId } }, select: { id: true, status: true } });
    if (!app || app.status !== "CONFIRMED") throw new AppError("Bu kişi etkinliğin onaylı katılımcısı değil.");
    const current = await tx.teamMember.findUnique({ where: { eventId_userId: { eventId, userId } }, include: { team: { select: { name: true } } } });
    if (current) await tx.teamMember.delete({ where: { id: current.id } });
    await tx.eventMember.deleteMany({ where: { eventId, userId, role: "PARTICIPANT" } });
    await tx.application.update({ where: { id: app.id }, data: { status: "WITHDRAWN", decisionReason: reason, decidedById: user.id, decidedAt: new Date() } });
    await tx.teamChange.create({ data: { eventId, actorId: user.id, userId, fromTeam: current?.team.name ?? null, toTeam: null, reason: `Etkinlikten ayrıldı: ${reason}` } });
    await audit({ actorId: user.id, action: "participant.remove", entity: "Event", entityId: eventId, ip, meta: { userId, reason } }, tx);
  });
}

// ─────────────────────────── Takım sayfası ───────────────────────────

/**
 * Erişim: üye tam erişir; organizatör ve eğitmen (mentor) profili ve üyeleri görür ama özel
 * çalışma alanını ve yaratıcı girdileri görmez.
 */
export async function teamAccess(user: CurrentUser, team: { id: string; eventId: string }) {
  const member = !!(await db.teamMember.findFirst({ where: { teamId: team.id, userId: user.id }, select: { id: true } }));
  return {
    member,
    organizer: hasEventRole(user, team.eventId, ["ORGANIZER"]),
    mentor: hasEventRole(user, team.eventId, ["INSTRUCTOR", "ASSISTANT_INSTRUCTOR"]),
  };
}

export async function getTeamForViewer(user: CurrentUser, teamId: string) {
  const team = await db.team.findUnique({
    where: { id: teamId },
    include: {
      event: { select: { id: true, name: true, slug: true } },
      members: { include: { user: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { category: "asc" } },
    },
  });
  if (!team) return null;
  const access = await teamAccess(user, team);
  if (!access.member && !access.organizer && !access.mentor) return null; // başka takımın varlığı da gizlenir

  // Özel içerik yalnızca üyeler için sorgulanır: çalışma alanı ve takım arkadaşlarının yaratıcı girdileri.
  const [posts, inputs] = access.member
    ? await Promise.all([
        db.teamPost.findMany({ where: { teamId }, orderBy: { createdAt: "desc" }, take: 100, include: { author: { select: { firstName: true, lastName: true } } } }),
        db.creativeInput.findMany({
          where: { userId: { in: team.members.map((m) => m.userId) }, field: { eventId: team.eventId } },
          select: { userId: true, value: true, field: { select: { id: true, label: true, type: true, sortOrder: true } } },
          orderBy: { field: { sortOrder: "asc" } },
        }),
      ])
    : [[], []];
  return { team, access, posts, inputs };
}

export async function updateTeamProfile(user: CurrentUser, teamId: string, input: { name: string; description?: string; logoUrl?: string }, ip: string) {
  const team = await db.team.findUnique({ where: { id: teamId } });
  if (!team) throw new NotFoundError("Takım bulunamadı.");
  const access = await teamAccess(user, team);
  if (!access.member && !access.organizer) throw new ForbiddenError();
  try {
    await db.team.update({ where: { id: teamId }, data: { name: input.name, description: input.description ?? null, logoUrl: input.logoUrl ?? null } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AppError("Bu etkinlikte aynı adda başka bir takım var.");
    throw e;
  }
  await audit({ actorId: user.id, action: "team.profile", entity: "Team", entityId: teamId, ip });
}

export async function postToTeam(user: CurrentUser, teamId: string, body: string) {
  const team = await db.team.findUnique({ where: { id: teamId } });
  if (!team) throw new NotFoundError("Takım bulunamadı.");
  if (!(await teamAccess(user, team)).member) throw new ForbiddenError("Çalışma alanına yalnızca takım üyeleri yazabilir.");
  await db.teamPost.create({ data: { teamId, authorId: user.id, body } });
}

/** Organizatör panosu: ayarlar, mevcut takımlar, açıkta kalanlar, son ön izleme ve geçmiş. */
export async function getTeamBoard(user: CurrentUser, eventId: string) {
  requireOrganizer(user, eventId);
  const [event, people, teams, generations, changes] = await Promise.all([
    db.event.findUniqueOrThrow({ where: { id: eventId }, select: { name: true, jamStart: true, teamsPublishedAt: true, teamCount: true, teamProgrammers: true, teamDesigners: true } }),
    confirmedParticipants(eventId),
    db.team.findMany({ where: { eventId }, orderBy: { createdAt: "asc" }, include: { members: true, _count: { select: { posts: true } } } }),
    db.teamGeneration.findMany({ where: { eventId }, orderBy: { createdAt: "desc" }, take: 8 }),
    db.teamChange.findMany({ where: { eventId }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const names = new Map(people.map((p) => [p.id, p]));
  const actorIds = [...new Set([...generations.map((g) => g.actorId), ...changes.flatMap((c) => [c.actorId, c.userId])])];
  const actors = new Map((await db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, firstName: true, lastName: true } })).map((u) => [u.id, `${u.firstName} ${u.lastName}`]));
  const assigned = new Set(teams.flatMap((t) => t.members.map((m) => m.userId)));
  const latest = generations[0];
  return {
    event, config: configOf(event), people, names, actors, teams,
    unassigned: people.filter((p) => !assigned.has(p.id)),
    counts: { programmers: people.filter((p) => p.category === "PROGRAMMER").length, designers: people.filter((p) => p.category === "DESIGNER").length },
    preview: latest && !latest.appliedAt ? { id: latest.id, result: latest.result as unknown as Generation, createdAt: latest.createdAt } : null,
    generations, changes,
  };
}

export function myTeams(userId: string) {
  return db.teamMember.findMany({
    where: { userId },
    select: { team: { select: { id: true, name: true, logoUrl: true, event: { select: { name: true } }, _count: { select: { members: true } } } } },
    orderBy: { joinedAt: "desc" },
  });
}
