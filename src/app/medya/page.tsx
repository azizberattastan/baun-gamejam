import Link from "next/link";
import { Camera, ImageOff, MonitorPlay, Plus } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/session";
import { galleryFacets, listGallery } from "@/server/services/media";
import { cachedGalleryFacets, cachedGalleryPage } from "@/server/public-data";
import { MediaCard } from "@/components/media/media-card";
import { ButtonLink, EmptyState, buttonClass, cn } from "@/components/ui/primitives";

export const metadata = { title: "Galeri", description: "BAÜN Game Jam etkinliklerinden fotoğraf ve videolar." };
// Sayfa her istekte işlenir (oturum okunur); ziyaretçi görünümünün sorguları kısa süreli veri önbelleğinden gelir.

type Params = { etkinlik?: string; album?: string; yil?: string; tur?: string; sayfa?: string };
const chip = (active: boolean) => cn("rounded-lg border px-3 py-1.5 text-sm font-medium whitespace-nowrap", active ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg");

/** Galeri: herkese açık paylaşımlar; giriş yapan üye, üyesi olduğu etkinliklerin özel paylaşımlarını da görür. */
export default async function GalleryPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  // Giriş yapan üye, üyesi olduğu etkinliklerin özel paylaşımlarını da görür: o görünüm kişiye özeldir ve önbelleklenmez.
  const facetsOf = (eventId?: string) => (user ? galleryFacets(user, eventId) : cachedGalleryFacets(eventId));
  const facets0 = await facetsOf();
  const event = facets0.events.find((e) => e.slug === sp.etkinlik);
  const facets = event ? await facetsOf(event.id) : facets0;
  const album = facets.albums.find((a) => a.id === sp.album);
  const year = facets.years.includes(Number(sp.yil)) ? Number(sp.yil) : undefined;
  const kind = sp.tur === "foto" ? "PHOTO" : sp.tur === "video" ? "VIDEO" : undefined;
  const pageNo = Math.min(500, Math.max(1, Math.floor(Number(sp.sayfa)) || 1));
  const { items, total, page, pages } = user
    ? await listGallery(user, { eventId: event?.id, albumId: album?.id, year, kind, page: pageNo })
    : await cachedGalleryPage(event?.id, album?.id, year, kind, pageNo);

  // Süzgeç bağlantısı: verilen alanları değiştirir, sayfayı başa alır
  const link = (change: Params) => {
    const next: Params = { etkinlik: event?.slug, album: album?.id, yil: year ? String(year) : undefined, tur: sp.tur === "foto" || sp.tur === "video" ? sp.tur : undefined, ...change };
    if ("etkinlik" in change) next.album = undefined;
    const q = new URLSearchParams(Object.entries(next).filter((e): e is [string, string] => !!e[1]));
    return `/medya${q.size ? `?${q}` : ""}`;
  };
  const canShare = !!user && (user.isSystemAdmin || user.memberships.length > 0);

  return (
    <div className="relative">
      <div className="bg-grid hero-glow absolute inset-x-0 top-0 -z-10 h-80 [mask-image:linear-gradient(black,transparent)]" aria-hidden />
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p lang="en" className="pixel-label text-accent">Photo mode</p>
            <h1 className="mt-3 font-display text-4xl tracking-tight sm:text-5xl">Galeri</h1>
            <p className="mt-3 max-w-2xl text-lg text-muted">Kamptan ve Game Jam&apos;den kareler: {total} paylaşım.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            {event && <Link href={`/etkinlikler/${event.slug}/duvar`} className={buttonClass("secondary", "md")}><MonitorPlay className="size-4" aria-hidden /> Canlı duvar</Link>}
            {canShare && <ButtonLink href="/panel/medya"><Plus className="size-4" aria-hidden /> Paylaş</ButtonLink>}
          </div>
        </div>

        <div className="mt-8 space-y-3" role="group" aria-label="Süzgeçler">
          <nav aria-label="Etkinlik" className="flex gap-2 overflow-x-auto pb-1">
            <Link href={link({ etkinlik: undefined })} className={chip(!event)} aria-current={!event ? "page" : undefined}>Tüm etkinlikler</Link>
            {facets.events.map((e) => <Link key={e.id} href={link({ etkinlik: e.slug })} className={chip(event?.id === e.id)} aria-current={event?.id === e.id ? "page" : undefined}>{e.name}</Link>)}
          </nav>
          {facets.albums.length > 0 && (
            <nav aria-label="Albüm" className="flex gap-2 overflow-x-auto pb-1">
              <Link href={link({ album: undefined })} className={chip(!album)}>Tüm albümler</Link>
              {facets.albums.map((a) => <Link key={a.id} href={link({ album: a.id })} className={chip(album?.id === a.id)}>{a.title} <span className="text-muted">· {a._count.posts}</span></Link>)}
            </nav>
          )}
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <nav aria-label="Tür" className="flex gap-2">
              {([["Hepsi", undefined], ["Fotoğraf", "foto"], ["Video", "video"]] as const).map(([label, v]) => <Link key={label} href={link({ tur: v })} className={chip((sp.tur === "foto" || sp.tur === "video" ? sp.tur : undefined) === v)}>{label}</Link>)}
            </nav>
            {facets.years.length > 1 && (
              <nav aria-label="Yıl" className="flex gap-2">
                <Link href={link({ yil: undefined })} className={chip(!year)}>Tüm yıllar</Link>
                {facets.years.map((y) => <Link key={y} href={link({ yil: String(y) })} className={chip(year === y)}>{y}</Link>)}
              </nav>
            )}
          </div>
        </div>

        <div className="mt-8">
          {items.length === 0 ? (
            <EmptyState icon={total === 0 && !event && !kind && !year ? <Camera className="size-7" /> : <ImageOff className="size-7" />} title="Burada henüz paylaşım yok">
              {canShare ? "İlk kareyi sen paylaşabilirsin." : "Etkinlikler başladığında fotoğraf ve videolar burada yer alacak."}
            </EmptyState>
          ) : (
            <div className="columns-2 gap-4 md:columns-3 xl:columns-4">
              {items.map((m) => <MediaCard key={m.id} item={m} />)}
            </div>
          )}
        </div>

        {pages > 1 && (
          <nav aria-label="Sayfalar" className="mt-8 flex items-center justify-between gap-3 text-sm">
            {page > 1 ? <Link href={link({ sayfa: String(page - 1) })} className={buttonClass("secondary", "sm")}>← Önceki</Link> : <span />}
            <span className="text-muted">Sayfa {page} / {pages}</span>
            {page < pages ? <Link href={link({ sayfa: String(page + 1) })} className={buttonClass("secondary", "sm")}>Sonraki →</Link> : <span />}
          </nav>
        )}
      </div>
    </div>
  );
}
