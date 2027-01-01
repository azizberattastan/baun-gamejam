import "server-only";
import { Prisma, type GameImageKind, type SupportStatus, type TaskStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { hasEventRole } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { randomToken } from "@/lib/crypto";
import { appUrl } from "@/lib/email";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { fmtDate } from "@/lib/event-phase";
import { commitBuild, deleteMedia, discardBuild, extractBuild, saveImage } from "@/lib/files";
import { gameSlug, nextVersion, submissionBlockReason, validateExtension } from "@/lib/jam-rules";
import { sendMailMany } from "./mailer";
import { notify } from "./notifications";

// ─────────────────────────── Yetki ───────────────────────────

/**
 * Kullanıcının bir takımla ilişkisi.
 *  member: takım üyesi (görev, devlog, destek, teslim yazabilir)
 *  organizer: etkinlik organizatörü (izler, yayınlar, süre uzatır)
 *  mentor: etkinliğin eğitmeni / yardımcı eğitmeni (devlog okur, destek taleplerini yanıtlar)
 */
export async function teamScope(user: CurrentUser, teamId: string) {
  const team = await db.team.findUnique({
    where: { id: teamId },
    include: { event: { select: { id: true, name: true, slug: true, jamStart: true, jamEnd: true, themeRevealAt: true } } },
  });
  if (!team) return null;
  const member = !!(await db.teamMember.findFirst({ where: { teamId, userId: user.id }, select: { id: true } }));
  const organizer = hasEventRole(user, team.eventId, ["ORGANIZER"]);
  const mentor = hasEventRole(user, team.eventId, ["INSTRUCTOR", "ASSISTANT_INSTRUCTOR"]);
  if (!member && !organizer && !mentor) return null; // ilgisi olmayan kişiye takımın varlığı da gösterilmez
  return { team, member, organizer, mentor };
}

async function requireMember(user: CurrentUser, teamId: string) {
  const scope = await teamScope(user, teamId);
  if (!scope) throw new NotFoundError("Takım bulunamadı.");
  if (!scope.member) throw new ForbiddenError("Bu işlemi yalnızca takım üyeleri yapabilir.");
  return scope;
}

// ─────────────────────────── Görevler ───────────────────────────

async function assertAssignee(teamId: string, assigneeId: string | null) {
  if (assigneeId && !(await db.teamMember.findFirst({ where: { teamId, userId: assigneeId }, select: { id: true } }))) {
    throw new AppError("Görev yalnızca takım üyelerine atanabilir.");
  }
}

export async function createTask(user: CurrentUser, teamId: string, input: { title: string; description?: string; assigneeId: string | null }) {
  await requireMember(user, teamId);
  await assertAssignee(teamId, input.assigneeId);
  return db.teamTask.create({ data: { teamId, title: input.title, description: input.description ?? null, assigneeId: input.assigneeId, createdById: user.id } });
}

export async function updateTask(user: CurrentUser, taskId: string, input: { status?: TaskStatus; assigneeId?: string | null }) {
  const task = await db.teamTask.findUnique({ where: { id: taskId } });
  if (!task) throw new NotFoundError("Görev bulunamadı.");
  await requireMember(user, task.teamId);
  if (input.assigneeId !== undefined) await assertAssignee(task.teamId, input.assigneeId);
  await db.teamTask.update({ where: { id: taskId }, data: input });
  return task.teamId;
}

export async function deleteTask(user: CurrentUser, taskId: string) {
  const task = await db.teamTask.findUnique({ where: { id: taskId } });
  if (!task) throw new NotFoundError("Görev bulunamadı.");
  await requireMember(user, task.teamId);
  await db.teamTask.delete({ where: { id: taskId } });
  return task.teamId;
}

// ─────────────────────────── Devlog ve depo ───────────────────────────

export async function addDevlog(user: CurrentUser, teamId: string, input: { title: string; body: string }) {
  await requireMember(user, teamId);
  await db.devlog.create({ data: { teamId, authorId: user.id, ...input } });
}

export async function setRepoUrl(user: CurrentUser, teamId: string, url: string | null, ip: string) {
  await requireMember(user, teamId);
  await db.team.update({ where: { id: teamId }, data: { repoUrl: url } });
  await audit({ actorId: user.id, action: "team.repo", entity: "Team", entityId: teamId, ip });
}

// ─────────────────────────── Destek talepleri ───────────────────────────

export async function openSupport(user: CurrentUser, teamId: string, input: { subject: string; body: string }) {
  const { team } = await requireMember(user, teamId);
  const req = await db.supportRequest.create({ data: { eventId: team.eventId, teamId, authorId: user.id, ...input } });
  // Etkinliğin eğitmenleri ve yardımcıları bilgilendirilir.
  const mentors = await db.user.findMany({
    where: { isActive: true, memberships: { some: { eventId: team.eventId, role: { in: ["INSTRUCTOR", "ASSISTANT_INSTRUCTOR"] } } } },
    select: { id: true, email: true, firstName: true },
  });
  await notify({ userIds: mentors.map((m) => m.id), eventId: team.eventId, kind: "support", title: `Destek talebi: ${input.subject}`, body: `${team.name} takımı destek istiyor.`, href: "/panel/destek" });
  await sendMailMany("support_opened", team.eventId, mentors.map((m) => ({ to: m.email, vars: { ad: m.firstName, takim: team.name, konu: input.subject, link: appUrl("/panel/destek") } })));
  return req.id;
}

async function supportScope(user: CurrentUser, requestId: string) {
  const req = await db.supportRequest.findUnique({ where: { id: requestId } });
  if (!req) throw new NotFoundError("Talep bulunamadı.");
  const scope = await teamScope(user, req.teamId);
  // Başka takımın üyesi talebi göremez; eğitmen ve organizatör etkinliğin tüm taleplerini görür.
  if (!scope) throw new NotFoundError("Talep bulunamadı.");
  return { req, ...scope, staff: scope.mentor || scope.organizer };
}

export async function replySupport(user: CurrentUser, requestId: string, body: string) {
  const s = await supportScope(user, requestId);
  await db.$transaction(async (tx) => {
    await tx.supportReply.create({ data: { requestId, authorId: user.id, body } });
    // Eğitmenin ilk yanıtı talebi "ilgileniliyor" yapar ve üstlenir; takımın yanıtı çözülmüş talebi yeniden açar.
    if (s.staff && !s.member && s.req.status === "OPEN") await tx.supportRequest.update({ where: { id: requestId }, data: { status: "IN_PROGRESS", handlerId: user.id } });
    if (s.member && s.req.status === "RESOLVED") await tx.supportRequest.update({ where: { id: requestId }, data: { status: "OPEN", resolvedAt: null } });
  });
  return s.req.teamId;
}

export async function setSupportStatus(user: CurrentUser, requestId: string, status: SupportStatus) {
  const s = await supportScope(user, requestId);
  // Takım yalnızca kendi talebini "çözüldü" yapabilir; diğer durum değişiklikleri eğitmen/organizatöre aittir.
  if (!s.staff && status !== "RESOLVED") throw new ForbiddenError();
  await db.supportRequest.update({
    where: { id: requestId },
    data: { status, resolvedAt: status === "RESOLVED" ? new Date() : null, ...(s.staff && status !== "OPEN" ? { handlerId: user.id } : {}) },
  });
  return s.req.teamId;
}

/** Eğitmen / organizatör için etkinliğin destek talepleri. */
export async function listSupport(user: CurrentUser, eventId: string) {
  if (!hasEventRole(user, eventId, ["ORGANIZER", "INSTRUCTOR", "ASSISTANT_INSTRUCTOR"])) throw new ForbiddenError();
  return db.supportRequest.findMany({
    where: { eventId },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    include: {
      team: { select: { id: true, name: true } },
      author: { select: { firstName: true, lastName: true } },
      replies: { orderBy: { createdAt: "asc" }, include: { author: { select: { firstName: true, lastName: true } } } },
    },
  });
}

// ─────────────────────────── Süre uzatma ───────────────────────────

/** Teslim süresini uzatır. Gerekçe zorunludur; uzatma kayda geçer ve katılımcılara bildirilir. */
export async function extendDeadline(user: CurrentUser, eventId: string, newEnd: Date, reason: string, ip: string) {
  if (!hasEventRole(user, eventId, ["ORGANIZER"])) throw new ForbiddenError();
  const event = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${eventId} FOR UPDATE`;
    const e = await tx.event.findUniqueOrThrow({ where: { id: eventId }, select: { name: true, jamEnd: true, resultsAt: true } });
    const err = validateExtension(e.jamEnd, newEnd);
    if (err) throw new AppError(err);
    if (e.resultsAt && newEnd >= e.resultsAt) throw new AppError("Yeni bitiş, sonuç açıklama tarihinden önce olmalı. Önce sonuç tarihini ileri alın.");
    await tx.event.update({ where: { id: eventId }, data: { jamEnd: newEnd } });
    await tx.deadlineExtension.create({ data: { eventId, actorId: user.id, oldEnd: e.jamEnd!, newEnd, reason } });
    await audit({ actorId: user.id, action: "jam.extend", entity: "Event", entityId: eventId, ip, meta: { from: e.jamEnd!.toISOString(), to: newEnd.toISOString(), reason } }, tx);
    return e;
  });
  const people = await db.user.findMany({ where: { isActive: true, teamMemberships: { some: { eventId } } }, select: { id: true, email: true, firstName: true } });
  await notify({ userIds: people.map((p) => p.id), eventId, kind: "jam", title: `${event.name}: teslim süresi uzatıldı`, body: `Yeni bitiş: ${fmtDate(newEnd, true)}. Gerekçe: ${reason}`, href: "/panel/takimlar" });
  await sendMailMany("jam_extended", eventId, people.map((p) => ({ to: p.email, vars: { ad: p.firstName, etkinlik: event.name, yeni_bitis: fmtDate(newEnd, true), gerekce: reason } })));
}

// ─────────────────────────── Oyun kaydı ve teslim ───────────────────────────

export type GameInput = {
  title: string; description: string; genre?: string; engine?: string; technologies?: string;
  trailerUrl?: string; sourceUrl?: string; instructions?: string; credits: { userId: string; role: string }[];
};

/**
 * Oyun kaydı (ad, açıklama, tür, motor, bağlantılar, üyelerin görevleri). Yalnızca takım üyeleri,
 * yalnızca yarışma penceresi içinde değiştirebilir. Adres (slug) ilk kayıtta belirlenir ve
 * sonradan DEĞİŞMEZ: oyun sayfasının bağlantısı kalıcıdır.
 */
export async function saveGame(user: CurrentUser, teamId: string, input: GameInput, ip: string) {
  const { team } = await requireMember(user, teamId);
  const blocked = submissionBlockReason(team.event);
  if (blocked) throw new AppError(blocked);

  const memberIds = new Set((await db.teamMember.findMany({ where: { teamId }, select: { userId: true } })).map((m) => m.userId));
  const credits = input.credits.filter((c) => c.role && memberIds.has(c.userId)); // takım dışı kişi eklenemez
  const data = {
    title: input.title, description: input.description, genre: input.genre ?? null, engine: input.engine ?? null,
    technologies: input.technologies ?? null, trailerUrl: input.trailerUrl ?? null, sourceUrl: input.sourceUrl ?? null, instructions: input.instructions ?? null,
  };

  return db.$transaction(async (tx) => {
    const existing = await tx.game.findUnique({ where: { teamId }, select: { id: true } });
    let gameId = existing?.id;
    if (existing) {
      await tx.game.update({ where: { id: existing.id }, data });
    } else {
      let slug = gameSlug(input.title);
      if (await tx.game.findUnique({ where: { slug }, select: { id: true } })) slug = `${slug}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
      gameId = (await tx.game.create({ data: { ...data, slug, teamId, eventId: team.eventId } })).id;
    }
    await tx.gameCredit.deleteMany({ where: { gameId } });
    if (credits.length) await tx.gameCredit.createMany({ data: credits.map((c) => ({ gameId: gameId!, userId: c.userId, role: c.role })) });
    await audit({ actorId: user.id, action: existing ? "game.update" : "game.create", entity: "Game", entityId: gameId, ip }, tx);
    return gameId!;
  });
}

