"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { initialActionState } from "@/lib/errors";
import { markAllReadAction, openNotificationAction } from "@/server/actions/notify";
import { cn } from "@/components/ui/primitives";
import { NotificationIcon, timeAgo } from "./meta";

type Item = { id: string; kind: string; title: string; body: string | null; href: string | null; readAt: string | Date | null; createdAt: string | Date; event: { name: string } | null };
export type BellData = { unread: number; items: Item[] };

const POLL_MS = 60_000;

/**
 * Başlıktaki bildirim zili. Sunucudan gelen ilk veriyi gösterir, sekme görünürken dakikada bir
 * yeniler. Bir bildirime tıklamak onu okundu işaretler ve hedef sayfaya götürür.
 */
export function NotificationBell({ initial }: { initial: BellData }) {
  const [data, setData] = useState(initial);
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => setData(initial), [initial]); // gezinme sonrası sunucudan gelen taze veri

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (res.ok) setData(await res.json());
    } catch {
      /* ağ hatası: bir sonraki turda yeniden denenir */
    }
  }, []);

  useEffect(() => {
    const tick = () => document.visibilityState === "visible" && void refresh();
    const id = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const markAll = () =>
    startTransition(async () => {
      await markAllReadAction(initialActionState, new FormData());
      await refresh();
    });

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={data.unread ? `Bildirimler: ${data.unread} okunmamış` : "Bildirimler"}
        title="Bildirimler"
        className="press relative grid size-10 place-items-center rounded-lg border border-line text-muted hover:text-fg"
      >
        <Bell className="size-5" aria-hidden />
        {data.unread > 0 && (
          <span className="absolute -right-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-danger px-1 font-mono text-[11px] font-bold leading-5 text-white">
            {data.unread > 99 ? "99+" : data.unread}
          </span>
        )}
      </button>

      {open && (
        <div role="dialog" aria-label="Bildirimler" className="absolute right-0 z-50 mt-2 w-[22rem] overflow-hidden rounded-xl border border-line bg-surface shadow-2xl max-sm:fixed max-sm:inset-x-3 max-sm:top-16 max-sm:mt-0 max-sm:w-auto">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <p className="font-display text-base">Bildirimler</p>
            {data.unread > 0 && (
              <button type="button" onClick={markAll} disabled={pending} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline disabled:opacity-50">
                <CheckCheck className="size-3.5" aria-hidden /> Tümünü okundu işaretle
              </button>
            )}
          </div>
          {data.items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted">Henüz bildirimin yok.</p>
          ) : (
            <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
              {data.items.map((n) => (
                <li key={n.id}>
                  <form action={openNotificationAction.bind(null, n.id)}>
                    <button className={cn("flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2", !n.readAt && "bg-primary/5")}>
                      <span className={cn("mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg", n.readAt ? "bg-surface-2 text-muted" : "bg-primary/15 text-primary")}>
                        <NotificationIcon kind={n.kind} className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("block text-sm leading-snug", !n.readAt && "font-semibold")}>{n.title}</span>
                        {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-muted">{n.body}</span>}
                        <span className="mt-1 block text-[11px] text-muted">{timeAgo(n.createdAt)}{n.event && ` · ${n.event.name}`}</span>
                      </span>
                      {!n.readAt && <span className="mt-2 size-2 shrink-0 rounded-full bg-primary" aria-label="okunmadı" />}
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <Link href="/panel/bildirimler" onClick={() => setOpen(false)} className="block border-t border-line px-4 py-3 text-center text-sm font-semibold text-primary hover:bg-surface-2">
            Tüm bildirimler
          </Link>
        </div>
      )}
    </div>
  );
}
