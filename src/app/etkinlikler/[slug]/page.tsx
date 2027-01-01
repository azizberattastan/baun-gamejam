import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { Archive, CalendarClock, Clock, Code2, Gamepad2, Lock, Mail, MapPin, Palette, ScrollText, Sparkles, Phone } from "lucide-react";
import { connection } from "next/server";
import { getPublicEventBySlug } from "@/server/services/events";
import { cachedAnnouncements, cachedAwards, cachedEventRecord, cachedGalleryPreview, cachedGames, cachedJamTheme, cachedPublicEvent, cachedResults } from "@/server/public-data";
import { readLayout, visibleSections, type SectionKey } from "@/lib/event-layout";
import { MediaCard } from "@/components/media/media-card";
import { GameCard } from "@/components/jam/game-card";
import { currentPhase, fmtDate, nextMilestone, PHASE_META } from "@/lib/event-phase";
import { ROLE_LABELS, organizedEventIds } from "@/lib/auth/authz";
import { getCurrentUser } from "@/lib/auth/session";
import { Countdown } from "@/components/ui/countdown";
import { Unlock } from "@/components/arcade/arcade-provider";
import { Alert, ButtonLink, SectionHeading, cn } from "@/components/ui/primitives";
import { EventScope, PartySlots, PhaseBadge, QuestTimeline } from "@/components/events/event-ui";