/**
 * Yeni sürüm teslimi. Her teslim yeni bir satırdır; eski sürümler değişmez (sürüm geçmişi).
 * Oyun satırı kilitlenir: aynı anda iki teslim gelse de sürüm numaraları çakışmaz.
 * Son teslim edilen sürüm, takım başkasını seçmedikçe jüriye sunulacak sürümdür.
 */
/** Bir takımın yükleyebileceği derlemelerin toplam (açılmış) boyutu. */
const TEAM_BUILD_QUOTA = 300 * 1024 * 1024;

export async function submitVersion(
  user: CurrentUser,
  teamId: string,
  input: { notes?: string; downloadUrl?: string; build?: Uint8Array },
  ip: string,
) {
  const { team } = await requireMember(user, teamId);
  if (!input.downloadUrl && !input.build) throw new AppError("Oyun dosyası (HTML5 zip) yükleyin ya da indirme bağlantısı girin.");
  // Zip önce doğrulanır ve geçici klasöre açılır; kural dışıysa veritabanına hiçbir şey yazılmaz.
  const build = input.build ? await extractBuild(input.build) : null;

  let created: { id: string; version: number };
  try {
    created = await db.$transaction(async (tx) => {
      const game = await tx.game.findUnique({ where: { teamId }, select: { id: true } });
      if (!game) throw new AppError("Önce oyun bilgilerini kaydedin.");
      await tx.$queryRaw`SELECT id FROM "Game" WHERE id = ${game.id} FOR UPDATE`;
      // Son tarih kontrolü kilit altında, güncel etkinlik verisiyle yapılır (kabul testi 13).
      const event = await tx.event.findUniqueOrThrow({ where: { id: team.eventId }, select: { jamStart: true, jamEnd: true } });
      const blocked = submissionBlockReason(event);
      if (blocked) throw new AppError(blocked);

      const previous = await tx.gameSubmission.findMany({ where: { gameId: game.id }, select: { version: true, buildBytes: true } });
      if (build) {
        const used = previous.reduce((sum, v) => sum + (v.buildBytes ?? 0), 0);
        if (used + build.bytes > TEAM_BUILD_QUOTA) throw new AppError("Takımın 300 MB'lık depolama kotası doldu. Daha küçük bir derleme yükleyin.");
      }
      const sub = await tx.gameSubmission.create({
        data: {
          gameId: game.id, version: nextVersion(previous.map((v) => v.version)), submittedById: user.id,
          notes: input.notes ?? null, downloadUrl: input.downloadUrl ?? null,
          ...(build ? { playToken: randomToken(32), buildFiles: build.files, buildBytes: build.bytes } : {}),
        },
      });
      const current = await tx.game.findUniqueOrThrow({ where: { id: game.id }, select: { status: true } });
      await tx.game.update({ where: { id: game.id }, data: { finalSubmissionId: sub.id, status: current.status === "DRAFT" ? "SUBMITTED" : current.status } });
      await audit({ actorId: user.id, action: "game.submit", entity: "Game", entityId: game.id, ip, meta: { version: sub.version, build: !!build } }, tx);
      return { id: sub.id, version: sub.version };
    });
  } catch (e) {
    if (build) await discardBuild(build.tmpDir); // kayıt oluşmadıysa açılan dosyalar da silinir
    throw e;
  }
  if (build) {
    try {
      await commitBuild(build.tmpDir, created.id);
    } catch (e) {
      // Dosyalar yerine taşınamadıysa sürüm "oynanabilir" görünmemeli.
      await db.gameSubmission.update({ where: { id: created.id }, data: { playToken: null, buildFiles: null, buildBytes: null } });
      await discardBuild(build.tmpDir);
      throw e;
    }
  }
  return created.version;
}

