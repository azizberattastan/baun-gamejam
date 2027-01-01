import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Gamepad2, Heart, Hourglass, Medal, Sparkles, Trophy } from "lucide-react";
import { fmtDate } from "@/lib/event-phase";
import { placeLabel } from "@/lib/jury-rules";
import { connection } from "next/server";
import { cachedPublicEvent, cachedResults } from "@/server/public-data";
import { EventScope } from "@/components/events/event-ui";
import { TeamBadge } from "@/components/teams/team-badge";
import { Countdown } from "@/components/ui/countdown";
import { Badge, cn } from "@/components/ui/primitives";

// Sayfa her istekte işlenir (connection); herkese açık sorgular kısa süreli veri önbelleğinden gelir (src/server/public-data.ts).

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const e = await cachedPublicEvent((await params).slug);
  return e ? { title: `${e.name} sonuçları`, description: `${e.name} Game Jam sonuçları, kazananlar ve ödüller.` } : { title: "Etkinlik bulunamadı" };
}

const ICON = { RANKING: Trophy, CRITERION: Medal, PUBLIC_VOTE: Heart, SPECIAL: Sparkles } as const;
type Breakdown = { criterionId: string; name: string; weight: number; percent: number }[];

/** Herkese açık sonuç sayfası. Sonuçlar kesinleşip planlanan zaman gelmeden hiçbir sonuç verisi sunulmaz. */
export default async function ResultsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await connection();
  const event = await cachedPublicEvent(slug);
  if (!event) notFound();
  const now = new Date();
  const data = await cachedResults(event.id, event.resultsAt, now);
  const podium = data?.results.filter((r) => r.rank <= 3).slice(0, 3) ?? [];
  const gameLink = (g: { slug: string; status: string }) => (g.status === "PUBLISHED" ? `/oyunlar/${g.slug}` : null);

  return (
    <EventScope theme={event.activeTheme}>
      <section className="scanlines relative overflow-hidden border-b border-line">
        <div className="bg-grid absolute inset-0 -z-10" aria-hidden />
        <div className="hero-glow absolute inset-0 -z-10" aria-hidden />
        <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
          <Link href={`/etkinlikler/${event.slug}`} className="inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-fg">
            <ArrowLeft className="size-4" aria-hidden /> {event.name}
          </Link>
          <p lang="en" className="pixel-label mt-6 text-accent">{data ? "Final results" : "Stand by"}</p>
          <h1 className="mt-3 font-display text-4xl leading-tight tracking-tight sm:text-6xl">Sonuçlar</h1>
          <p className="mt-3 max-w-2xl text-lg text-muted">
            {data ? `${event.name} jüri değerlendirmesi tamamlandı. ${data.results.length} oyun sıralandı.` : "Jüri değerlendirmesi tamamlanıp sonuçlar açıklandığında kazananlar burada yer alacak."}
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-5xl space-y-14 px-4 py-14 sm:px-6">
        {!data ? (
          <section className="hud-frame mx-auto max-w-2xl">
            <div className="hud flex flex-col items-center gap-5 p-10 text-center">
              <div className="grid size-16 place-items-center rounded-xl bg-surface-2 text-primary"><Hourglass className="size-8" aria-hidden /></div>
              {event.resultsAt && event.resultsAt > now ? (
                <>
                  <p className="font-display text-2xl">Sonuçlar {fmtDate(event.resultsAt, true)} tarihinde açıklanacak</p>
                  <Countdown target={event.resultsAt.toISOString()} serverNow={now.getTime()} />
                </>
              ) : (
                <p className="font-display text-2xl">Sonuçlar henüz açıklanmadı</p>
              )}
              <p className="max-w-md text-sm text-muted">Açıklanana kadar sıralama ve ödüller kimseyle paylaşılmaz.</p>
              <Link href="/oyunlar" className="text-sm font-semibold text-primary hover:underline">Bu sırada oyunlara göz at</Link>
            </div>
          </section>
        ) : (
          <>
            {/* ───────── Kürsü ───────── */}
            <section aria-labelledby="kursu">
              <h2 id="kursu" className="sr-only">İlk üç</h2>
              <ol className="grid items-end gap-5 md:grid-cols-3">
                {podium.map((r) => {
                  const href = gameLink(r.game);
                  const cover = r.game.status === "PUBLISHED" ? r.game.images[0] : undefined;
                  const first = r.rank === 1;
                  const body = (
                    <div className={cn("hud flex h-full flex-col", first && "ring-2 ring-warning/60")}>
                      <div className={cn("bg-grid relative grid place-items-center overflow-hidden border-b border-line", first ? "h-44" : "h-32")} style={{ backgroundColor: "color-mix(in oklab, var(--primary) 16%, var(--surface))" }}>
                        {cover ? <Image src={`/api/media/${cover.fileId}`} alt="" fill sizes="(min-width: 768px) 320px, 100vw" className="object-cover" /> : <Gamepad2 className="size-12 text-primary" aria-hidden />}
                        <span className={cn("absolute left-3 top-3 grid place-items-center rounded-lg font-pixel shadow-lg", first ? "size-14 bg-warning text-3xl text-white dark:text-black" : "size-11 bg-bg/90 text-2xl text-fg")}>{r.rank}</span>
                      </div>
                      <div className="flex flex-1 flex-col p-5">
                        <p className="pixel-label text-warning">{placeLabel(r.rank)}</p>
                        <h3 className={cn("mt-1 font-display leading-snug", first ? "text-2xl" : "text-xl")}>{r.game.title}</h3>
                        <p className="mt-2 flex items-center gap-2 text-sm text-muted"><TeamBadge name={r.game.team.name} logoUrl={r.game.team.logoUrl} small /> {r.game.team.name}</p>
                        <p className="mt-auto pt-4 font-pixel text-4xl text-primary">{Number(r.finalScore)}<span className="text-lg text-muted"> / 100</span></p>
                      </div>
                    </div>
                  );
                  return (
                    <li key={r.game.id} className={cn(first ? "md:order-2" : r.rank === 2 ? "md:order-1" : "md:order-3")}>
                      {href ? <Link href={href} className="hud-frame block h-full transition-transform duration-200 hover:-translate-y-1 focus-visible:-translate-y-1">{body}</Link> : <div className="hud-frame h-full">{body}</div>}
                    </li>
                  );
                })}
              </ol>
            </section>

            {/* ───────── Ödüller ───────── */}
            {data.categories.some((c) => c.kind !== "RANKING") && (
              <section aria-labelledby="oduller">
                <p lang="en" className="pixel-label text-accent">Achievements unlocked</p>
                <h2 id="oduller" className="mt-2 font-display text-3xl">Ödüller</h2>
                <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {data.categories.filter((c) => c.kind !== "RANKING").map((c) => {
                    const Icon = ICON[c.kind];
                    return (
                      <li key={c.id} className="rounded-2xl border border-line bg-surface p-5">
                        <div className="flex items-center gap-3">
                          <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-warning/15 text-warning"><Icon className="size-5" aria-hidden /></span>
                          <p className="font-display text-lg leading-tight">{c.name}</p>
                        </div>
                        <ul className="mt-4 space-y-3">
                          {c.awards.map((a) => {
                            const href = gameLink(a.game);
                            return (
                              <li key={a.game.id}>
                                {href ? <Link href={href} className="font-semibold text-primary hover:underline">{a.game.title}</Link> : <span className="font-semibold">{a.game.title}</span>}
                                <span className="block text-sm text-muted">
                                  {a.game.team.name}
                                  {a.value !== null && <> · {Number(a.value)}{c.kind === "PUBLIC_VOTE" ? " oy" : " / 100"}</>}
                                </span>
                                {a.note && <span className="mt-1 block text-sm italic text-muted">“{a.note}”</span>}
                              </li>
                            );
                          })}
                        </ul>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {/* ───────── Tam sıralama ───────── */}
            <section aria-labelledby="siralama">
              <p lang="en" className="pixel-label text-accent">Leaderboard</p>
              <h2 id="siralama" className="mt-2 font-display text-3xl">Tam sıralama</h2>
              <ol className="mt-6 space-y-3">
                {data.results.map((r) => {
                  const href = gameLink(r.game);
                  const breakdown = r.breakdown as Breakdown;
                  return (
                    <li key={r.game.id} className="rounded-2xl border border-line bg-surface">
                      <details className="group">
                        <summary className="grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 p-4">
                          <span className={cn("grid size-12 place-items-center rounded-lg font-pixel text-2xl", r.rank <= 3 ? "bg-primary text-primary-ink" : "bg-surface-2 text-muted")}>{r.rank}</span>
                          <span className="min-w-0">
                            <span className="block truncate font-display text-lg">{r.game.title}</span>
                            <span className="block truncate text-sm text-muted">{r.game.team.name}{r.game.genre && ` · ${r.game.genre}`}</span>
                            <span className="mt-2 block h-2 overflow-hidden rounded-sm bg-surface-2"><span className="xp-fill block h-full" style={{ width: `${Number(r.finalScore)}%` }} /></span>
                          </span>
                          <span className="text-right">
                            <span className="block font-pixel text-3xl text-primary">{Number(r.finalScore)}</span>
                            <span className="text-xs text-muted group-open:hidden">ayrıntı</span>
                          </span>
                        </summary>
                        <div className="space-y-4 border-t border-line p-4">
                          <dl className="grid gap-3 sm:grid-cols-2">
                            {breakdown.map((c) => (
                              <div key={c.criterionId}>
                                <dt className="flex justify-between text-sm"><span>{c.name} <span className="text-muted">· ağırlık %{c.weight}</span></span><span className="font-mono text-muted">%{c.percent}</span></dt>
                                <dd className="mt-1 h-2 overflow-hidden rounded-sm bg-surface-2"><div className="h-full bg-accent" style={{ width: `${c.percent}%` }} /></dd>
                              </div>
                            ))}
                          </dl>
                          <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
                            <Badge>{r.jurorCount} jüri üyesi</Badge>
                            {r.voteCount > 0 && <Badge tone="success">{r.voteCount} halk oyu</Badge>}
                            {r.tieBreak && <Badge tone="warning">Eşitlik kuralı: {r.tieBreak}</Badge>}
                            {href && <Link href={href} className="ml-auto font-semibold text-primary hover:underline">Oyun sayfası</Link>}
                          </div>
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ol>
              <p className="mt-4 text-sm text-muted">
                Nihai puan, jüri üyelerinin ağırlıklı kriter puanlarının ortalamasıdır (0–100). Eşitlikte sırasıyla ağırlığı en yüksek kriterden başlayarak kriter ortalamalarına, halk oyu sayısına ve teslim zamanına bakılır.
                Sonuçlar {fmtDate(data.finalizedAt, true)} tarihinde kesinleştirildi.
              </p>
            </section>
          </>
        )}
      </div>
    </EventScope>
  );
}
