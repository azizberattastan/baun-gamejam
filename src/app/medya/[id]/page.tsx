import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, EyeOff, Flag, Globe, Lock, MessageCircle, Pencil, Tag, Trash2 } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { REPORT_REASONS, REPORT_REASON_LABELS } from "@/lib/media-rules";
import { addCommentAction, deleteCommentAction, deletePostAction, removeOwnTagAction, reportAction, resolveReportsAction, updatePostAction } from "@/server/actions/media";
import { getPost } from "@/server/services/media";
import { EventScope } from "@/components/events/event-ui";
import { LikeButton } from "@/components/media/like-button";
import { timeAgo } from "@/components/notify/meta";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, ButtonLink } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const post = await getPost(await getCurrentUser(), (await params).id);
  // Etkinliğe özel paylaşımın açıklaması sayfa başlığına sızmasın
  return { title: post ? (post.visibility === "PUBLIC" && post.caption ? post.caption.slice(0, 60) : "Paylaşım") : "Paylaşım bulunamadı", robots: post?.visibility === "PUBLIC" ? undefined : { index: false } };
}

function ReportForm({ target, label }: { target: { postId: string } | { commentId: string }; label: string }) {
  return (
    <details className="text-sm">
      <summary className="inline-flex cursor-pointer items-center gap-1 text-muted hover:text-danger"><Flag className="size-3.5" aria-hidden /> {label}</summary>
      <ActionForm action={reportAction.bind(null, target)} submitLabel="Bildir" variant="danger" size="sm" className="mt-3 space-y-3 rounded-xl border border-line p-3">
        <label className="block text-sm font-medium">Neden
          <select name="reason" required defaultValue="" className={`${inputClass} mt-1`}>
            <option value="" disabled>Seç…</option>
            {REPORT_REASONS.map((r) => <option key={r} value={r}>{REPORT_REASON_LABELS[r]}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">Açıklama <span className="text-xs font-normal text-muted">(isteğe bağlı)</span>
          <input name="note" maxLength={300} className={`${inputClass} mt-1`} />
        </label>
      </ActionForm>
    </details>
  );
}

/** Paylaşım ayrıntısı. Görme hakkı olmayan kişi için sayfa "yok"tur. */
export default async function MediaPostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  const post = await getPost(user, id);
  if (!post) notFound();
  const albums = post.can.edit ? await db.mediaAlbum.findMany({ where: { eventId: post.eventId }, select: { id: true, title: true }, orderBy: { createdAt: "asc" } }) : [];
  const back = `/medya?etkinlik=${post.event.slug}`;
  const src = `/api/media/${post.fileId}`;

  return (
    <EventScope theme={post.event.activeTheme}>
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <Link href={back} className="inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-fg"><ArrowLeft className="size-4" aria-hidden /> {post.event.name} galerisi</Link>

        {post.status === "HIDDEN" && (
          <Alert kind="warning" title="Bu paylaşım gizlendi; yalnızca sahibi ve organizatörler görebilir." className="mt-5">
            {post.hiddenReason ?? "Moderasyon kararıyla gizlendi."}
          </Alert>
        )}

        <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
          <figure className="min-w-0">
            <div className="grid place-items-center overflow-hidden rounded-2xl border border-line bg-black">
              {post.kind === "PHOTO" ? (
                // eslint-disable-next-line @next/next/no-img-element -- yüklemede optimize edilmiş WebP; yetki kontrollü adres
                <img src={src} alt={post.caption ?? "Paylaşılan fotoğraf"} width={post.width ?? undefined} height={post.height ?? undefined} className="max-h-[78vh] w-auto max-w-full object-contain" />
              ) : (
                <video src={src} controls playsInline preload="metadata" className="max-h-[78vh] w-full" aria-label={post.caption ?? "Paylaşılan video"} />
              )}
            </div>
            {post.caption && <figcaption className="mt-4 whitespace-pre-wrap text-lg leading-relaxed">{post.caption}</figcaption>}
          </figure>

          <aside className="space-y-6">
            <section className="rounded-2xl border border-line bg-surface p-5">
              <p className="font-display text-lg">{post.author.firstName} {post.author.lastName}</p>
              <p className="mt-1 text-sm text-muted">
                <Link href={`/etkinlikler/${post.event.slug}`} className="font-medium hover:text-primary">{post.event.name}</Link>
                {post.album && <> · {post.album.title}</>} · <time dateTime={post.createdAt.toISOString()} title={fmtDate(post.createdAt, true)}>{timeAgo(post.createdAt)}</time>
              </p>
              <div className="mt-3">
                {post.visibility === "PUBLIC" ? <Badge tone="success"><Globe className="size-3" aria-hidden /> Herkese açık</Badge> : <Badge tone="accent"><Lock className="size-3" aria-hidden /> Etkinliğe özel</Badge>}
              </div>

              {post.tags.length > 0 && (
                <div className="mt-4">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-muted"><Tag className="size-3.5" aria-hidden /> Etiketlenenler</p>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {post.tags.map((t) => <li key={t.id}><Badge tone={t.team ? "accent" : "neutral"}>{t.team ? `#${t.team.name}` : `${t.user!.firstName} ${t.user!.lastName}`}</Badge></li>)}
                  </ul>
                  {post.can.untag && <div className="mt-2"><ActionForm action={removeOwnTagAction.bind(null, post.id)} submitLabel="Etiketimi kaldır" variant="ghost" size="sm" inline /></div>}
                </div>
              )}

              <div className="mt-5">
                {post.can.interact ? (
                  <LikeButton postId={post.id} liked={post.liked} count={post._count.likes} />
                ) : (
                  <p className="text-sm text-muted">{post._count.likes} beğeni{!user && <> · <Link href={`/giris?next=/medya/${post.id}`} className="font-semibold text-primary hover:underline">Beğenmek ve yorum yapmak için giriş yap</Link></>}</p>
                )}
              </div>
              {post.can.interact && !post.can.edit && (
                <div className="mt-4 border-t border-line pt-4">
                  {post.reported ? <p className="text-sm text-muted">Bu paylaşımı bildirdin; organizatörler inceliyor.</p> : <ReportForm target={{ postId: post.id }} label="Uygunsuz içerik bildir" />}
                </div>
              )}
            </section>

            {(post.can.edit || post.can.remove || post.can.moderate) && (
              <section className="space-y-4 rounded-2xl border border-line bg-surface p-5" aria-label="Paylaşım yönetimi">
                {post.can.edit && (
                  <details>
                    <summary className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-primary"><Pencil className="size-4" aria-hidden /> Düzenle</summary>
                    <ActionForm action={updatePostAction.bind(null, post.id)} submitLabel="Kaydet" size="sm" className="mt-3 space-y-3">
                      <label className="block text-sm font-medium">Açıklama<textarea name="caption" defaultValue={post.caption ?? ""} rows={3} maxLength={500} className={`${inputClass} mt-1`} /></label>
                      <label className="block text-sm font-medium">Görünürlük
                        <select name="visibility" defaultValue={post.visibility} className={`${inputClass} mt-1`}><option value="EVENT">Etkinliğe özel</option><option value="PUBLIC">Herkese açık</option></select>
                      </label>
                      {albums.length > 0 && (
                        <label className="block text-sm font-medium">Albüm
                          <select name="albumId" defaultValue={post.albumId ?? ""} className={`${inputClass} mt-1`}><option value="">Albümsüz</option>{albums.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select>
                        </label>
                      )}
                    </ActionForm>
                  </details>
                )}
                {post.can.moderate && (
                  post.status === "VISIBLE" ? (
                    <details>
                      <summary className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-warning"><EyeOff className="size-4" aria-hidden /> Moderasyon: gizle</summary>
                      <ActionForm action={resolveReportsAction.bind(null, { postId: post.id }, "UPHELD")} submitLabel="Paylaşımı gizle" variant="danger" size="sm" className="mt-3 space-y-3" confirm="Paylaşım gizlenecek ve sahibine gerekçesiyle bildirilecek. Emin misin?">
                        <label className="block text-sm font-medium">Gerekçe<input name="reason" required maxLength={300} className={`${inputClass} mt-1`} /></label>
                      </ActionForm>
                    </details>
                  ) : (
                    <ActionForm action={resolveReportsAction.bind(null, { postId: post.id }, "DISMISSED")} submitLabel="Yeniden görünür yap" variant="secondary" size="sm" inline />
                  )
                )}
                {post.can.remove && (
                  <ActionForm action={deletePostAction.bind(null, post.id, back)} submitLabel={<><Trash2 className="size-4" aria-hidden /> Paylaşımı sil</>} variant="ghost" size="sm" inline confirm="Paylaşım, beğenileri ve yorumlarıyla birlikte kalıcı olarak silinecek. Emin misin?" />
                )}
              </section>
            )}

            <section aria-labelledby="yorumlar" className="rounded-2xl border border-line bg-surface p-5">
              <h2 id="yorumlar" className="flex items-center gap-2 font-display text-lg"><MessageCircle className="size-5 text-primary" aria-hidden /> Yorumlar <span className="font-pixel text-muted">{post.comments.filter((c) => c.status === "VISIBLE").length}</span></h2>
              {post.comments.length === 0 ? (
                <p className="mt-3 text-sm text-muted">Henüz yorum yok.</p>
              ) : (
                <ul className="mt-4 space-y-4">
                  {post.comments.map((c) => (
                    <li key={c.id} className={c.status === "HIDDEN" ? "opacity-60" : undefined}>
                      <p className="text-sm"><b>{c.author.firstName} {c.author.lastName}</b> <span className="text-xs text-muted">· {timeAgo(c.createdAt)}</span>{c.status === "HIDDEN" && <Badge tone="warning" className="ml-2">gizlendi</Badge>}</p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{c.body}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-3">
                        {(user?.id === c.authorId || post.can.moderate) && <ActionForm action={deleteCommentAction.bind(null, c.id)} submitLabel="Sil" variant="ghost" size="sm" inline confirm="Yorum silinecek. Emin misin?" />}
                        {post.can.interact && user?.id !== c.authorId && c.status === "VISIBLE" && <ReportForm target={{ commentId: c.id }} label="Bildir" />}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {post.can.interact ? (
                <ActionForm action={addCommentAction.bind(null, post.id)} submitLabel="Yorum yap" size="sm" resetOnSuccess className="mt-5">
                  <label className="block text-sm font-medium">Yorumun<textarea name="body" required rows={2} maxLength={500} className={`${inputClass} mt-1`} /></label>
                </ActionForm>
              ) : !user ? (
                <div className="mt-4"><ButtonLink href={`/giris?next=/medya/${post.id}`} variant="secondary" size="sm">Yorum yapmak için giriş yap</ButtonLink></div>
              ) : null}
            </section>
          </aside>
        </div>
      </div>
    </EventScope>
  );
}