// ─────────────────────────── Kapak ve ekran görüntüleri ───────────────────────────

const MAX_SCREENSHOTS = 6;

/** Görsel ekleme. Kapak tektir (yenisi eskisinin yerini alır); en fazla 6 ekran görüntüsü. */
export async function addGameImage(user: CurrentUser, teamId: string, kind: GameImageKind, file: File, ip: string) {
  const { team } = await requireMember(user, teamId);
  const blocked = submissionBlockReason(team.event);
  if (blocked) throw new AppError(blocked);
  const game = await db.game.findUnique({ where: { teamId }, select: { id: true, images: { include: { file: { select: { storedName: true } } } } } });
  if (!game) throw new AppError("Önce oyun bilgilerini kaydedin.");
  if (kind === "SCREENSHOT" && game.images.filter((i) => i.kind === "SCREENSHOT").length >= MAX_SCREENSHOTS) {
    throw new AppError(`En fazla ${MAX_SCREENSHOTS} ekran görüntüsü eklenebilir.`);
  }
  const stored = await saveImage(file, user.id); // tür ve boyut burada doğrulanır
  const oldCovers = kind === "COVER" ? game.images.filter((i) => i.kind === "COVER") : [];
  await db.$transaction(async (tx) => {
    for (const c of oldCovers) await tx.storedFile.delete({ where: { id: c.fileId } }); // GameImage zincirleme silinir
    await tx.gameImage.create({ data: { gameId: game.id, fileId: stored.id, kind, sortOrder: game.images.length } });
    await audit({ actorId: user.id, action: "game.image_add", entity: "Game", entityId: game.id, ip, meta: { kind } }, tx);
  });
  for (const c of oldCovers) await deleteMedia(c.file.storedName);
}