// Sayfa her istekte işlenir (connection); herkese açık sorgular kısa süreli veri önbelleğinden gelir (src/server/public-data.ts).

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const e = await cachedPublicEvent((await params).slug);
  return e ? { title: e.name, description: e.tagline ?? e.description.slice(0, 150) } : { title: "Etkinlik bulunamadı" };
}

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await connection();
  let event = await cachedPublicEvent(slug);
  if (!event) {
    // Yayında değilse: yalnızca organizatörü ön izleme olarak görebilir.
    const viewer = await getCurrentUser();
    if (viewer) event = await getPublicEventBySlug(slug, organizedEventIds(viewer));
  }
  if (!event) notFound();

  const now = new Date();
  const phase = currentPhase(event, now);
  const archived = event.status === "ARCHIVED";
  const milestone = archived ? null : nextMilestone(event, now);
  const [jamTheme, games, results, news, gallery, record] = await Promise.all([
    cachedJamTheme(event.id, event.themeRevealAt, now), cachedGames(event.id), cachedResults(event.id, event.resultsAt, now),
    cachedAnnouncements(event.id),
    cachedGalleryPreview(event.id), // etkinlik sayfasında yalnızca herkese açık kareler
    cachedEventRecord(event.id).then((r) => r!),
  ]);
  const gameAwards = await cachedAwards(games.map((g) => g.id));
  const winner = results?.results.find((r) => r.rank === 1);
  const staff = event.members.reduce<Record<string, typeof event.members>>((acc, m) => {
    (acc[m.role] ??= []).push(m);
    return acc;
  }, {});
  const bg = event.activeTheme?.backgroundStyle === "stars" ? "bg-stars" : event.activeTheme?.backgroundStyle === "plain" ? "" : "bg-grid";
  const order = visibleSections(readLayout(event.activeTheme?.layout));
  const logo = event.activeTheme?.logoFileId ? `/api/brand/${event.activeTheme.logoFileId}` : null;
  const cover = event.activeTheme?.coverFileId ? `/api/brand/${event.activeTheme.coverFileId}` : null;
  const TRAINER = { INSTRUCTOR: "Eğitmen", ASSISTANT_INSTRUCTOR: "Yardımcı eğitmen" } as const;

  // Bölümler: sırası ve görünürlüğü etkinlik temasındaki sayfa düzeninden gelir (yönetim panelinden ayarlanır).
  const sections: Record<SectionKey, ReactNode> = {
    news: (
        news.length > 0 && (
          <section aria-labelledby="duyurular">
            <SectionHeading kicker="News feed" title={<span id="duyurular">Duyurular</span>} />
            <ul className="grid gap-4 md:grid-cols-2">
              {news.map((n) => (
                <li key={n.id} className={cn("rounded-2xl border bg-surface p-5", n.pinned ? "border-primary/50" : "border-line")}>
                  <p className="pixel-label text-muted">{fmtDate(n.publishAt, true)}{n.pinned && " · sabit"}</p>
                  <h3 className="mt-2 font-display text-lg">{n.title}</h3>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-muted">{n.body}</p>
                </li>
              ))}
            </ul>
          </section>
        )
    ),
    timeline: (
        <section aria-labelledby="asamalar">
          <SectionHeading kicker="Quest map" title={<span id="asamalar">Etkinlik takvimi</span>} />
          <QuestTimeline event={event} />
        </section>
    ),
    theme: (
        <section className="grid gap-6 lg:grid-cols-2">
          <div className="hud-frame">
            <div className="hud h-full p-6 sm:p-8">
              <p className="pixel-label text-accent">Jam teması</p>
              {jamTheme ? (
                <>
                  <p className="mt-4 flex items-center gap-3 font-display text-3xl font-bold">
                    <Sparkles className="size-7 text-accent" aria-hidden /> “{jamTheme}”
                  </p>
                  <p className="mt-3 text-sm text-muted">Tema {fmtDate(event.themeRevealAt, true)} tarihinde açıklandı.</p>
                </>
              ) : (
                <>
                  <div className="mt-4 flex items-center gap-4">
                    <div className="grid size-14 place-items-center rounded-xl border-2 border-dashed border-line-strong text-muted">
                      <Lock className="size-6" aria-hidden />
                    </div>
                    <div>
                      <p className="font-display text-2xl font-bold tracking-widest text-muted">??? ???</p>
                      <p className="text-sm text-muted">
                        {event.themeRevealAt ? `${fmtDate(event.themeRevealAt, true)} tarihinde açıklanacak.` : "Açıklanma tarihi belirlenecek."}
                      </p>
                    </div>
                  </div>
                  {event.themeRevealAt && event.themeRevealAt > now && (
                    <div className="mt-6">
                      <Countdown target={event.themeRevealAt.toISOString()} serverNow={now.getTime()} compact />
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
          <div className="hud-frame">
            <div className="hud h-full p-6 sm:p-8">
              <p className="pixel-label text-accent">Parti slotları</p>
              <p className="mb-5 mt-2 text-sm text-muted">Kontenjan: takımlar programcı ve tasarımcı dengesiyle kurulur.</p>
              <PartySlots programmers={event.quotaProgrammer} designers={event.quotaDesigner} />
            </div>
          </div>
        </section>
    ),
    results: (
        results && winner && (
          <section className="hud-frame" aria-labelledby="sonuc-duyuru">
            <div className="hud flex flex-wrap items-center justify-between gap-5 p-6 sm:p-8">
              <div>
                <p lang="en" className="pixel-label text-warning">Winner</p>
                <h2 id="sonuc-duyuru" className="mt-2 font-display text-2xl sm:text-3xl">Birinci: {winner.game.title}</h2>
                <p className="mt-1 text-muted">{winner.game.team.name} · {Number(winner.finalScore)} / 100 · {results.results.length} oyun değerlendirildi</p>
              </div>
              <ButtonLink href={`/etkinlikler/${event.slug}/sonuclar`} size="lg">Tüm sonuçlar ve ödüller</ButtonLink>
            </div>
          </section>
        )
    ),
    program: (
        record.program.length > 0 && (
          <section aria-labelledby="program">
            <SectionHeading kicker="Training grounds" title={<span id="program">Eğitim programı</span>}>
              {record.stats.trainings} eğitim · toplam {record.stats.trainingHours} saat
            </SectionHeading>
            <ol className="grid gap-4 md:grid-cols-2">
              {record.program.map((t, i) => (
                <li key={t.id} className="flex gap-4 rounded-2xl border border-line bg-surface p-5">
                  <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/12 font-pixel text-xl text-primary" aria-hidden>{String(i + 1).padStart(2, "0")}</span>
                  <div className="min-w-0">
                    <h3 className="font-display text-lg leading-snug">{t.title}</h3>
                    {t.description && <p className="mt-1 text-sm text-muted">{t.description}</p>}
                    <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                      <span className="inline-flex items-center gap-1.5"><CalendarClock className="size-3.5 text-accent" aria-hidden /> {fmtDate(t.startsAt, true)}</span>
                      <span className="inline-flex items-center gap-1.5"><Clock className="size-3.5 text-accent" aria-hidden /> {t.minutes} dk</span>
                      <span className="inline-flex items-center gap-1.5"><MapPin className="size-3.5 text-accent" aria-hidden /> {t.location}</span>
                    </p>
                    {t.staff.length > 0 && <p className="mt-2 text-sm">{t.staff.map((p) => `${p.name} (${TRAINER[p.role]})`).join(" · ")}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )
    ),
    games: (
        games.length > 0 && (
          <section aria-labelledby="oyunlar">
            <SectionHeading kicker="Hall of fame" title={<span id="oyunlar">Bu etkinlikte geliştirilen oyunlar</span>} />
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {games.map((g) => <GameCard key={g.id} game={g} awards={gameAwards.get(g.id)} />)}
            </div>
          </section>
        )
    ),
    teams: (
        record.teams.length > 0 && (
          <section aria-labelledby="takimlar">
            <SectionHeading kicker="Guilds" title={<span id="takimlar">Takımlar</span>}>{record.teams.length} takım yarıştı.</SectionHeading>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {record.teams.map((t) => (
                <li key={t.id} className="rounded-2xl border border-line bg-surface p-5">
                  <h3 className="font-display text-lg leading-snug">{t.name}</h3>
                  <ul className="mt-3 space-y-1.5 text-sm">
                    {t.members.map((m, i) => (
                      <li key={i} className="flex items-center gap-2 text-muted">
                        {m.category === "PROGRAMMER" ? <Code2 className="size-4 text-accent" aria-label="Programcı" /> : <Palette className="size-4 text-primary" aria-label="Tasarımcı" />}
                        {m.name}
                      </li>
                    ))}
                  </ul>
                  {t.game && (
                    <Link href={`/oyunlar/${t.game.slug}`} className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
                      <Gamepad2 className="size-4" aria-hidden /> {t.game.title}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )
    ),
    gallery: (
        gallery.total > 0 && (
          <section aria-labelledby="galeri">
            <SectionHeading kicker="Photo mode" title={<span id="galeri">Etkinlikten kareler</span>} />
            <div className="columns-2 gap-4 md:columns-4">
              {gallery.items.slice(0, 8).map((m) => <MediaCard key={m.id} item={m} />)}
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
              <ButtonLink href={`/medya?etkinlik=${event.slug}`} variant="secondary">Tüm galeri ({gallery.total})</ButtonLink>
              <ButtonLink href={`/etkinlikler/${event.slug}/duvar`} variant="ghost">Canlı duvar</ButtonLink>
            </div>
          </section>
        )
    ),
    stats: (
        (archived || record.stats.games > 0) && (
          <section aria-labelledby="istatistik">
            <SectionHeading kicker="High scores" title={<span id="istatistik">Sayılarla etkinlik</span>} />
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              {([["Başvuru", record.stats.applications], ["Katılımcı", record.stats.participants], ["Takım", record.stats.teams], ["Oyun", record.stats.games], ["Eğitim saati", record.stats.trainingHours], ["Fotoğraf & video", record.stats.media]] as const)
                .filter(([, v]) => v > 0)
                .map(([label, v]) => (
                  <div key={label} className="hud-frame">
                    <div className="hud px-3 py-5 text-center">
                      <dd className="font-pixel text-4xl text-primary">{String(v).padStart(2, "0")}</dd>
                      <dt className="mt-1 text-xs font-semibold uppercase tracking-widest text-muted">{label}</dt>
                    </div>
                  </div>
                ))}
            </dl>
          </section>
        )
    ),
    rules: (
        event.rules && (
          <section id="kurallar" className="scroll-mt-24" aria-labelledby="kurallar-baslik">
            <SectionHeading kicker="Rulebook" title={<span id="kurallar-baslik">Yarışma kuralları</span>} />
            <ol className="grid gap-3 md:grid-cols-2">
              {event.rules.split("\n").filter(Boolean).map((r, i) => (
                <li key={i} className="flex gap-4 rounded-xl border border-line bg-surface p-5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary/12 font-pixel text-base text-primary">{i + 1}</span>
                  <span className="leading-relaxed">{r}</span>
                </li>
              ))}
            </ol>
          </section>
        )
    ),
    staff: (
        event.members.length > 0 && (
          <section aria-labelledby="ekip">
            <SectionHeading kicker="Party members" title={<span id="ekip">Ekip</span>} />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {(["ORGANIZER", "INSTRUCTOR", "ASSISTANT_INSTRUCTOR", "JURY"] as const).flatMap((role) =>
                (staff[role] ?? []).map((m, i) => (
                  <div key={`${role}-${i}`} className="flex items-center gap-4 rounded-xl border border-line bg-surface p-4">
                    <div className="grid size-12 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-primary to-accent font-pixel text-lg text-white" aria-hidden>
                      {m.user.firstName[0]}
                      {m.user.lastName[0]}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        {m.user.firstName} {m.user.lastName}
                      </p>
                      <p className="truncate text-xs text-muted">{m.title ?? ROLE_LABELS[role]}</p>
                      <p className="pixel-label mt-1 text-[0.85rem] text-primary">{ROLE_LABELS[role]}</p>
                    </div>
                  </div>
                )),
              )}
            </div>
          </section>
        )
    ),
    sponsors: (
        event.sponsors.length > 0 && (
          <section aria-labelledby="sponsorlar">
            <SectionHeading kicker="Power-ups" title={<span id="sponsorlar">Sponsorlar</span>} />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {event.sponsors.map((s) => {
                const inner = (
                  <>
                    {s.logoFileId ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/api/brand/${s.logoFileId}`} alt="" loading="lazy" className="mb-4 h-14 w-auto max-w-[70%] rounded-md bg-white object-contain p-1.5" />
                    ) : (
                      <span className="mb-4 grid size-14 place-items-center rounded-xl bg-primary/12 font-pixel text-3xl text-primary" aria-hidden>{s.name[0]}</span>
                    )}
                    <p className="font-display text-lg font-bold">{s.name}</p>
                    <p className="pixel-label mt-2 text-[0.85rem] text-muted">{s.tier}</p>
                  </>
                );
                const cls = "flex flex-col items-center justify-center rounded-xl border border-line bg-surface px-4 py-8 text-center transition-colors";
                return s.url
                  ? <a key={s.id} href={s.url} target="_blank" rel="noopener noreferrer nofollow" className={cn(cls, "hover:border-primary/60")}>{inner}</a>
                  : <div key={s.id} className={cls}>{inner}</div>;
              })}
            </div>
          </section>
        )
    ),
    faq: (
        event.faqs.length > 0 && (
          <section aria-labelledby="sss-e">
            <SectionHeading kicker="Help menu" title={<span id="sss-e">Sık sorulan sorular</span>} />
            <div className="grid gap-3 md:grid-cols-2">
              {event.faqs.map((f) => (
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
        )
    ),
  };

  return (
    <EventScope theme={event.activeTheme}>
      <Unlock id={archived ? "historian" : "explorer"} />
      {/* ───────── Kapak ───────── */}
      <section className="scanlines relative overflow-hidden border-b border-line">
        {cover && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cover} alt="" className="absolute inset-0 -z-20 size-full object-cover opacity-35" />
            <div className="absolute inset-0 -z-20 bg-gradient-to-b from-bg/40 via-bg/70 to-bg" aria-hidden />
          </>
        )}
        <div className={cn("absolute inset-0 -z-10", bg)} aria-hidden />
        <div className="hero-glow absolute inset-0 -z-10" aria-hidden />
        <div className="mx-auto max-w-7xl px-4 pb-14 pt-14 sm:px-6 lg:pt-20">
          <div className="flex flex-wrap items-center gap-3">
            <PhaseBadge phase={phase} archived={archived} />
            <span className="pixel-label text-muted">{archived ? "Arşiv kaydı" : PHASE_META[phase].level} · {event.year}</span>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-5">
            {logo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo} alt={`${event.name} logosu`} className="size-20 shrink-0 rounded-2xl border border-line bg-surface/80 object-contain p-2 backdrop-blur sm:size-24" />
            )}
            <h1 className="max-w-4xl font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">{event.name}</h1>
          </div>
          {event.tagline && <p className="mt-4 text-xl text-primary">{event.tagline}</p>}
          <p className="mt-5 max-w-2xl leading-relaxed text-muted">{event.description}</p>

          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
            <span className="flex items-center gap-2">
              <MapPin className="size-4 text-accent" aria-hidden /> {event.location}
            </span>
            <span className="flex items-center gap-2">
              <Mail className="size-4 text-accent" aria-hidden />
              <a href={`mailto:${event.contactEmail}`} className="hover:text-fg">{event.contactEmail}</a>
            </span>
            {event.contactPhone && (
              <span className="flex items-center gap-2">
                <Phone className="size-4 text-accent" aria-hidden /> {event.contactPhone}
              </span>
            )}
          </div>

          <div className="mt-10 flex flex-wrap items-end justify-between gap-8">
            <div className="flex flex-wrap gap-4">
              {phase === "applications" && !archived && (
                <ButtonLink href={`/etkinlikler/${event.slug}/basvuru`} size="lg">
                  Başvuru formuna git
                </ButtonLink>
              )}
              <ButtonLink href="#kurallar" variant="secondary" size="lg">
                Kurallar
              </ButtonLink>
            </div>
            {milestone && (
              <div>
                <p className="mb-2 text-sm font-medium text-muted">{milestone.label}</p>
                <Countdown target={milestone.at.toISOString()} serverNow={now.getTime()} />
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-24 px-4 py-20 sm:px-6">
        {event.status === "DRAFT" && (
          <Alert kind="warning" title="Ön izleme: bu etkinlik taslak">
            Bu sayfayı yalnızca organizatörler görebilir. Yayına almak için etkinlik ayarlarından durumu değiştir.
          </Alert>
        )}
        {archived && (
          <Alert kind="info" title="Bu etkinlik tamamlandı ve arşivlendi.">
            Bu sayfa etkinliğin kalıcı kaydıdır ve kendi görsel temasıyla korunur: eğitim programı, takımlar, oyunlar, kazananlar ve fotoğraflar aşağıda.
          </Alert>
        )}

        {order.map((key) => <Fragment key={key}>{sections[key]}</Fragment>)}

        {!archived && phase === "applications" && (
          <section className="hud-frame">
            <div className="hud flex flex-col items-center gap-6 p-10 text-center">
              <ScrollText className="size-10 text-primary" aria-hidden />
              <h2 className="font-display text-3xl font-bold">Hazır mısın?</h2>
              <p className="max-w-lg text-muted">Başvurular {fmtDate(event.applicationEnd, true)} tarihinde kapanıyor. Süre bitene kadar başvurunu güncelleyebilirsin.</p>
              <ButtonLink href={`/etkinlikler/${event.slug}/basvuru`} size="lg">
                Başvurunu yap
              </ButtonLink>
            </div>
          </section>
        )}
        {archived && (
          <p className="flex items-center justify-center gap-2 text-sm text-muted">
            <Archive className="size-4" aria-hidden /> Bu sayfa kalıcı arşiv kaydıdır; kişisel veriler yayımlanmaz.
          </p>
        )}
      </div>
    </EventScope>
  );
}
