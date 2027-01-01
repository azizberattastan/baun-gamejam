import Link from "next/link";
import { Gamepad2, Search } from "lucide-react";
import { connection } from "next/server";
import { cachedAwards, cachedGameSearch } from "@/server/public-data";
import { GameCard } from "@/components/jam/game-card";
import { inputClass } from "@/components/ui/styles";
import { EmptyState, buttonClass, cn } from "@/components/ui/primitives";

export const metadata = { title: "Oyunlar", description: "BAÜN Game Jam etkinliklerinde geliştirilen oyunlar." };
// Sayfa her istekte işlenir (connection); herkese açık sorgular kısa süreli veri önbelleğinden gelir (src/server/public-data.ts).

export default async function GamesPage({ searchParams }: { searchParams: Promise<{ q?: string; etkinlik?: string }> }) {
  const sp = await searchParams;
  const q = sp.q?.trim().slice(0, 60) || undefined;
  const eventSlug = sp.etkinlik && /^[a-z0-9-]{1,80}$/.test(sp.etkinlik) ? sp.etkinlik : undefined;
  await connection();
  const { games, events } = await cachedGameSearch(q, eventSlug);
  const awards = await cachedAwards(games.map((g) => g.id));
  const link = (slug?: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (slug) p.set("etkinlik", slug);
    const s = p.toString();
    return `/oyunlar${s ? `?${s}` : ""}`;
  };
  return (
    <div className="relative">
      <div className="bg-grid hero-glow absolute inset-x-0 top-0 -z-10 h-80 [mask-image:linear-gradient(black,transparent)]" aria-hidden />
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <p lang="en" className="pixel-label text-accent">Game library</p>
        <h1 className="mt-3 font-display text-4xl tracking-tight sm:text-5xl">Oyunlar</h1>
        <p className="mt-3 max-w-2xl text-lg text-muted">Game Jam&apos;lerde takımların 48 saatte geliştirdiği oyunlar. İncele, indir, oyna.</p>

        <form method="get" role="search" className="mt-10 flex flex-wrap gap-3">
          {eventSlug && <input type="hidden" name="etkinlik" value={eventSlug} />}
          <label className="relative min-w-60 flex-1 sm:max-w-md">
            <span className="sr-only">Oyun ara</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input name="q" defaultValue={q ?? ""} maxLength={60} placeholder="Oyun, tür, motor ya da takım ara" className={cn(inputClass, "pl-9")} />
          </label>
          <button className={buttonClass("secondary")}>Ara</button>
          {(q || eventSlug) && <Link href="/oyunlar" className={buttonClass("ghost")}>Temizle</Link>}
        </form>
        {events.length > 1 && (
          <nav aria-label="Etkinlik filtresi" className="mt-4 flex flex-wrap gap-2">
            <Link href={link()} aria-current={!eventSlug ? "page" : undefined} className={cn("rounded-md border px-3 py-2 text-sm font-medium", !eventSlug ? "border-primary text-primary" : "border-line text-muted hover:text-fg")}>Tüm etkinlikler</Link>
            {events.map((e) => (
              <Link key={e.slug} href={link(e.slug)} aria-current={eventSlug === e.slug ? "page" : undefined} className={cn("rounded-md border px-3 py-2 text-sm font-medium", eventSlug === e.slug ? "border-primary text-primary" : "border-line text-muted hover:text-fg")}>{e.name}</Link>
            ))}
          </nav>
        )}

        <div className="mt-8">
          {games.length ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {games.map((g) => <GameCard key={g.id} game={g} awards={awards.get(g.id)} />)}
            </div>
          ) : (
            <EmptyState icon={<Gamepad2 className="size-7" />} title={q || eventSlug ? "Eşleşen oyun bulunamadı" : "Henüz yayınlanmış oyun yok"}>
              {q || eventSlug ? "Farklı bir arama metni ya da etkinlik dene." : "Game Jam tamamlanıp oyunlar yayınlandığında burada listelenecek."}
            </EmptyState>
          )}
        </div>
      </div>
    </div>
  );
}