export async function removeGameImage(user: CurrentUser, imageId: string, ip: string) {
  const image = await db.gameImage.findUnique({ where: { id: imageId }, include: { game: { select: { id: true, teamId: true } }, file: { select: { id: true, storedName: true } } } });
  if (!image) throw new NotFoundError("Görsel bulunamadı.");
  const { team } = await requireMember(user, image.game.teamId);
  const blocked = submissionBlockReason(team.event);
  if (blocked) throw new AppError(blocked);
  await db.storedFile.delete({ where: { id: image.file.id } });
  await deleteMedia(image.file.storedName);
  await audit({ actorId: user.id, action: "game.image_remove", entity: "Game", entityId: image.game.id, ip });
  return image.game.teamId;
}

/**
 * Görseli kim görebilir? Yayınlanmış oyunun görselleri herkese açıktır; yayınlanmamış oyunun
 * görsellerini yalnızca takım, organizatör, eğitmenler ve etkinliğin jüri üyeleri görür.
 */
export async function mediaForViewer(user: CurrentUser | null, fileId: string) {
  const file = await db.storedFile.findUnique({
    where: { id: fileId },
    select: { storedName: true, mimeType: true, kind: true, gameImage: { select: { game: { select: { status: true, teamId: true, eventId: true } } } } },
  });
  if (!file || file.kind !== "image" || !file.gameImage) return null;
  const game = file.gameImage.game;
  // Jüri üyesi, değerlendireceği (henüz yayınlanmamış) oyunun görsellerini de görebilir.
  const juror = !!user?.memberships.some((m) => m.eventId === game.eventId && m.role === "JURY");
  if (game.status !== "PUBLISHED" && !juror && !(user && (await teamScope(user, game.teamId)))) return null;
  return { storedName: file.storedName, mimeType: file.mimeType, isPublic: game.status === "PUBLISHED" };
}

