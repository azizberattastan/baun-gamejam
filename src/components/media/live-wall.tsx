"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Heart, Maximize2, X } from "lucide-react";
import { cn } from "@/components/ui/primitives";

export type WallItem = { id: string; kind: "PHOTO" | "VIDEO"; caption: string | null; fileId: string; createdAt: string | Date; by: string; likes: number };

const POLL_MS = 10_000;
const SLIDE_MS = 7_000;

/**
 * Büyük ekran için canlı paylaşım duvarı. Herkese açık paylaşımları sırayla büyük gösterir, yeni
 * gelenleri 10 saniyede bir çeker ve öne alır. Başlık ve alt bilgiyi örten tam ekran katmandır.
 */
export function LiveWall({ slug, eventName, initial, qrSvg, shareUrl }: { slug: string; eventName: string; initial: WallItem[]; qrSvg: string; shareUrl: string }) {
  const [items, setItems] = useState(initial);
  const [index, setIndex] = useState(0);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [clock, setClock] = useState("");
  const known = useRef(new Set(initial.map((i) => i.id)));
  const root = useRef<HTMLDivElement>(null);

  const poll = useCallback(async () => {
    try {
      const res = await fetch(`/api/events/${slug}/wall`, { cache: "no-store" });
      if (!res.ok) return;
      const next: WallItem[] = (await res.json()).items;
      const added = next.filter((i) => !known.current.has(i.id)).map((i) => i.id);
      known.current = new Set(next.map((i) => i.id));
      setItems(next);
      if (added.length) {
        setFresh(new Set(added));
        setIndex(0); // yeni paylaşım hemen öne gelir
      }
    } catch {
      /* ağ hatası: sonraki turda yeniden denenir */
    }
  }, [slug]);

  useEffect(() => {
    const p = setInterval(poll, POLL_MS);
    const s = setInterval(() => setIndex((i) => i + 1), SLIDE_MS);
    const tick = () => setClock(new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" }).format(new Date()));
    tick();
    const c = setInterval(tick, 15_000);
    return () => { clearInterval(p); clearInterval(s); clearInterval(c); };
  }, [poll]);

  const current = items.length ? items[index % items.length] : null;
  const src = (i: WallItem, thumb = false) => `/api/media/${i.fileId}${thumb && i.kind === "PHOTO" ? "?k=1" : ""}`;

  return (
    <div ref={root} className="fixed inset-0 z-[70] flex flex-col bg-[#07060f] text-white">
      <header className="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-3">
        <div className="min-w-0">
          <p lang="en" className="pixel-label text-[color:var(--ev-accent,#22d3ee)]">Live wall</p>
          <h1 className="truncate font-display text-2xl">{eventName}</h1>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-pixel text-3xl tabular-nums" aria-label="Saat">{clock}</span>
          <button type="button" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : root.current?.requestFullscreen?.())} className="grid size-10 place-items-center rounded-lg border border-white/20 hover:bg-white/10" aria-label="Tam ekran" title="Tam ekran">
            <Maximize2 className="size-5" aria-hidden />
          </button>
          <Link href={`/etkinlikler/${slug}`} className="grid size-10 place-items-center rounded-lg border border-white/20 hover:bg-white/10" aria-label="Duvarı kapat" title="Kapat">
            <X className="size-5" aria-hidden />
          </Link>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="relative min-h-0 overflow-hidden rounded-2xl border border-white/10 bg-black">
          {current ? (
            <div key={current.id} className="absolute inset-0 animate-[wall-in_.6s_ease-out]">
              {current.kind === "PHOTO"
                // eslint-disable-next-line @next/next/no-img-element -- kendi optimize ettiğimiz WebP
                ? <img src={src(current)} alt={current.caption ?? "Paylaşılan fotoğraf"} className="size-full object-contain" />
                : <video src={src(current)} autoPlay muted loop playsInline className="size-full object-contain" />}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-6 pt-16">
                {fresh.has(current.id) && <span className="mb-2 inline-block rounded-md bg-[color:var(--ev-primary,#8b5cf6)] px-2 py-1 font-pixel text-lg">YENİ</span>}
                {current.caption && <p className="max-w-4xl text-2xl font-medium leading-snug lg:text-3xl">{current.caption}</p>}
                <p className="mt-2 flex items-center gap-4 text-lg text-white/80">
                  <span>{current.by}</span>
                  <span className="inline-flex items-center gap-1.5"><Heart className="size-5 fill-current text-rose-400" aria-hidden /> {current.likes}</span>
                </p>
              </div>
            </div>
          ) : (
            <div className="grid size-full place-items-center p-8 text-center">
              <div>
                <p className="font-display text-3xl">Henüz herkese açık paylaşım yok</p>
                <p className="mt-2 text-lg text-white/70">İlk kareyi sen paylaş: QR kodu okut.</p>
              </div>
            </div>
          )}
        </div>

        <aside className="flex min-h-0 flex-col gap-4 max-lg:hidden">
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-center">
            <p className="font-display text-lg">Sen de paylaş</p>
            {/* SVG sunucuda üretilir (qrcode kütüphanesi); kullanıcı girdisi içermez */}
            <div className="mx-auto mt-3 w-40 overflow-hidden rounded-lg bg-white p-2 [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: qrSvg }} />
            <p className="mt-2 break-all text-xs text-white/60">{shareUrl}</p>
          </div>
          <ul className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-2 overflow-hidden">
            {items.slice(0, 12).map((i) => (
              <li key={i.id} className={cn("relative aspect-square overflow-hidden rounded-lg border", current?.id === i.id ? "border-[color:var(--ev-primary,#8b5cf6)] ring-2 ring-[color:var(--ev-primary,#8b5cf6)]" : "border-white/10")}>
                {i.kind === "PHOTO"
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={src(i, true)} alt="" className="size-full object-cover" />
                  : <video src={`${src(i)}#t=0.1`} preload="metadata" muted playsInline className="size-full object-cover" />}
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
