import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Camera, Code2, Crown, Gamepad2, GraduationCap, Medal, Palette, Play, Sparkles, Swords, Trophy, Users } from "lucide-react";
import { connection } from "next/server";
import { cachedAwards, cachedFeaturedEvent, cachedGalleryPreview, cachedGames, cachedHomeShowcase, cachedPlatformStats, cachedPublicEvent, cachedPublicEvents } from "@/server/public-data";
import { GameCard } from "@/components/jam/game-card";
import { MediaCard } from "@/components/media/media-card";
import { currentPhase, fmtDate, nextMilestone, PHASE_META } from "@/lib/event-phase";
import { Countdown } from "@/components/ui/countdown";
import { GameHero, PressStartButton } from "@/components/game/game-hero";
import { ButtonLink, EmptyState, SectionHeading } from "@/components/ui/primitives";
import { EventCard, EventScope, PhaseBadge, QuestTimeline } from "@/components/events/event-ui";

// Sayfa her istekte işlenir (connection); herkese açık sorgular kısa süreli veri önbelleğinden gelir (src/server/public-data.ts).

const STEPS = [
  { icon: Gamepad2, title: "Başvur", text: "Üniversite e-postanla kayıt ol, programcı ya da tasarımcı olarak başvurunu gönder." },
  { icon: Users, title: "Seçil", text: "Organizatörler başvuruları şeffaf kriterlerle puanlar; asil ve yedek listeler açıklanır." },
  { icon: GraduationCap, title: "Eğitim kampı", text: "Unity, Godot, pixel art ve oyun tasarımı eğitimlerine katıl, materyallere eriş." },
  { icon: Swords, title: "Game Jam", text: "Dengeli kurulan takımınla, gizli temaya göre 48 saatte oyununu geliştir." },
  { icon: Trophy, title: "Jüri & ödül", text: "Jüri değerlendirmesi, halkın favorisi oylaması, sertifikalar ve kalıcı oyun sayfası." },
];

