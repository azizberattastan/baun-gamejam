import Link from "next/link";
import { Heart, Lock, MessageCircle, Play } from "lucide-react";
import { cn } from "@/components/ui/primitives";

export type MediaCardItem = {
  id: string; kind: "PHOTO" | "VIDEO"; caption: string | null; visibility: "PUBLIC" | "EVENT"; fileId: string; width: number | null; height: number | null;
  author: { firstName: string; lastName: string };
  _count: { likes: number; comments: number };
};

/** Küçük görsel / video karesi. Dosya, her istekte yetkisi denetlenen adresten gelir. */
export function MediaThumb({ item, className }: { item: Pick<MediaCardItem, "kind" | "fileId" | "caption">; className?: string }) {
  return item.kind === "PHOTO" ? (
    // eslint-disable-next-line @next/next/no-img-element -- kendi ürettiğimiz küçük WebP; etkinliğe özel içerik genel görsel önbelleğine girmemeli
    <img src={`/api/media/${item.fileId}?k=1`} alt={item.caption ?? "Paylaşılan fotoğraf"} loading="lazy" decoding="async" className={cn("size-full object-cover", className)} />
  ) : (
    <video src={`/api/media/${item.fileId}#t=0.1`} preload="metadata" muted playsInline aria-label={item.caption ?? "Paylaşılan video"} className={cn("size-full bg-black object-cover", className)} />
  );
}

/** Galeri kartı: en-boy oranı korunur (yükleme sırasında sayfa zıplamaz). */
export function MediaCard({ item }: { item: MediaCardItem }) {
  const ratio = item.width && item.height ? `${item.width} / ${item.height}` : "16 / 9";
  return (
    <Link href={`/medya/${item.id}`} className="group relative mb-4 block break-inside-avoid overflow-hidden rounded-xl border border-line bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent">
      <div style={{ aspectRatio: ratio }}>
        <MediaThumb item={item} className="transition-transform duration-300 group-hover:scale-105" />
      </div>
      {item.kind === "VIDEO" && (
        <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-xs font-semibold text-white"><Play className="size-3 fill-current" aria-hidden /> Video</span>
      )}
      {item.visibility === "EVENT" && (
        <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-xs font-semibold text-white" title="Yalnızca etkinlik üyeleri görür"><Lock className="size-3" aria-hidden /> Etkinliğe özel</span>
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-3 pt-8 text-white">
        {item.caption && <p className="line-clamp-2 text-sm font-medium">{item.caption}</p>}
        <p className="mt-1 flex items-center justify-between gap-2 text-xs text-white/80">
          <span className="truncate">{item.author.firstName} {item.author.lastName}</span>
          <span className="flex shrink-0 items-center gap-3">
            <span className="inline-flex items-center gap-1"><Heart className="size-3.5" aria-hidden /> {item._count.likes}<span className="sr-only"> beğeni</span></span>
            <span className="inline-flex items-center gap-1"><MessageCircle className="size-3.5" aria-hidden /> {item._count.comments}<span className="sr-only"> yorum</span></span>
          </span>
        </p>
      </div>
    </Link>
  );
}
