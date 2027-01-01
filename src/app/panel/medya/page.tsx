import Link from "next/link";
import { Camera, EyeOff, Flag, FolderPlus, Images, ShieldCheck } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { REPORT_REASON_LABELS } from "@/lib/media-rules";
import { deleteAlbumAction, resolveReportsAction, saveAlbumAction } from "@/server/actions/media";
import { listMine, moderationQueue, postingContext } from "@/server/services/media";
import { MediaThumb } from "@/components/media/media-card";
import { MediaUploader } from "@/components/media/media-uploader";
import { timeAgo } from "@/components/notify/meta";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, EmptyState, cn } from "@/components/ui/primitives";

export const metadata = { title: "Medya" };
export const dynamic = "force-dynamic";

const tabClass = (active: boolean) => cn("rounded-lg border px-3 py-2 text-sm font-medium", active ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg");

export default async function PanelMediaPage({ searchParams }: { searchParams: Promise<{ sekme?: string; etkinlik?: string }> }) {
  const user = await requireActiveUser("/panel/medya");
  const sp = await searchParams;
  const allowed = organizedEventIds(user);
  const organized = allowed === "ALL" || allowed.length
    ? await db.event.findMany({ where: allowed === "ALL" ? {} : { id: { in: allowed } }, select: { id: true, name: true, slug: true }, orderBy: { applicationStart: "desc" } })
    : [];
  const moderating = sp.sekme === "moderasyon" && organized.length > 0;
  const eventId = organized.find((e) => e.id === sp.etkinlik)?.id ?? organized[0]?.id;

  return (
    <div className="space-y-6">
      <div>
        <p lang="en" className="pixel-label text-accent">Photo mode</p>
        <h1 className="mt-2 font-display text-3xl">Medya</h1>
        <p className="mt-1 text-muted">Etkinlikten fotoğraf ve video paylaş. <Link href="/medya" className="font-semibold text-primary hover:underline">Galeriyi aç</Link></p>
      </div>

      {organized.length > 0 && (
        <nav aria-label="Sekmeler" className="flex gap-2">
          <Link href="/panel/medya" className={tabClass(!moderating)} aria-current={!moderating ? "page" : undefined}><Camera className="mr-1.5 inline size-4" aria-hidden />Paylaş</Link>
          <Link href="/panel/medya?sekme=moderasyon" className={tabClass(moderating)} aria-current={moderating ? "page" : undefined}><ShieldCheck className="mr-1.5 inline size-4" aria-hidden />Moderasyon ve albümler</Link>
        </nav>
      )}

      {moderating && eventId ? <Moderation user={user} events={organized} eventId={eventId} /> : <Share user={user} preferred={sp.etkinlik} />}
    </div>
  );
}

type User = Awaited<ReturnType<typeof requireActiveUser>>;

async function Share({ user, preferred }: { user: User; preferred?: string }) {
  const [events, mine] = await Promise.all([postingContext(user), listMine(user)]);
  return (
    <>
      {events.length === 0 ? (
        <EmptyState icon={<Camera className="size-7" />} title="Henüz paylaşım yapamazsın">Paylaşım yapabilmek için bir etkinlikte katılımcı ya da görevli olmalısın.</EmptyState>
      ) : (
        <section className="hud-frame" aria-labelledby="yeni">
          <div className="hud p-6">
            <h2 id="yeni" className="mb-5 font-display text-xl">Yeni paylaşım</h2>
            <MediaUploader events={events} defaultEventId={preferred} />
          </div>
        </section>
      )}

      <section aria-labelledby="benim" className="space-y-4">
        <h2 id="benim" className="flex items-center gap-2 font-display text-xl"><Images className="size-5 text-primary" aria-hidden /> Paylaşımlarım <span className="font-pixel text-muted">{mine.length}</span></h2>
        {mine.length === 0 ? (
          <p className="text-sm text-muted">Henüz bir şey paylaşmadın.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {mine.map((m) => (
              <li key={m.id} className={cn("overflow-hidden rounded-xl border bg-surface", m.status === "HIDDEN" ? "border-warning/50" : "border-line")}>
                <Link href={`/medya/${m.id}`} className="block aspect-video overflow-hidden bg-surface-2"><MediaThumb item={m} /></Link>
                <div className="space-y-2 p-3">
                  <p className="line-clamp-2 text-sm">{m.caption ?? <span className="text-muted">Açıklama yok</span>}</p>
                  <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <Badge tone={m.visibility === "PUBLIC" ? "success" : "accent"}>{m.visibility === "PUBLIC" ? "Herkese açık" : "Etkinliğe özel"}</Badge>
                    {m.status === "HIDDEN" && <Badge tone="warning">Gizlendi</Badge>}
                    <span>{m.event.name} · {timeAgo(m.createdAt)} · {m._count.likes} beğeni · {m._count.comments} yorum</span>
                  </p>
                  {m.status === "HIDDEN" && m.hiddenReason && <p className="text-xs text-warning">Gerekçe: {m.hiddenReason}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

async function Moderation({ user, events, eventId }: { user: User; events: { id: string; name: string; slug: string }[]; eventId: string }) {
  const q = await moderationQueue(user, eventId);
  const name = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;
  return (
    <>
      <nav aria-label="Etkinlik seçimi" className="flex flex-wrap gap-2">
        {events.map((e) => <Link key={e.id} href={`/panel/medya?sekme=moderasyon&etkinlik=${e.id}`} className={tabClass(e.id === eventId)} aria-current={e.id === eventId ? "page" : undefined}>{e.name}</Link>)}
      </nav>

      {/* ───────── Açık şikâyetler ───────── */}
      <section aria-labelledby="sikayetler" className="space-y-4">
        <h2 id="sikayetler" className="flex items-center gap-2 font-display text-xl"><Flag className="size-5 text-danger" aria-hidden /> Açık şikâyetler <span className="font-pixel text-muted">{q.groups.length}</span></h2>
        {q.groups.length === 0 ? (
          <Alert kind="success" title="İncelenmeyi bekleyen şikâyet yok." />
        ) : (
          <ul className="space-y-4">
            {q.groups.map((g) => {
              const target = g.comment ? { commentId: g.comment.id } : { postId: g.post!.id };
              const postId = g.comment ? g.comment.postId : g.post!.id;
              const hidden = (g.comment ?? g.post!).status === "HIDDEN";
              return (
                <li key={g.key} className="grid gap-4 rounded-2xl border border-line bg-surface p-5 md:grid-cols-[160px_minmax(0,1fr)]">
                  {g.post && !g.comment ? (
                    <Link href={`/medya/${postId}`} className="block aspect-video overflow-hidden rounded-lg border border-line bg-surface-2"><MediaThumb item={g.post} /></Link>
                  ) : (
                    <Link href={`/medya/${postId}`} className="grid aspect-video place-items-center rounded-lg border border-line bg-surface-2 text-sm font-semibold text-primary">Yorumu gör</Link>
                  )}
                  <div className="min-w-0 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={g.comment ? "accent" : "primary"}>{g.comment ? "Yorum" : g.post!.kind === "VIDEO" ? "Video" : "Fotoğraf"}</Badge>
                      {hidden && <Badge tone="warning">Şikâyet eşiği aşıldı: gizli</Badge>}
                      <span className="text-sm text-muted">Paylaşan: <b className="text-fg">{name((g.comment ?? g.post!).author)}</b></span>
                    </div>
                    <p className="whitespace-pre-wrap break-words text-sm">{g.comment ? `“${g.comment.body}”` : g.post!.caption ?? <span className="text-muted">Açıklama yok</span>}</p>
                    <ul className="space-y-1 rounded-xl bg-surface-2 p-3 text-sm">
                      {g.reports.map((r) => (
                        <li key={r.id}><b>{REPORT_REASON_LABELS[r.reason]}</b> <span className="text-muted">· {name(r.reporter)} · {timeAgo(r.createdAt)}</span>{r.note && <span className="block text-muted">“{r.note}”</span>}</li>
                      ))}
                    </ul>
                    <div className="flex flex-wrap items-end gap-3">
                      <ActionForm action={resolveReportsAction.bind(null, target, "UPHELD")} submitLabel="Gizle" variant="danger" size="sm" className="flex min-w-0 flex-1 flex-wrap items-end gap-2" confirm="İçerik gizlenecek ve sahibine gerekçesiyle bildirilecek. Emin misin?">
                        <label className="block min-w-48 flex-1 text-xs font-medium">Gizleme gerekçesi<input name="reason" required maxLength={300} className={`${inputClass} mt-1`} /></label>
                      </ActionForm>
                      <ActionForm action={resolveReportsAction.bind(null, target, "DISMISSED")} submitLabel="Şikâyeti reddet" variant="secondary" size="sm" inline confirm="Şikâyetler kapatılacak ve içerik görünür kalacak. Emin misin?" />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ───────── Gizlenen paylaşımlar ───────── */}
      <section aria-labelledby="gizlenenler" className="space-y-4">
        <h2 id="gizlenenler" className="flex items-center gap-2 font-display text-xl"><EyeOff className="size-5 text-warning" aria-hidden /> Gizlenen paylaşımlar <span className="font-pixel text-muted">{q.hidden.length}</span></h2>
        {q.hidden.length === 0 ? (
          <p className="text-sm text-muted">Gizlenmiş paylaşım yok.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {q.hidden.map((h) => (
              <li key={h.id} className="flex gap-4 rounded-2xl border border-line bg-surface p-4">
                <Link href={`/medya/${h.id}`} className="block aspect-video w-32 shrink-0 overflow-hidden rounded-lg border border-line bg-surface-2"><MediaThumb item={h} /></Link>
                <div className="min-w-0 space-y-2 text-sm">
                  <p><b>{name(h.author)}</b> <span className="text-muted">· {fmtDate(h.hiddenAt, true)}</span></p>
                  <p className="text-muted">Gerekçe: {h.hiddenReason ?? "—"}</p>
                  <ActionForm action={resolveReportsAction.bind(null, { postId: h.id }, "DISMISSED")} submitLabel="Yeniden görünür yap" variant="secondary" size="sm" inline />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ───────── Albümler ───────── */}
      <section aria-labelledby="albumler" className="space-y-4 rounded-2xl border border-line bg-surface p-5">
        <h2 id="albumler" className="flex items-center gap-2 font-display text-xl"><FolderPlus className="size-5 text-primary" aria-hidden /> Albümler</h2>
        <ActionForm action={saveAlbumAction.bind(null, eventId)} submitLabel="Albüm ekle" size="sm" resetOnSuccess className="grid items-end gap-3 sm:grid-cols-[1fr_1.5fr_auto]">
          <label className="block text-sm font-medium">Albüm adı<input name="title" required maxLength={80} placeholder="ör. Açılış töreni" className={`${inputClass} mt-1.5`} /></label>
          <label className="block text-sm font-medium">Açıklama <span className="text-xs font-normal text-muted">(isteğe bağlı)</span><input name="description" maxLength={300} className={`${inputClass} mt-1.5`} /></label>
        </ActionForm>
        {q.albums.length > 0 && (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {q.albums.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <details className="min-w-0 flex-1">
                  <summary className="cursor-pointer"><b>{a.title}</b> <span className="text-sm text-muted">· {a._count.posts} paylaşım{a.description && ` · ${a.description}`}</span></summary>
                  <ActionForm action={saveAlbumAction.bind(null, eventId)} submitLabel="Kaydet" size="sm" variant="secondary" className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_1.5fr_auto]">
                    <input type="hidden" name="id" value={a.id} />
                    <label className="block text-xs font-medium">Ad<input name="title" defaultValue={a.title} required maxLength={80} className={`${inputClass} mt-1`} /></label>
                    <label className="block text-xs font-medium">Açıklama<input name="description" defaultValue={a.description ?? ""} maxLength={300} className={`${inputClass} mt-1`} /></label>
                  </ActionForm>
                </details>
                <ActionForm action={deleteAlbumAction.bind(null, a.id)} submitLabel="Sil" variant="ghost" size="sm" inline confirm="Albüm silinecek; içindeki paylaşımlar silinmez, albümsüz kalır. Emin misin?" />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