/** Takım, jüriye sunulacak sürümü seçer. Son tarihten sonra değiştiremez. */
export async function pinFinal(user: CurrentUser, teamId: string, submissionId: string, ip: string) {
  const { team } = await requireMember(user, teamId);
  const blocked = submissionBlockReason(team.event);
  if (blocked) throw new AppError(blocked);
  const sub = await db.gameSubmission.findUnique({ where: { id: submissionId }, include: { game: { select: { id: true, teamId: true } } } });
  if (!sub || sub.game.teamId !== teamId) throw new AppError("Sürüm bu takıma ait değil.");
  await db.game.update({ where: { id: sub.game.id }, data: { finalSubmissionId: sub.id } });
  await audit({ actorId: user.id, action: "game.pin_final", entity: "Game", entityId: sub.game.id, ip, meta: { version: sub.version } });
}

/** Organizatör, son tarihten sonra da kesin sürümü gerekçeyle değiştirebilir (kayıt altında). */
export async function overrideFinal(user: CurrentUser, gameId: string, submissionId: string, reason: string, ip: string) {
  const game = await db.game.findUnique({ where: { id: gameId }, select: { id: true, eventId: true } });
  if (!game || !hasEventRole(user, game.eventId, ["ORGANIZER"])) throw new NotFoundError("Oyun bulunamadı.");
  const sub = await db.gameSubmission.findUnique({ where: { id: submissionId } });
  if (!sub || sub.gameId !== gameId) throw new AppError("Sürüm bu oyuna ait değil.");
  await db.game.update({ where: { id: gameId }, data: { finalSubmissionId: sub.id } });
  await audit({ actorId: user.id, action: "game.override_final", entity: "Game", entityId: gameId, ip, meta: { version: sub.version, reason } });
}

/** Yayınlama organizatör onayıyla olur; teslimi olmayan oyun yayınlanamaz. */
export async function setPublished(user: CurrentUser, gameId: string, publish: boolean, ip: string) {
  const game = await db.game.findUnique({ where: { id: gameId }, select: { id: true, eventId: true, finalSubmissionId: true, status: true } });
  if (!game || !hasEventRole(user, game.eventId, ["ORGANIZER"])) throw new NotFoundError("Oyun bulunamadı.");
  if (publish && !game.finalSubmissionId) throw new AppError("Teslim edilmiş sürümü olmayan oyun yayınlanamaz.");
  await db.game.update({
    where: { id: gameId },
    data: publish ? { status: "PUBLISHED", publishedAt: new Date(), publishedById: user.id } : { status: game.finalSubmissionId ? "SUBMITTED" : "DRAFT", publishedAt: null, publishedById: null },
  });
  await audit({ actorId: user.id, action: publish ? "game.publish" : "game.unpublish", entity: "Game", entityId: gameId, ip });
}

