import Link from "next/link";
import { Archive, ArrowRight, Camera, Gamepad2, Search, Sparkles, Trophy, Users, UsersRound } from "lucide-react";
import { connection } from "next/server";
import { cachedArchive } from "@/server/public-data";
import { fmtDate } from "@/lib/event-phase";
import { Unlock } from "@/components/arcade/arcade-provider";
import { EventScope } from "@/components/events/event-ui";
import { inputClass } from "@/components/ui/styles";
import { EmptyState, buttonClass, cn } from "@/components/ui/primitives";

export const metadata = { title: "Etkinlik arşivi", description: "Tamamlanan oyun geliştirme kampı ve Game Jam etkinliklerinin kalıcı kayıtları: oyunlar, kazananlar, takımlar ve fotoğraflar." };
// Sayfa her istekte işlenir (connection); herkese açık sorgular kısa süreli veri önbelleğinden gelir (src/server/public-data.ts).

export default async function ArchivePage({ searchParams }: { searchParams: Promise<{ q?: string; yil?: string }> }) {
  const sp = await searchParams;
  const year = /^\d{4}$/.test(sp.yil ?? "") ? Number(sp.yil) : undefined;
  const q = sp.q?.trim().slice(0, 60) || undefined;
  await connection();
  const { events, years } = await cachedArchive(q, year);
  const link = (y?: number) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (y) p.set("yil", String(y));
    const s = p.toString();
    return `/arsiv${s ? `?${s}` : ""}`;
  };

  return (
    <div className="relative">
      <Unlock id="historian" />
      <div className="bg-stars hero-glow absolute inset-x-0 top-0 -z-10 h-80 [mask-image:linear-gradient(black,transparent)]" aria-hidden />
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <p lang="en" className="pixel-label text-accent">Save files</p>
        <h1 className="mt-3 font-display text-4xl font-bold tracking-tight sm:text-5xl">Etkinlik arşivi</h1>
        <p className="mt-3 max-w-2xl text-lg text-muted">Tamamlanan her etkinlik kendi görsel temasıyla burada saklanır. Oyunları oyna, kazananları gör, o günlerin karelerine bak.</p>

        <form method="get" role="search" className="mt-10 flex flex-wrap gap-3">
          {year && <input type="hidden" name="yil" value={year} />}
          <label className="relative min-w-60 flex-1 sm:max-w-md">
            <span className="sr-only">Arşivde ara</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input name="q" defaultValue={q ?? ""} maxLength={60} placeholder="Etkinlik, tema ya da oyun adı ara" className={cn(inputClass, "pl-9")} />
          </label>
          <button className={buttonClass("secondary")}>Ara</button>
          {(q || year) && <Link href="/arsiv" className={buttonClass("ghost")}>Temizle</Link>}
        </form>
        <nav aria-label="Yıl filtresi" className="mt-4 flex flex-wrap gap-2">
          <Link href={link()} aria-current={!year ? "page" : undefined} className={cn("rounded-md border px-3 py-2 text-sm font-medium", !year ? "border-primary text-primary" : "border-line text-muted hover:text-fg")}>Tüm yıllar</Link>
          {years.map((y) => (
            <Link key={y} href={link(y)} aria-current={year === y ? "page" : undefined} className={cn("rounded-md border px-3 py-2 font-pixel text-base", year === y ? "border-primary text-primary" : "border-line text-muted hover:text-fg")}>{y}</Link>
          ))}
        </nav>

        <p className="mt-8 text-sm text-muted" role="status">{events.length ? `${events.length} etkinlik bulundu.` : ""}</p>
        {events.length === 0 ? (
          <div className="mt-4">
            <EmptyState icon={<Archive className="size-7" />} title={q || year ? "Eşleşen arşiv kaydı yok" : "Arşiv henüz boş"}>
              {q || year ? "Farklı bir arama metni ya da yıl dene." : "Etkinlikler tamamlanıp arşivlendiğinde burada görünecek."}
            </EmptyState>
          </div>
        ) : (
          <ul className="mt-4 space-y-6">
            {events.map((e) => {
              const cover = e.activeTheme?.coverFileId ? `/api/brand/${e.activeTheme.coverFileId}` : null;
              const logo = e.activeTheme?.logoFileId ? `/api/brand/${e.activeTheme.logoFileId}` : null;
              return (
                <li key={e.id}>
                  <EventScope theme={e.activeTheme}>
                    <article className="hud-frame">
                      <div className="hud grid overflow-hidden lg:grid-cols-[320px_1fr]">
                        <div className={cn("relative min-h-44 overflow-hidden border-b border-line lg:border-b-0 lg:border-r", e.activeTheme?.backgroundStyle === "stars" ? "bg-stars" : "bg-grid")} style={{ backgroundColor: "color-mix(in oklab, var(--primary) 16%, var(--surface))" }}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {cover && <img src={cover} alt="" loading="lazy" className="absolute inset-0 size-full object-cover opacity-60" />}
                          <div className="absolute inset-0 bg-[radial-gradient(70%_80%_at_80%_10%,color-mix(in_oklab,var(--accent)_35%,transparent),transparent)]" aria-hidden />
                          <span className="absolute -bottom-6 right-3 font-pixel text-8xl text-primary/30" aria-hidden>{e.year}</span>
                          {logo
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={logo} alt="" className="absolute left-5 top-5 size-14 rounded-xl border border-line bg-surface/80 object-contain p-1.5" />
                            : <Gamepad2 className="absolute left-5 top-5 size-9 text-primary" aria-hidden />}
                        </div>
                        <div className="p-6 sm:p-8">
                          <p className="pixel-label text-muted">{e.year} sezonu · {e.jamStart ? fmtDate(e.jamStart) : "tarih yok"} · {e.location}</p>
                          <h2 className="mt-2 font-display text-2xl font-bold">{e.name}</h2>
                          {e.tagline && <p className="mt-1 text-primary">{e.tagline}</p>}
                          <p className="mt-3 line-clamp-2 max-w-3xl text-sm leading-relaxed text-muted">{e.description}</p>
                          <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-3 text-sm">
                            {e.jamTheme && <Fact icon={Sparkles} label="Tema" value={`“${e.jamTheme}”`} />}
                            {e.winner && <Fact icon={Trophy} label="Birinci" value={`${e.winner.title} · ${e.winner.team.name}`} />}
                            <Fact icon={Users} label="Katılımcı" value={e._count.members} />
                            <Fact icon={UsersRound} label="Takım" value={e._count.teams} />
                            <Fact icon={Gamepad2} label="Oyun" value={e._count.games} />
                            <Fact icon={Camera} label="Kare" value={e._count.mediaPosts} />
                          </dl>
                          <div className="mt-6 flex flex-wrap gap-3">
                            <Link href={`/etkinlikler/${e.slug}`} className={buttonClass("primary", "sm")}>Arşiv kaydını aç <ArrowRight className="size-4" aria-hidden /></Link>
                            {e._count.games > 0 && <Link href={`/oyunlar?etkinlik=${e.slug}`} className={buttonClass("secondary", "sm")}>Oyunlar</Link>}
                            {e.winner && <Link href={`/etkinlikler/${e.slug}/sonuclar`} className={buttonClass("secondary", "sm")}>Sonuçlar</Link>}
                            {e._count.mediaPosts > 0 && <Link href={`/medya?etkinlik=${e.slug}`} className={buttonClass("ghost", "sm")}>Galeri</Link>}
                          </div>
                        </div>
                      </div>
                    </article>
                  </EventScope>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-10 flex items-center justify-center gap-2 text-center text-sm text-muted">
          <Archive className="size-4 shrink-0" aria-hidden /> Arşiv kayıtları kalıcıdır; yeni etkinlikler geçmiş kayıtları değiştirmez. Kişisel veriler (öğrenci numarası, iletişim, notlar) yayımlanmaz.
        </p>
      </div>
    </div>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof Trophy; label: string; value: string | number }) {
  return (
    <div className="flex items-center gap-2">
      <Icon className="size-4 shrink-0 text-accent" aria-hidden />
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}
