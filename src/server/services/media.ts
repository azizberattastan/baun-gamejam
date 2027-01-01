import "server-only";
import { Prisma, type MediaKind, type MediaVisibility, type ReportReason } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { deleteMediaFiles, savePhoto, saveVideo } from "@/lib/files";
import {
  MEDIA_LIMITS, canDeleteComment, canDeletePost, canModerate, canPost, canViewPost, classifyUpload, cleanText, shouldAutoHide, type MediaViewer,
} from "@/lib/media-rules";
import { notify } from "./notifications";

// ─────────────────────────── Yetki yardımcıları ───────────────────────────

/** Kullanıcının bir etkinlikteki medya kimliği (rolleri o etkinlikle sınırlıdır). */
export function viewerFor(user: CurrentUser | null, eventId: string): MediaViewer {
  return user ? { id: user.id, isSystemAdmin: user.isSystemAdmin, roles: user.memberships.filter((m) => m.eventId === eventId).map((m) => m.role) } : null;
}

/** Yayında ya da arşivde olmayan (taslak) etkinliklerin medyası genel sorgularda yer almaz. */
const LIVE_EVENT = { status: { in: ["PUBLISHED", "ARCHIVED"] } } satisfies Prisma.EventWhereInput;

/** Görüntüleyenin görebileceği paylaşımlar için sorgu koşulu (liste sorgularında tek noktadan uygulanır). */
function visibleWhere(user: CurrentUser | null): Prisma.MediaPostWhereInput {
  if (user?.isSystemAdmin) return { status: "VISIBLE" };
  const memberOf = user ? [...new Set(user.memberships.map((m) => m.eventId))] : [];
  return { status: "VISIBLE", event: LIVE_EVENT, OR: [{ visibility: "PUBLIC" }, ...(memberOf.length ? [{ eventId: { in: memberOf } }] : [])] };
}

async function loadPost(postId: string) {
  return db.mediaPost.findUnique({
    where: { id: postId },
    select: { id: true, eventId: true, authorId: true, visibility: true, status: true, caption: true, file: { select: { id: true, storedName: true } }, event: { select: { status: true, name: true } } },
  });
}

/** Paylaşımı getirir; görüntüleyen göremiyorsa "bulunamadı" der (varlığı da sızdırılmaz). */
async function requireViewable(user: CurrentUser | null, postId: string) {
  const post = await loadPost(postId);
  const viewer = post ? viewerFor(user, post.eventId) : null;
  if (!post || !canViewPost(post, viewer) || (post.event.status === "DRAFT" && !canModerate(viewer))) throw new NotFoundError("Paylaşım bulunamadı.");
  return { post, viewer };
}

function requireVerified(user: CurrentUser) {
  if (!user.isActive || !user.emailVerifiedAt) throw new ForbiddenError("Bu işlem için e-posta adresinizi doğrulayın.");
}

// ─────────────────────────── Paylaşım ───────────────────────────

export type NewPost = {
  bytes: Uint8Array; originalName: string; caption?: string; visibility: MediaVisibility; albumId?: string | null; tagUserIds?: string[]; tagTeamIds?: string[];
};

/**
 * Fotoğraf / video paylaşımı. Etkinlikte rolü olan herkes paylaşabilir. Dosya türü içerikten
 * belirlenir; fotoğraf yeniden kodlanır (üstveri silinir, küçültülür). Veritabanı kaydı başarısız
 * olursa diske yazılan dosyalar geri alınır.
 */