export default async function HomePage() {
  await connection();
  const [featured, events, stats, showcase, allGames, gallery] = await Promise.all([
    cachedFeaturedEvent(), cachedPublicEvents(), cachedPlatformStats(), cachedHomeShowcase(), cachedGames(), cachedGalleryPreview(),
  ]);
  const games = allGames.slice(0, 3);
  const [gameAwards, detail] = await Promise.all([cachedAwards(games.map((g) => g.id)), featured ? cachedPublicEvent(featured.slug) : null]);
  const now = new Date();
  const milestone = featured ? nextMilestone(featured, now) : null;
  const phase = featured ? currentPhase(featured, now) : null;
  const active = events.filter((e) => e.status === "PUBLISHED");
  const archived = events.filter((e) => e.status === "ARCHIVED");

  return (
    <>
      {/* ───────── HERO ───────── */}
      <GameHero className="scanlines border-b border-line">
        <div className="bg-grid absolute inset-0 -z-20 [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]" aria-hidden />
        <div className="hero-glow absolute inset-0 -z-20" aria-hidden />
        <div className="mx-auto grid max-w-7xl items-center gap-14 px-4 pb-20 pt-16 sm:px-6 lg:grid-cols-[1.15fr_1fr] lg:pt-24">
          <div>
            <p className="pixel-label inline-flex items-center gap-2 rounded-md border border-line bg-surface/60 px-3 py-2 text-accent backdrop-blur">
              <Sparkles className="size-3" aria-hidden /> Balıkesir Üniversitesi · Oyun Geliştirme Kampı
            </p>
            <h1 className="mt-6 font-display text-4xl font-bold leading-[1.02] tracking-tight min-[400px]:text-5xl sm:text-6xl lg:text-7xl">
              Fikrin hazırsa,{" "}
              <span className="bg-gradient-to-r from-primary via-[color-mix(in_oklab,var(--primary)_50%,var(--accent))] to-accent bg-clip-text text-transparent">
                oyun başlasın.
              </span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">
              Eğitim kampında öğren, takımını kur, 48 saatte oyununu geliştir. Başvurudan ödül törenine kadar her şey tek platformda.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-4">
              {featured && phase === "applications" ? (
                <ButtonLink href={`/etkinlikler/${featured.slug}/basvuru`} size="lg">
                  <Gamepad2 className="size-5" /> Başvurunu yap
                </ButtonLink>
              ) : (
                <ButtonLink href="/etkinlikler" size="lg">
                  <Gamepad2 className="size-5" /> Etkinlikleri keşfet
                </ButtonLink>
              )}
              <ButtonLink href="#nasil-calisir" variant="secondary" size="lg">
                Nasıl çalışır?
              </ButtonLink>
            </div>
            <div className="mt-10">
              <PressStartButton />
            </div>
          </div>

          {/* Öne çıkan etkinlik "HUD" kartı */}
          {featured ? (
            <EventScope theme={featured.activeTheme}>
              <div className="hud-frame dark:drop-shadow-[0_0_40px_color-mix(in_oklab,var(--primary)_35%,transparent)]">
                <div className="hud p-6 sm:p-8">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="pixel-label text-muted">{PHASE_META[phase!].level} · Aktif görev</p>
                      <h2 className="mt-2 font-display text-2xl font-bold">{featured.name}</h2>
                      {featured.tagline && <p className="mt-1 text-sm text-muted">{featured.tagline}</p>}
                    </div>
                    <PhaseBadge phase={phase!} />
                  </div>
                  {milestone && (
                    <div className="mt-7">
                      <p className="mb-3 text-sm font-medium text-muted">{milestone.label}</p>
                      <Countdown target={milestone.at.toISOString()} serverNow={now.getTime()} />
                    </div>
                  )}
                  <div className="mt-7 grid grid-cols-3 gap-3 border-t border-line pt-6 text-center">
                    <Stat icon={Code2} value={featured.quotaProgrammer} label="Programcı" />
                    <Stat icon={Palette} value={featured.quotaDesigner} label="Tasarımcı" />
                    <Stat icon={Swords} value="48s" label="Jam süresi" />
                  </div>
                  <Link href={`/etkinlikler/${featured.slug}`} className="mt-6 flex items-center justify-between rounded-lg bg-surface-2 px-4 py-3 text-sm font-semibold transition-colors hover:bg-primary/10">
                    <span>Başvuru son gün: {fmtDate(featured.applicationEnd)}</span>
                    <ArrowRight className="size-4 text-primary" aria-hidden />
                  </Link>
                </div>
              </div>
            </EventScope>
          ) : (
            <EmptyState icon={<Gamepad2 className="size-7" />} title="Şu an aktif etkinlik yok">
              Yeni etkinlikler duyurulduğunda burada göreceksin.
            </EmptyState>
          )}
        </div>

        {/* Skor tablosu şeridi */}
        <div className="border-t border-line bg-bg-elev/70 backdrop-blur">
          <dl className="mx-auto grid max-w-7xl grid-cols-3 divide-x divide-line px-4 sm:grid-cols-5 sm:px-6">
            {([
              ["Etkinlik", stats.events, ""],
              ["Başvuru", stats.applications, ""],
              ["Oyuncu", showcase.counts.participants, "hidden sm:flex"],
              ["Takım", showcase.counts.teams, "hidden sm:flex"],
              ["Oyun", showcase.counts.games, ""],
            ] as const).map(([label, v, cls]) => (
              <div key={label} className={`flex flex-col items-center gap-1 py-5 lg:flex-row lg:justify-center lg:gap-3 ${cls}`}>
                <dd className="font-pixel text-2xl text-primary sm:text-xl">{String(v).padStart(3, "0")}</dd>
                <dt className="text-xs font-semibold uppercase tracking-widest text-muted">{label}</dt>
              </div>
            ))}
          </dl>
        </div>
      </GameHero>

      {/* ───────── NASIL ÇALIŞIR ───────── */}
      <section id="nasil-calisir" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-24 sm:px-6">
        <SectionHeading kicker="Quest map" title="Beş seviyede Game Jam" align="center">
          Her etkinlik aynı yolculuğu izler. Hangi seviyede olduğunu her zaman panelinden görebilirsin.
        </SectionHeading>
        <ol className="grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
          {STEPS.map((s, i) => (
            <li key={s.title} className="group relative rounded-2xl border border-line bg-surface p-6 transition-all hover:-translate-y-1 hover:border-primary/60 hover:shadow-[var(--glow)]">
              <span className="pixel-label absolute right-5 top-5 text-muted">0{i + 1}</span>
              <div className="grid size-12 place-items-center rounded-xl bg-primary/12 text-primary transition-transform group-hover:scale-110">
                <s.icon className="size-6" aria-hidden />
              </div>
              <h3 className="mt-5 font-display text-lg font-semibold">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{s.text}</p>
            </li>
          ))}
        </ol>
        {featured && (
          <div className="mt-16">
            <EventScope theme={featured.activeTheme}>
              <div className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
                <p className="mb-6 text-sm font-semibold text-muted">
                  <span className="text-fg">{featured.name}</span> şu an hangi seviyede?
                </p>
                <QuestTimeline event={featured} />
              </div>
            </EventScope>
          </div>
        )}
      </section>

      {/* ───────── ETKİNLİKLER ───────── */}
      <section className="border-y border-line bg-bg-elev">
        <div className="mx-auto max-w-7xl px-4 py-24 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <SectionHeading kicker="Select level" title="Etkinlikler">
              Başvurusu açık, devam eden ve geçmiş tüm etkinlikler. Her biri kendi görsel temasıyla.
            </SectionHeading>
            <ButtonLink href="/etkinlikler" variant="secondary" className="mb-10">
              Tümünü gör <ArrowRight className="size-4" />
            </ButtonLink>
          </div>
          {events.length ? (
            <div className={`grid gap-6 sm:grid-cols-2 ${[...active, ...archived].length === 4 ? "xl:grid-cols-4" : "lg:grid-cols-3"}`}>
              {[...active, ...archived].slice(0, 6).map((e) => (
                <EventCard key={e.id} event={e} />
              ))}
            </div>
          ) : (
            <EmptyState icon={<Gamepad2 className="size-7" />} title="Henüz etkinlik yok" />
          )}
        </div>
      </section>

      {/* ───────── ŞEREF KÜRSÜSÜ ───────── */}
      {showcase.podium && showcase.podium.rows.length > 0 && (
        <EventScope theme={showcase.podium.event.activeTheme}>
          <section aria-labelledby="kursu" className="relative overflow-hidden">
            <div className="bg-stars absolute inset-0 -z-10 opacity-70" aria-hidden />
            <div className="mx-auto max-w-7xl px-4 py-24 sm:px-6">
              <SectionHeading kicker="Hall of fame" title={<span id="kursu">Şeref kürsüsü</span>} align="center">
                {showcase.podium.event.name} jüri değerlendirmesinin ilk üçü.
              </SectionHeading>
              {/* Kürsü: masaüstünde 2 – 1 – 3 dizilimi; mobilde sırayla */}
              <ol className="mx-auto grid max-w-4xl items-end gap-5 md:grid-cols-3">
                {showcase.podium.rows.map((r) => {
                  const cover = r.game.images[0]?.fileId;
                  const first = r.rank === 1;
                  return (
                    <li key={r.rank} className={r.rank === 1 ? "md:order-2" : r.rank === 2 ? "md:order-1" : "md:order-3"}>
                      <Link href={`/oyunlar/${r.game.slug}`} className="group block">
                        <div className={`hud-frame transition-transform duration-200 group-hover:-translate-y-1 ${first ? "dark:drop-shadow-[0_0_36px_color-mix(in_oklab,var(--warning)_35%,transparent)]" : ""}`}>
                          <div className="hud p-5 text-center">
                            <div className="relative mx-auto mb-4 aspect-video overflow-hidden rounded-lg bg-surface-2">
                              {cover ? <Image src={`/api/media/${cover}`} alt="" fill sizes="(min-width: 768px) 280px, 100vw" className="object-cover" /> : <Gamepad2 className="absolute inset-0 m-auto size-10 text-primary" aria-hidden />}
                            </div>
                            {first ? <Crown className="mx-auto size-8 text-warning" aria-hidden /> : <Medal className={`mx-auto size-7 ${r.rank === 2 ? "text-muted" : "text-[color-mix(in_oklab,var(--warning)_55%,var(--danger))]"}`} aria-hidden />}
                            <p className="pixel-label mt-2 text-muted">{r.rank}. sıra</p>
                            <h3 className={`mt-1 font-display ${first ? "text-2xl" : "text-xl"}`}>{r.game.title}</h3>
                            <p className="mt-1 text-sm text-muted">{r.game.team.name}</p>
                            <p className="mt-3 font-pixel text-3xl text-primary">{Number(r.finalScore)}<span className="text-base text-muted"> / 100</span></p>
                          </div>
                        </div>
                        {/* Kürsü basamağı */}
                        <div className={`mx-auto hidden rounded-b-lg border-x border-b border-line bg-surface-2 md:block ${first ? "h-16 w-full" : r.rank === 2 ? "h-10 w-11/12" : "h-6 w-10/12"}`} aria-hidden>
                          <p className="pt-1 text-center font-pixel text-2xl text-muted">{r.rank}</p>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ol>
              <div className="mt-10 flex justify-center">
                <ButtonLink href={`/etkinlikler/${showcase.podium.event.slug}/sonuclar`} variant="secondary"><Trophy className="size-4" /> Tüm sonuçlar ve ödüller</ButtonLink>
              </div>
            </div>
          </section>
        </EventScope>
      )}

      {/* ───────── OYUN SALONU ───────── */}
      {games.length > 0 && (
        <section aria-labelledby="salon" className="border-y border-line bg-bg-elev">
          <div className="mx-auto max-w-7xl px-4 py-24 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <SectionHeading kicker="Insert coin" title={<span id="salon">Oyun salonu</span>}>
                Jam&apos;lerde 48 saatte geliştirilen oyunlar. HTML5 olanları tarayıcıdan, güvenli ve yalıtılmış ortamda oynayabilirsin.
              </SectionHeading>
              <ButtonLink href="/oyunlar" variant="secondary" className="mb-10"><Play className="size-4" /> Tüm oyunlar ({allGames.length})</ButtonLink>
            </div>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {games.map((g) => <GameCard key={g.id} game={g} awards={gameAwards.get(g.id)} />)}
            </div>
          </div>
        </section>
      )}

      {/* ───────── KARELER ───────── */}
      {gallery.total > 0 && (
        <section aria-labelledby="kareler" className="mx-auto max-w-7xl px-4 py-24 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <SectionHeading kicker="Photo mode" title={<span id="kareler">Kamptan kareler</span>}>Eğitimlerden, jam gecelerinden ve ödül törenlerinden.</SectionHeading>
            <ButtonLink href="/medya" variant="secondary" className="mb-10"><Camera className="size-4" /> Galeri ({gallery.total})</ButtonLink>
          </div>
          <div className="columns-2 gap-4 md:columns-4">
            {gallery.items.slice(0, 8).map((m) => <MediaCard key={m.id} item={m} />)}
          </div>
        </section>
      )}

      {/* ───────── SPONSORLAR ───────── */}
      {detail && detail.sponsors.length > 0 && (
        <section aria-labelledby="destek" className="border-y border-line bg-bg-elev">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
            <p id="destek" className="pixel-label text-center text-muted">Power-ups · {featured!.name} destekçileri</p>
            <ul className="mt-8 flex flex-wrap items-center justify-center gap-x-10 gap-y-6">
              {detail.sponsors.map((s) => (
                <li key={s.id} className="flex items-center gap-3">
                  {s.logoFileId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/brand/${s.logoFileId}`} alt="" loading="lazy" className="h-10 w-auto rounded bg-white object-contain p-1" />
                  ) : (
                    <span className="grid size-10 place-items-center rounded-lg bg-primary/12 font-pixel text-2xl text-primary" aria-hidden>{s.name[0]}</span>
                  )}
                  <span>
                    <span className="block font-display text-lg leading-tight">{s.name}</span>
                    <span className="block text-xs text-muted">{s.tier}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* ───────── SSS ───────── */}
      {detail && detail.faqs.length > 0 && (
        <section id="sss" className="mx-auto max-w-3xl scroll-mt-20 px-4 py-24 sm:px-6">
          <SectionHeading kicker="Help menu" title="Sık sorulan sorular" align="center" />
          <div className="space-y-3">
            {detail.faqs.map((f) => (
              <details key={f.id} data-faq className="group rounded-xl border border-line bg-surface open:border-primary/50">
                <summary className="flex cursor-pointer items-center justify-between gap-4 p-5 font-semibold">
                  {f.question}
                  <span className="grid size-7 shrink-0 place-items-center rounded-md bg-surface-2 font-pixel text-base text-primary transition-transform group-open:rotate-45" aria-hidden>
                    +
                  </span>
                </summary>
                <p className="px-5 pb-5 leading-relaxed text-muted">{f.answer}</p>
              </details>
            ))}
          </div>
        </section>
      )}

      {/* ───────── CTA ───────── */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="hud-frame">
          <div className="hud relative overflow-hidden px-6 py-14 text-center sm:px-12">
            <div className="bg-grid hero-glow absolute inset-0 -z-0 opacity-80" aria-hidden />
            <div className="relative">
              <p lang="en" className="pixel-label text-accent">Player 2 has entered the game</p>
              <h2 className="mx-auto mt-4 max-w-2xl font-display text-3xl font-bold sm:text-4xl">İlk oyununu yapmak için deneyim şart değil.</h2>
              <p className="mx-auto mt-4 max-w-xl text-muted">Programcı ya da tasarımcı; eğitim kampı seni hazırlar, takımın seni tamamlar.</p>
              <div className="mt-8 flex flex-wrap justify-center gap-4">
                <ButtonLink href="/kayit" size="lg">
                  Hesap oluştur
                </ButtonLink>
                <ButtonLink href="/etkinlikler" variant="secondary" size="lg">
                  Etkinliklere göz at
                </ButtonLink>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function Stat({ icon: Icon, value, label }: { icon: typeof Code2; value: number | string; label: string }) {
  return (
    <div>
      <Icon className="mx-auto size-5 text-accent" aria-hidden />
      <p className="mt-2 font-pixel text-xl">{value}</p>
      <p className="mt-1 text-xs text-muted">{label}</p>
    </div>
  );
}