// ─────────────────────────── Okuma ───────────────────────────

const publicGameSelect = {
  id: true, slug: true, title: true, description: true, genre: true, engine: true, technologies: true, trailerUrl: true, sourceUrl: true,
  instructions: true, publishedAt: true,
  team: { select: { name: true, logoUrl: true } },
  event: { select: { id: true, name: true, slug: true, year: true, activeTheme: true } },
  credits: { select: { role: true, user: { select: { firstName: true, lastName: true } } } },
  images: { select: { id: true, kind: true, fileId: true }, orderBy: { sortOrder: "asc" } },
  finalSubmission: { select: { version: true, downloadUrl: true, createdAt: true, playToken: true } },
} satisfies Prisma.GameSelect;

/** Herkese açık sorgular yalnızca YAYINLANMIŞ oyunları döndürür; e-posta gibi kişisel veri içermez. */
export const listPublishedGames = (eventId?: string) =>
  db.game.findMany({ where: { status: "PUBLISHED", ...(eventId ? { eventId } : {}) }, select: publicGameSelect, orderBy: { publishedAt: "desc" } });

/** Oyun kitaplığı araması: ad, tür, motor ve takım adında arama; etkinliğe göre süzme (sunucuda). */
export async function searchPublishedGames(filter: { q?: string; eventSlug?: string }) {
  const q = filter.q?.trim().slice(0, 60);
  const games = await db.game.findMany({
    where: {
      status: "PUBLISHED",
      ...(filter.eventSlug ? { event: { slug: filter.eventSlug } } : {}),
      ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { genre: { contains: q, mode: "insensitive" } }, { engine: { contains: q, mode: "insensitive" } }, { team: { name: { contains: q, mode: "insensitive" } } }] } : {}),
    },
    select: publicGameSelect, orderBy: { publishedAt: "desc" },
  });
  const events = await db.event.findMany({ where: { games: { some: { status: "PUBLISHED" } } }, select: { slug: true, name: true, year: true }, orderBy: [{ year: "desc" }, { applicationStart: "desc" }] });
  return { games, events };
}

export const getPublishedGame = (slug: string) => db.game.findFirst({ where: { slug, status: "PUBLISHED" }, select: publicGameSelect });

/** Organizatörün geliştirme ve teslim izleme panosu. */
export async function getJamBoard(user: CurrentUser, eventId: string) {
  if (!hasEventRole(user, eventId, ["ORGANIZER"])) throw new ForbiddenError();
  const [event, teams, tasks, openSupport, extensions] = await Promise.all([
    db.event.findUniqueOrThrow({ where: { id: eventId }, select: { name: true, jamStart: true, jamEnd: true, resultsAt: true, jamTheme: true, themeRevealAt: true } }),
    db.team.findMany({
      where: { eventId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true, name: true, logoUrl: true, repoUrl: true,
        _count: { select: { members: true, devlogs: true } },
        devlogs: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true, title: true } },
        game: {
          select: {
            id: true, slug: true, title: true, status: true, finalSubmissionId: true,
            submissions: { orderBy: { version: "desc" }, select: { id: true, version: true, createdAt: true, downloadUrl: true, playToken: true } },
          },
        },
      },
    }),
    db.teamTask.groupBy({ by: ["teamId", "status"], where: { team: { eventId } }, _count: true }),
    db.supportRequest.groupBy({ by: ["teamId"], where: { eventId, status: { not: "RESOLVED" } }, _count: true }),
    db.deadlineExtension.findMany({ where: { eventId }, orderBy: { createdAt: "desc" } }),
  ]);
  const count = (teamId: string, status: TaskStatus) => tasks.find((t) => t.teamId === teamId && t.status === status)?._count ?? 0;
  return {
    event, extensions,
    teams: teams.map((t) => ({
      ...t,
      tasks: { todo: count(t.id, "TODO"), doing: count(t.id, "DOING"), done: count(t.id, "DONE") },
      openSupport: openSupport.find((s) => s.teamId === t.id)?._count ?? 0,
    })),
  };
}
