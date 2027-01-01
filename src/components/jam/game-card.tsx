import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Gamepad2, Trophy } from "lucide-react";
import type { EventTheme } from "@prisma/client";
import { EventScope } from "@/components/events/event-ui";
import { awardText, type AwardChip } from "@/components/jury/award-chips";

type CardGame = {
  slug: string; title: string; description: string; genre: string | null; engine: string | null;
  team: { name: string };
  images: { kind: string; fileId: string }[];
  finalSubmission: { playToken: string | null } | null;
  event: { name: string; year: number; activeTheme: EventTheme | null };
};

/** Yayınlanmış oyun kartı; ait olduğu etkinliğin renkleriyle çizilir. */
export function GameCard({ game, awards = [] }: { game: CardGame; awards?: AwardChip[] }) {
  const cover = game.images.find((i) => i.kind === "COVER");
  return (
    <EventScope theme={game.event.activeTheme}>
      <Link href={`/oyunlar/${game.slug}`} className="group hud-frame block h-full transition-transform duration-200 hover:-translate-y-1 focus-visible:-translate-y-1">
        <div className="hud flex h-full flex-col">
          <div className="bg-grid relative grid h-32 place-items-center overflow-hidden border-b border-line" style={{ backgroundColor: "color-mix(in oklab, var(--primary) 16%, var(--surface))" }}>
            <div className="absolute inset-0 bg-[radial-gradient(70%_80%_at_80%_10%,color-mix(in_oklab,var(--accent)_35%,transparent),transparent)]" aria-hidden />
            {cover ? (
              <Image src={`/api/media/${cover.fileId}`} alt="" fill sizes="(min-width: 1024px) 400px, (min-width: 640px) 50vw, 100vw" className="object-cover transition-transform duration-300 group-hover:scale-105" />
            ) : (
              <Gamepad2 className="relative size-12 text-primary transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6" aria-hidden />
            )}
            {awards.length > 0 && (
              <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-warning px-2 py-1 text-xs font-bold text-white shadow dark:text-black">
                <Trophy className="size-3.5" aria-hidden /> {awardText(awards[0])}{awards.length > 1 && ` +${awards.length - 1}`}
              </span>
            )}
            {game.finalSubmission?.playToken && (
              <span className="absolute bottom-2 left-2 rounded-md bg-bg/85 px-2 py-1 text-xs font-semibold text-fg backdrop-blur">▶ Tarayıcıda oynanır</span>
            )}
          </div>
          <div className="flex flex-1 flex-col p-5">
            <p className="pixel-label text-muted">{game.event.name}</p>
            <h3 className="mt-1 font-display text-xl leading-snug">{game.title}</h3>
            <p className="mt-1 text-sm text-primary">{game.team.name}</p>
            <p className="mt-3 line-clamp-2 text-sm text-muted">{game.description}</p>
            <div className="mt-auto flex items-center justify-between pt-5 text-sm">
              <span className="text-muted">{[game.genre, game.engine].filter(Boolean).join(" · ") || "Oyun"}</span>
              <span className="inline-flex items-center gap-1 font-semibold text-primary">
                İncele <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden />
              </span>
            </div>
          </div>
        </div>
      </Link>
    </EventScope>
  );
}