export async function createPost(user: CurrentUser, eventId: string, input: NewPost, ip: string) {
  const event = await db.event.findFirst({ where: { id: eventId, ...LIVE_EVENT }, select: { id: true, name: true } });
  if (!event || !canPost(viewerFor(user, eventId))) throw new NotFoundError("Etkinlik bulunamadı.");
  requireVerified(user);
  const kind = classifyUpload(input.bytes);
  if (!kind.ok) throw new AppError(kind.error);
  const caption = cleanText(input.caption, MEDIA_LIMITS.caption, false, "Açıklama");
  if (!caption.ok) throw new AppError(caption.error);

  const tagUserIds = [...new Set(input.tagUserIds ?? [])];
  const tagTeamIds = [...new Set(input.tagTeamIds ?? [])];
  if (tagUserIds.length + tagTeamIds.length > MEDIA_LIMITS.tagsPerPost) throw new AppError(`Bir paylaşıma en fazla ${MEDIA_LIMITS.tagsPerPost} etiket eklenebilir.`);
  const [mine, album, members, teams] = await Promise.all([
    db.mediaPost.count({ where: { eventId, authorId: user.id } }),
    input.albumId ? db.mediaAlbum.findFirst({ where: { id: input.albumId, eventId }, select: { id: true } }) : null,
    tagUserIds.length ? db.eventMember.findMany({ where: { eventId, userId: { in: tagUserIds }, user: { isActive: true } }, select: { userId: true }, distinct: ["userId"] }) : [],
    tagTeamIds.length ? db.team.findMany({ where: { eventId, id: { in: tagTeamIds } }, select: { id: true, members: { select: { userId: true } } } }) : [],
  ]);
  if (mine >= MEDIA_LIMITS.postsPerUser) throw new AppError(`Bu etkinlikte en fazla ${MEDIA_LIMITS.postsPerUser} paylaşım yapabilirsiniz. Yenisini eklemek için eskilerden silin.`);
  if (input.albumId && !album) throw new AppError("Albüm bu etkinliğe ait değil.");
  // Yalnızca bu etkinliğin üyeleri ve takımları etiketlenebilir (başka etkinlikten kişi/takım sızdırılamaz).
  if (members.length !== tagUserIds.length) throw new AppError("Yalnızca bu etkinliğin üyeleri etiketlenebilir.");
  if (teams.length !== tagTeamIds.length) throw new AppError("Yalnızca bu etkinliğin takımları etiketlenebilir.");

  const saved = kind.kind === "PHOTO" ? await savePhoto(input.bytes, user.id, input.originalName) : { ...(await saveVideo(input.bytes, user.id, input.originalName, kind.video)), width: null, height: null };
  let post;
  try {
    post = await db.$transaction(async (tx) => {
      const created = await tx.mediaPost.create({
        data: {
          eventId, authorId: user.id, kind: kind.kind, fileId: saved.file.id, caption: caption.text, visibility: input.visibility, albumId: album?.id ?? null,
          width: saved.width, height: saved.height,
          tags: { create: [...tagUserIds.map((userId) => ({ userId })), ...tagTeamIds.map((teamId) => ({ teamId }))] },
        },
      });
      await audit({ actorId: user.id, action: "media.post", entity: "MediaPost", entityId: created.id, ip, meta: { kind: kind.kind, visibility: input.visibility } }, tx);
      return created;
    });
  } catch (err) {
    await db.storedFile.delete({ where: { id: saved.file.id } }).catch(() => {});
    await deleteMediaFiles(saved.file.storedName);
    throw err;
  }
  const tagged = [...new Set([...tagUserIds, ...teams.flatMap((t) => t.members.map((m) => m.userId))])].filter((id) => id !== user.id);
  await notify({ userIds: tagged, eventId, kind: "media", title: `${user.firstName} seni bir paylaşımda etiketledi`, body: caption.text ?? event.name, href: `/medya/${post.id}`, dedupeKey: `media-tag:${post.id}` });
  return post;
}

/** Açıklama, görünürlük ve albümü yalnızca paylaşımın sahibi değiştirir. */
export async function updatePost(user: CurrentUser, postId: string, input: { caption?: string; visibility: MediaVisibility; albumId?: string | null }, ip: string) {
  const post = await loadPost(postId);
  if (!post || post.authorId !== user.id) throw new NotFoundError("Paylaşım bulunamadı.");
  const caption = cleanText(input.caption, MEDIA_LIMITS.caption, false, "Açıklama");
  if (!caption.ok) throw new AppError(caption.error);
  if (input.albumId && !(await db.mediaAlbum.findFirst({ where: { id: input.albumId, eventId: post.eventId }, select: { id: true } }))) throw new AppError("Albüm bu etkinliğe ait değil.");
  await db.mediaPost.update({ where: { id: postId }, data: { caption: caption.text, visibility: input.visibility, albumId: input.albumId ?? null } });
  await audit({ actorId: user.id, action: "media.update", entity: "MediaPost", entityId: postId, ip, meta: { visibility: input.visibility } });
}

