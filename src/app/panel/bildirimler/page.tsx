import Link from "next/link";
import { ArrowRight, BellOff, Check } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { fmtDate } from "@/lib/event-phase";
import { markAllReadAction, markReadAction, openNotificationAction } from "@/server/actions/notify";
import { listNotifications } from "@/server/services/notifications";
import { NotificationIcon, timeAgo } from "@/components/notify/meta";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, EmptyState, buttonClass, cn } from "@/components/ui/primitives";

export const metadata = { title: "Bildirimler" };
export const dynamic = "force-dynamic";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ sayfa?: string; filtre?: string }> }) {
  const user = await requireUser("/panel/bildirimler");
  const sp = await searchParams;
  const unreadOnly = sp.filtre === "okunmamis";
  const { items, unread, total, page, pages } = await listNotifications(user, { page: Number(sp.sayfa) || 1, unreadOnly });
  const link = (p: number) => `/panel/bildirimler?${new URLSearchParams({ ...(unreadOnly ? { filtre: "okunmamis" } : {}), ...(p > 1 ? { sayfa: String(p) } : {}) })}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p lang="en" className="pixel-label text-accent">Inbox</p>
          <h1 className="mt-2 font-display text-3xl">Bildirimler</h1>
          <p className="mt-1 text-muted">Duyurular, hatırlatmalar ve seni ilgilendiren gelişmeler. {unread > 0 ? <b className="text-fg">{unread} okunmamış.</b> : "Hepsi okundu."}</p>
        </div>
        {unread > 0 && <ActionForm action={markAllReadAction} submitLabel={<><Check className="size-4" aria-hidden /> Tümünü okundu işaretle</>} variant="secondary" size="sm" inline />}
      </div>

      <nav aria-label="Süzgeç" className="flex gap-2">
        {[["Tümü", false], ["Okunmamış", true]].map(([label, flag]) => (
          <Link key={label as string} href={flag ? "/panel/bildirimler?filtre=okunmamis" : "/panel/bildirimler"} aria-current={unreadOnly === flag ? "page" : undefined}
            className={cn("rounded-lg border px-3 py-2 text-sm font-medium", unreadOnly === flag ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
            {label}{flag && unread > 0 && ` (${unread})`}
          </Link>
        ))}
      </nav>

      {items.length === 0 ? (
        <EmptyState icon={<BellOff className="size-7" />} title={unreadOnly ? "Okunmamış bildirimin yok" : "Henüz bildirimin yok"}>
          Bir duyuru yayınlandığında ya da bir son tarih yaklaştığında burada görürsün.
        </EmptyState>
      ) : (
        <ul className="space-y-2">
          {items.map((n) => (
            <li key={n.id} className={cn("flex gap-4 rounded-2xl border p-4", n.readAt ? "border-line bg-surface" : "border-primary/40 bg-primary/5")}>
              <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", n.readAt ? "bg-surface-2 text-muted" : "bg-primary/15 text-primary")}>
                <NotificationIcon kind={n.kind} className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className={cn("leading-snug", !n.readAt && "font-semibold")}>{n.title}</p>
                  {!n.readAt && <Badge tone="primary">Yeni</Badge>}
                </div>
                {n.body && <p className="mt-1 whitespace-pre-wrap text-sm text-muted">{n.body}</p>}
                <p className="mt-2 text-xs text-muted">
                  <time dateTime={n.createdAt.toISOString()} title={fmtDate(n.createdAt, true)}>{timeAgo(n.createdAt)}</time>
                  {n.event && ` · ${n.event.name}`}
                  {n.readAt && ` · okundu: ${fmtDate(n.readAt, true)}`}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  {n.href && (
                    <form action={openNotificationAction.bind(null, n.id)}>
                      <button className={buttonClass("secondary", "sm")}>Aç <ArrowRight className="size-4" aria-hidden /></button>
                    </form>
                  )}
                  {!n.readAt && <ActionForm action={markReadAction.bind(null, n.id)} submitLabel="Okundu işaretle" variant="ghost" size="sm" inline />}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <nav aria-label="Sayfalar" className="flex items-center justify-between gap-3 text-sm">
          {page > 1 ? <Link href={link(page - 1)} className={buttonClass("secondary", "sm")}>← Önceki</Link> : <span />}
          <span className="text-muted">Sayfa {page} / {pages} · {total} bildirim</span>
          {page < pages ? <Link href={link(page + 1)} className={buttonClass("secondary", "sm")}>Sonraki →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
