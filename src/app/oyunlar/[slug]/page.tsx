import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Code2, Download, ExternalLink, Gamepad2, PlayCircle } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/session";
import { fmtDate } from "@/lib/event-phase";
import { isSafeUrl } from "@/lib/jam-rules";
import { connection } from "next/server";
import { cachedAwards, cachedGame } from "@/server/public-data";
import { getVoteBox } from "@/server/services/jury";
import { EventScope } from "@/components/events/event-ui";
import { GamePlayer } from "@/components/jam/game-player";
import { AwardChips } from "@/components/jury/award-chips";
import { VoteBox } from "@/components/jury/vote-box";
import { TeamBadge } from "@/components/teams/team-badge";
import { Badge, buttonClass } from "@/components/ui/primitives";

// Sayfa her istekte işlenir (connection); herkese açık sorgular kısa süreli veri önbelleğinden gelir (src/server/public-data.ts).

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const g = await cachedGame((await params).slug);
  return g ? { title: g.title, description: g.description.slice(0, 150) } : { title: "Oyun bulunamadı" };
}

/** Kalıcı oyun sayfası. Yalnızca yayınlanmış oyunlar görünür; kişisel veri olarak yalnızca ad-soyad ve görev yer alır. */
export default async function GamePage({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const game = await cachedGame((await params).slug);
  if (!game) notFound();
  // Bağlantılar kayıt sırasında doğrulanır; yine de çıktıda yeniden denetlenir (derinlemesine savunma).
  const link = (u: string | null | undefined) => (u && isSafeUrl(u) ? u : null);
  const download = link(game.finalSubmission?.downloadUrl), source = link(game.sourceUrl), trailer = link(game.trailerUrl);
  const cover = game.images.find((i) => i.kind === "COVER");
  const shots = game.images.filter((i) => i.kind === "SCREENSHOT");
  const playToken = game.finalSubmission?.playToken;
  const tech = game.technologies?.split(",").map((t) => t.trim()).filter(Boolean) ?? [];
  const viewer = await getCurrentUser();
  const [awardMap, voteBox] = await Promise.all([cachedAwards([game.id]), getVoteBox(viewer, { id: game.id, eventId: game.event.id })]);
  const awards = awardMap.get(game.id) ?? [];

  return (
    <EventScope theme={game.event.activeTheme}>
      <section className="scanlines relative overflow-hidden border-b border-line">
        <div className="bg-grid absolute inset-0 -z-10" aria-hidden />
        {cover && (
          <Image src={`/api/media/${cover.fileId}`} alt="" fill priority sizes="100vw" className="-z-10 object-cover opacity-25 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
        )}
        <div className="hero-glow absolute inset-0 -z-10" aria-hidden />
        <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
          <Link href="/oyunlar" className="inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-fg">
            <ArrowLeft className="size-4" aria-hidden /> Tüm oyunlar
          </Link>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link href={`/etkinlikler/${game.event.slug}`} className="pixel-label text-accent hover:underline">{game.event.name}</Link>
            {game.genre && <Badge tone="primary">{game.genre}</Badge>}
            {game.engine && <Badge tone="accent">{game.engine}</Badge>}
          </div>
          <h1 className="mt-4 font-display text-4xl leading-tight tracking-tight sm:text-6xl">{game.title}</h1>
          <div className="mt-5 flex items-center gap-3">
            <TeamBadge name={game.team.name} logoUrl={game.team.logoUrl} small />
            <span className="font-display text-lg">{game.team.name}</span>
          </div>
          {awards.length > 0 && (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <AwardChips awards={awards} />
              <Link href={`/etkinlikler/${game.event.slug}/sonuclar`} className="text-sm font-semibold text-primary hover:underline">Tüm sonuçlar</Link>
            </div>
          )}
          <div className="mt-8 flex flex-wrap gap-3">
            {playToken && (
              <a href="#oyna" className={buttonClass("primary", "lg")}>
                <PlayCircle className="size-5" aria-hidden /> Tarayıcıda oyna
              </a>
            )}
            {download && (
              <a href={download} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass(playToken ? "secondary" : "primary", "lg")}>
                <Download className="size-5" aria-hidden /> Oyunu indir
              </a>
            )}
            {trailer && (
              <a href={trailer} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass("secondary", "lg")}>
                <PlayCircle className="size-5" aria-hidden /> Tanıtım videosu
              </a>
            )}
            {source && (
              <a href={source} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass("ghost", "lg")}>
                <Code2 className="size-5" aria-hidden /> Kaynak kodu <ExternalLink className="size-4" aria-hidden />
              </a>
            )}
          </div>
        </div>
      </section>

      <div className="mx-auto grid max-w-5xl gap-8 px-4 py-14 sm:px-6 lg:grid-cols-[1fr_300px]">
        <div className="space-y-8">
          {playToken && (
            <section id="oyna" aria-label="Oyunu oyna" className="scroll-mt-24">
              <GamePlayer token={playToken} title={game.title} />
            </section>
          )}
          <section aria-labelledby="hakkinda">
            <h2 id="hakkinda" className="font-display text-2xl">Oyun hakkında</h2>
            <p className="mt-3 whitespace-pre-wrap leading-relaxed text-muted">{game.description}</p>
          </section>
          {shots.length > 0 && (
            <section aria-labelledby="goruntuler">
              <h2 id="goruntuler" className="font-display text-2xl">Ekran görüntüleri</h2>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {shots.map((sh, i) => (
                  <li key={sh.id} className="relative aspect-video overflow-hidden rounded-xl border border-line">
                    <Image src={`/api/media/${sh.fileId}`} alt={`${game.title} ekran görüntüsü ${i + 1}`} fill sizes="(min-width: 640px) 400px, 100vw" className="object-cover" />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {game.instructions && (
            <section aria-labelledby="nasil" className="hud-frame">
              <div className="hud p-6">
                <h2 id="nasil" className="flex items-center gap-2 font-display text-xl"><Gamepad2 className="size-5 text-primary" aria-hidden /> Nasıl oynanır?</h2>
                <p className="mt-3 whitespace-pre-wrap leading-relaxed">{game.instructions}</p>
              </div>
            </section>
          )}
        </div>
        <aside className="space-y-6">
          {voteBox && <VoteBox box={voteBox} gameId={game.id} eventId={game.event.id} slug={game.slug} />}
          {game.credits.length > 0 && (
            <section className="rounded-2xl border border-line bg-surface p-5" aria-labelledby="ekip">
              <h2 id="ekip" className="pixel-label text-accent">Geliştiriciler</h2>
              <ul className="mt-3 space-y-3">
                {game.credits.map((c, i) => (
                  <li key={i}>
                    <p className="font-semibold">{c.user.firstName} {c.user.lastName}</p>
                    <p className="text-sm text-muted">{c.role}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="rounded-2xl border border-line bg-surface p-5 text-sm" aria-label="Künye">
            <dl className="space-y-2">
              {game.engine && <div className="flex justify-between gap-3"><dt className="text-muted">Motor</dt><dd className="font-medium">{game.engine}</dd></div>}
              {game.finalSubmission && <div className="flex justify-between gap-3"><dt className="text-muted">Sürüm</dt><dd className="font-pixel text-lg">v{game.finalSubmission.version}</dd></div>}
              {game.publishedAt && <div className="flex justify-between gap-3"><dt className="text-muted">Yayın</dt><dd className="font-medium">{fmtDate(game.publishedAt)}</dd></div>}
            </dl>
            {tech.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{tech.map((t) => <Badge key={t}>{t}</Badge>)}</div>}
          </section>
        </aside>
      </div>
    </EventScope>
  );
}