/** Paylaşımı sahibi ya da organizatör siler; dosyalar da diskten kaldırılır. */
export async function deletePost(user: CurrentUser, postId: string, ip: string) {
  const post = await loadPost(postId);
  if (!post || !canDeletePost(post, viewerFor(user, post.eventId))) throw new NotFoundError("Paylaşım bulunamadı.");
  await db.$transaction([db.mediaPost.delete({ where: { id: postId } }), db.storedFile.delete({ where: { id: post.file.id } })]);
  await deleteMediaFiles(post.file.storedName);
  await audit({ actorId: user.id, action: "media.delete", entity: "MediaPost", entityId: postId, ip, meta: { byOwner: post.authorId === user.id } });
  return post.eventId;
}

// ─────────────────────────── Beğeni, yorum, etiket ───────────────────────────

/** Beğen / beğeniyi geri al. (paylaşım, kullanıcı) tekil olduğundan eş zamanlı çift tıklama iki beğeni üretmez. */
export async function toggleLike(user: CurrentUser, postId: string) {
  await requireViewable(user, postId);
  requireVerified(user);
  const removed = await db.mediaLike.deleteMany({ where: { postId, userId: user.id } });
  if (removed.count === 0) {
    await db.mediaLike.create({ data: { postId, userId: user.id } }).catch((e) => {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    });
  }
  return { liked: removed.count === 0, count: await db.mediaLike.count({ where: { postId } }) };
}

export async function addComment(user: CurrentUser, postId: string, body: string, ip: string) {
  const { post } = await requireViewable(user, postId);
  requireVerified(user);
  if (post.status === "HIDDEN") throw new AppError("Gizlenmiş paylaşıma yorum yapılamaz.");
  const text = cleanText(body, MEDIA_LIMITS.comment, true, "Yorum");
  if (!text.ok) throw new AppError(text.error);
  const recent = await db.mediaComment.count({ where: { authorId: user.id, createdAt: { gte: new Date(Date.now() - 60_000) } } });
  if (recent >= MEDIA_LIMITS.commentsPerMinute) throw new AppError("Çok hızlı yorum yapıyorsunuz. Lütfen biraz bekleyin.", 429);
  const comment = await db.mediaComment.create({ data: { postId, authorId: user.id, body: text.text! } });
  await audit({ actorId: user.id, action: "media.comment", entity: "MediaComment", entityId: comment.id, ip });
  if (post.authorId !== user.id) {
    await notify({ userIds: [post.authorId], eventId: post.eventId, kind: "media", title: `${user.firstName} paylaşımına yorum yaptı`, body: text.text!, href: `/medya/${postId}` });
  }
  return comment.id;
}

/** Yorumu sahibi ya da organizatör siler. Paylaşım sahibi başkasının yorumunu silemez (şikâyet edebilir). */
export async function deleteComment(user: CurrentUser, commentId: string, ip: string) {
  const c = await db.mediaComment.findUnique({ where: { id: commentId }, select: { id: true, authorId: true, postId: true, post: { select: { eventId: true } } } });
  if (!c || !canDeleteComment(c, viewerFor(user, c.post.eventId))) throw new NotFoundError("Yorum bulunamadı.");
  await db.mediaComment.delete({ where: { id: commentId } });
  await audit({ actorId: user.id, action: "media.comment_delete", entity: "MediaComment", entityId: commentId, ip, meta: { byOwner: c.authorId === user.id } });
  return c.postId;
}

/** Etiketlenen kişi kendi etiketini kaldırabilir (görüntüsünün kullanımı üzerinde söz hakkı). */
export async function removeOwnTag(user: CurrentUser, postId: string) {
  return (await db.mediaTag.deleteMany({ where: { postId, userId: user.id } })).count;
}

// ─────────────────────────── Şikâyet ve moderasyon ───────────────────────────

const AUTO_HIDE_REASON = "Birden çok şikâyet aldı; organizatör incelemesi bekleniyor.";

/**
 * Uygunsuz içerik bildirimi. Bir kişi aynı içeriği bir kez bildirebilir (tekil kısıt). Açık şikâyet
 * sayısı eşiğe ulaşırsa içerik inceleme bitene kadar kendiliğinden gizlenir; organizatörlere bildirim gider.
 */
export async function reportContent(user: CurrentUser, target: { postId: string } | { commentId: string }, reason: ReportReason, note: string | undefined, ip: string) {
  requireVerified(user);
  const comment = "commentId" in target ? await db.mediaComment.findUnique({ where: { id: target.commentId }, select: { id: true, authorId: true, postId: true, status: true } }) : null;
  if ("commentId" in target && !comment) throw new NotFoundError("Yorum bulunamadı.");
  const postId = comment ? comment.postId : (target as { postId: string }).postId;
  const { post } = await requireViewable(user, postId);
  if ((comment ? comment.authorId : post.authorId) === user.id) throw new AppError("Kendi içeriğinizi şikâyet edemezsiniz; silebilirsiniz.");
  const text = cleanText(note, 300, false, "Açıklama");
  if (!text.ok) throw new AppError(text.error);
  const where = comment ? { commentId: comment.id } : { postId };
  try {
    await db.mediaReport.create({ data: { ...where, eventId: post.eventId, reporterId: user.id, reason, note: text.text } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AppError("Bu içeriği zaten bildirdiniz; organizatörler inceleyecek.");
    throw e;
  }
  const open = await db.mediaReport.count({ where: { ...where, status: "OPEN" } });
  let autoHidden = false;
  if (shouldAutoHide(open)) {
    autoHidden = comment
      ? (await db.mediaComment.updateMany({ where: { id: comment.id, status: "VISIBLE" }, data: { status: "HIDDEN" } })).count > 0
      : (await db.mediaPost.updateMany({ where: { id: postId, status: "VISIBLE" }, data: { status: "HIDDEN", hiddenReason: AUTO_HIDE_REASON, hiddenAt: new Date() } })).count > 0;
  }
  await audit({ actorId: user.id, action: "media.report", entity: comment ? "MediaComment" : "MediaPost", entityId: comment?.id ?? postId, ip, meta: { reason, autoHidden } });
  const organizers = await db.eventMember.findMany({ where: { eventId: post.eventId, role: "ORGANIZER", user: { isActive: true } }, select: { userId: true } });
  await notify({
    userIds: organizers.map((o) => o.userId), eventId: post.eventId, kind: "media", title: `${post.event.name}: bir ${comment ? "yorum" : "paylaşım"} şikâyet edildi`,
    body: autoHidden ? "Şikâyet eşiği aşıldı; içerik incelemeniz bitene kadar gizlendi." : "İnceleyip karar vermeniz bekleniyor.",
    href: "/panel/medya?sekme=moderasyon", dedupeKey: `media-report:${comment?.id ?? postId}:${open}`,
  });
  return { autoHidden };
}

async function requireModerator(user: CurrentUser, eventId: string) {
  if (!canModerate(viewerFor(user, eventId))) throw new NotFoundError("İçerik bulunamadı.");
}

/**
 * Şikâyet kararı (organizatör): "UPHELD" içeriği gizler; "DISMISSED" şikâyetleri kapatır ve
 * kendiliğinden gizlenmiş içeriği geri açar. Karar denetim kaydına yazılır, içerik sahibine bildirilir.
 */
export async function resolveReports(user: CurrentUser, target: { postId: string } | { commentId: string }, decision: "UPHELD" | "DISMISSED", reason: string | undefined, ip: string) {
  const comment = "commentId" in target ? await db.mediaComment.findUnique({ where: { id: target.commentId }, select: { id: true, authorId: true, postId: true } }) : null;
  const postId = comment ? comment.postId : (target as { postId: string }).postId;
  const post = await loadPost(postId);
  if (!post || ("commentId" in target && !comment)) throw new NotFoundError("İçerik bulunamadı.");
  await requireModerator(user, post.eventId);
  if (decision === "UPHELD" && !reason) throw new AppError("Gizleme gerekçesi yazın.");
  const where = comment ? { commentId: comment.id } : { postId };
  const hide = decision === "UPHELD";
  await db.$transaction(async (tx) => {
    if (comment) await tx.mediaComment.update({ where: { id: comment.id }, data: { status: hide ? "HIDDEN" : "VISIBLE", hiddenById: hide ? user.id : null } });
    else await tx.mediaPost.update({ where: { id: postId }, data: hide ? { status: "HIDDEN", hiddenReason: reason, hiddenById: user.id, hiddenAt: new Date() } : { status: "VISIBLE", hiddenReason: null, hiddenById: null, hiddenAt: null } });
    await tx.mediaReport.updateMany({ where: { ...where, status: "OPEN" }, data: { status: decision, resolvedById: user.id, resolvedAt: new Date() } });
    await audit({ actorId: user.id, action: hide ? "media.hide" : "media.restore", entity: comment ? "MediaComment" : "MediaPost", entityId: comment?.id ?? postId, ip, meta: { reason: reason ?? null } }, tx);
  });
  if (hide) {
    await notify({
      userIds: [comment ? comment.authorId : post.authorId], eventId: post.eventId, kind: "media", href: `/medya/${postId}`,
      title: `${comment ? "Yorumun" : "Paylaşımın"} organizatör tarafından gizlendi`, body: `Gerekçe: ${reason}`,
    });
  }
}

// ─────────────────────────── Albümler ───────────────────────────

export async function saveAlbum(user: CurrentUser, eventId: string, input: { id?: string; title: string; description?: string }, ip: string) {
  await requireModerator(user, eventId).catch(() => { throw new ForbiddenError(); });
  const title = cleanText(input.title, 80, true, "Albüm adı");
  if (!title.ok) throw new AppError(title.error);
  const data = { title: title.text!, description: input.description?.trim().slice(0, 300) || null };
  try {
    if (input.id) {
      const changed = await db.mediaAlbum.updateMany({ where: { id: input.id, eventId }, data });
      if (changed.count === 0) throw new NotFoundError("Albüm bulunamadı.");
    } else await db.mediaAlbum.create({ data: { ...data, eventId, createdById: user.id } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AppError("Bu etkinlikte aynı adlı bir albüm var.");
    throw e;
  }
  await audit({ actorId: user.id, action: "media.album", entity: "Event", entityId: eventId, ip, meta: { title: data.title } });
}

/** Albüm silinince paylaşımlar silinmez, albümsüz kalır. */
export async function deleteAlbum(user: CurrentUser, albumId: string, ip: string) {
  const album = await db.mediaAlbum.findUnique({ where: { id: albumId }, select: { eventId: true, title: true } });
  if (!album || !canModerate(viewerFor(user, album.eventId))) throw new NotFoundError("Albüm bulunamadı.");
  await db.mediaAlbum.delete({ where: { id: albumId } });
  await audit({ actorId: user.id, action: "media.album_delete", entity: "Event", entityId: album.eventId, ip, meta: { title: album.title } });
}

// ─────────────────────────── Okuma ───────────────────────────

const PAGE = 24;
const cardSelect = {
  id: true, kind: true, caption: true, visibility: true, createdAt: true, width: true, height: true, fileId: true,
  author: { select: { firstName: true, lastName: true } },
  event: { select: { name: true, slug: true } },
  album: { select: { id: true, title: true } },
  _count: { select: { likes: true, comments: { where: { status: "VISIBLE" } } } },
} satisfies Prisma.MediaPostSelect;

export type GalleryFilter = { eventId?: string; albumId?: string; year?: number; kind?: MediaKind; page?: number };

/**
 * Galeri (sayfalı; etkinlik, albüm, yıl ve tür süzgeçli). Yalnızca görüntüleyenin görme hakkı olan
 * paylaşımlar döner: herkese açık olanlar ve üyesi olduğu etkinliklerin etkinliğe özel paylaşımları.
 */
export async function listGallery(user: CurrentUser | null, filter: GalleryFilter = {}) {
  const page = Math.max(1, Math.floor(filter.page ?? 1));
  const year = filter.year && Number.isInteger(filter.year) ? { gte: new Date(Date.UTC(filter.year, 0, 1)), lt: new Date(Date.UTC(filter.year + 1, 0, 1)) } : undefined;
  const where: Prisma.MediaPostWhereInput = {
    AND: [visibleWhere(user)],
    ...(filter.eventId ? { eventId: filter.eventId } : {}), ...(filter.albumId ? { albumId: filter.albumId } : {}),
    ...(filter.kind ? { kind: filter.kind } : {}), ...(year ? { createdAt: year } : {}),
  };
  const [items, total] = await Promise.all([
    db.mediaPost.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE, select: cardSelect }),
    db.mediaPost.count({ where }),
  ]);
  return { items, total, page, pages: Math.max(1, Math.ceil(total / PAGE)) };
}

/** Süzgeç seçenekleri: görüntüleyenin görebildiği paylaşımı olan etkinlikler, albümler ve yıllar. */
export async function galleryFacets(user: CurrentUser | null, eventId?: string) {
  const where = visibleWhere(user);
  const [events, albums, range] = await Promise.all([
    db.event.findMany({ where: { mediaPosts: { some: where } }, select: { id: true, name: true, slug: true, year: true }, orderBy: { applicationStart: "desc" } }),
    eventId ? db.mediaAlbum.findMany({ where: { eventId, posts: { some: where } }, select: { id: true, title: true, _count: { select: { posts: { where } } } }, orderBy: { createdAt: "asc" } }) : [],
    db.mediaPost.aggregate({ where, _min: { createdAt: true }, _max: { createdAt: true } }),
  ]);
  const years: number[] = [];
  if (range._min.createdAt && range._max.createdAt) for (let y = range._max.createdAt.getUTCFullYear(); y >= range._min.createdAt.getUTCFullYear(); y--) years.push(y);
  return { events, albums, years };
}

/** Paylaşım ayrıntısı. Görme hakkı yoksa null (varlığı sızdırılmaz). Gizlenmiş yorumları yalnızca organizatör görür. */
export async function getPost(user: CurrentUser | null, postId: string) {
  const post = await db.mediaPost.findUnique({
    where: { id: postId },
    select: {
      ...cardSelect, eventId: true, authorId: true, status: true, hiddenReason: true, albumId: true,
      event: { select: { id: true, name: true, slug: true, status: true, activeTheme: true } },
      tags: { select: { id: true, user: { select: { id: true, firstName: true, lastName: true } }, team: { select: { id: true, name: true } } } },
      comments: { orderBy: { createdAt: "asc" }, select: { id: true, body: true, status: true, createdAt: true, authorId: true, author: { select: { firstName: true, lastName: true } } } },
    },
  });
  const viewer = post ? viewerFor(user, post.eventId) : null;
  if (!post || !canViewPost(post, viewer) || (post.event.status === "DRAFT" && !canModerate(viewer))) return null;
  const moderator = canModerate(viewer);
  const [liked, reported] = user
    ? await Promise.all([
        db.mediaLike.findUnique({ where: { postId_userId: { postId, userId: user.id } }, select: { id: true } }),
        db.mediaReport.findUnique({ where: { postId_reporterId: { postId, reporterId: user.id } }, select: { id: true } }),
      ])
    : [null, null];
  return {
    ...post,
    comments: post.comments.filter((c) => c.status === "VISIBLE" || moderator),
    liked: !!liked, reported: !!reported,
    can: {
      interact: !!user?.emailVerifiedAt && post.status === "VISIBLE", moderate: moderator, edit: user?.id === post.authorId, remove: canDeletePost(post, viewer),
      untag: !!user && post.tags.some((t) => t.user?.id === user.id),
    },
  };
}

/** Dosya sunumu için yetki denetimi: paylaşımı görebilen dosyayı da görebilir, göremeyene dosya da verilmez. */
export async function fileForViewer(user: CurrentUser | null, fileId: string) {
  const file = await db.storedFile.findUnique({
    where: { id: fileId },
    select: { storedName: true, mimeType: true, kind: true, mediaPost: { select: { eventId: true, authorId: true, visibility: true, status: true, event: { select: { status: true } } } } },
  });
  const post = file?.mediaPost;
  if (!file || !post || (file.kind !== "media" && file.kind !== "video")) return null;
  const viewer = viewerFor(user, post.eventId);
  if (!canViewPost(post, viewer) || (post.event.status === "DRAFT" && !canModerate(viewer))) return null;
  return { storedName: file.storedName, mimeType: file.mimeType, kind: file.kind as "media" | "video", isPublic: post.visibility === "PUBLIC" && post.status === "VISIBLE" && post.event.status !== "DRAFT" };
}

/** Kullanıcının kendi paylaşımları (gizlenenler dahil, gerekçesiyle). */
export const listMine = (user: CurrentUser) =>
  db.mediaPost.findMany({
    where: { authorId: user.id }, orderBy: { createdAt: "desc" }, take: 60,
    select: { ...cardSelect, status: true, hiddenReason: true, albumId: true, eventId: true },
  });

/** Paylaşım formu için: kullanıcının paylaşım yapabileceği etkinlikler, albümleri, etiketlenebilir üyeler ve takımlar. */
export async function postingContext(user: CurrentUser) {
  const eventIds = [...new Set(user.memberships.map((m) => m.eventId))];
  const events = await db.event.findMany({
    where: user.isSystemAdmin ? LIVE_EVENT : { id: { in: eventIds }, ...LIVE_EVENT },
    orderBy: { applicationStart: "desc" },
    select: {
      id: true, name: true,
      mediaAlbums: { select: { id: true, title: true }, orderBy: { createdAt: "asc" } },
      teams: { select: { id: true, name: true }, orderBy: { name: "asc" } },
      members: { where: { user: { isActive: true } }, select: { user: { select: { id: true, firstName: true, lastName: true } } }, distinct: ["userId"] },
    },
  });
  return events.map((e) => ({
    id: e.id, name: e.name, albums: e.mediaAlbums, teams: e.teams,
    people: e.members.map((m) => ({ id: m.user.id, name: `${m.user.firstName} ${m.user.lastName}` })).filter((p) => p.id !== user.id).sort((a, b) => a.name.localeCompare(b.name, "tr")),
  }));
}

/** Organizatör moderasyon kuyruğu: açık şikâyetler (içerik başına gruplu) ve gizlenmiş paylaşımlar. */
export async function moderationQueue(user: CurrentUser, eventId: string) {
  if (!canModerate(viewerFor(user, eventId))) throw new ForbiddenError();
  const [reports, hidden, albums] = await Promise.all([
    db.mediaReport.findMany({
      where: { eventId, status: "OPEN" }, orderBy: { createdAt: "asc" },
      select: {
        id: true, reason: true, note: true, createdAt: true, postId: true, commentId: true,
        reporter: { select: { firstName: true, lastName: true } },
        post: { select: { id: true, kind: true, caption: true, fileId: true, status: true, author: { select: { firstName: true, lastName: true } } } },
        comment: { select: { id: true, body: true, status: true, postId: true, author: { select: { firstName: true, lastName: true } } } },
      },
    }),
    db.mediaPost.findMany({ where: { eventId, status: "HIDDEN" }, orderBy: { hiddenAt: "desc" }, select: { id: true, kind: true, caption: true, fileId: true, hiddenReason: true, hiddenAt: true, author: { select: { firstName: true, lastName: true } } } }),
    db.mediaAlbum.findMany({ where: { eventId }, orderBy: { createdAt: "asc" }, select: { id: true, title: true, description: true, _count: { select: { posts: true } } } }),
  ]);
  // Aynı içeriğe gelen şikâyetler tek satırda toplanır
  const groups = new Map<string, { key: string; post: (typeof reports)[number]["post"]; comment: (typeof reports)[number]["comment"]; reports: typeof reports }>();
  for (const r of reports) {
    const key = r.commentId ? `c:${r.commentId}` : `p:${r.postId}`;
    const g = groups.get(key) ?? { key, post: r.post, comment: r.comment, reports: [] };
    g.reports.push(r);
    groups.set(key, g);
  }
  return { groups: [...groups.values()], hidden, albums };
}

/** Canlı duvar: etkinliğin herkese açık, görünür son paylaşımları. Kişisel veri olarak yalnızca ad ve soyadın baş harfi yer alır. */
export async function wallFeed(eventId: string, take = 40) {
  const items = await db.mediaPost.findMany({
    where: { eventId, status: "VISIBLE", visibility: "PUBLIC", event: LIVE_EVENT },
    orderBy: { createdAt: "desc" }, take,
    select: { id: true, kind: true, caption: true, fileId: true, createdAt: true, width: true, height: true, author: { select: { firstName: true, lastName: true } }, _count: { select: { likes: true } } },
  });
  return items.map(({ author, _count, ...p }) => ({ ...p, by: `${author.firstName} ${author.lastName.slice(0, 1)}.`, likes: _count.likes }));
}
