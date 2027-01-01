import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cachedFeaturedEvent } from "@/server/public-data";
import { currentPhase, nextMilestone, PHASE_META } from "@/lib/event-phase";

/** "5 gün 3 saat" gibi kısa kalan süre metni. */
function remaining(ms: number) {
  const m = Math.max(0, Math.floor(ms / 60000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d > 0) return `${d} gün ${h} saat`;
  if (h > 0) return `${h} saat ${m % 60} dk`;
  return `${m} dk`;
}

/**
 * Menünün altındaki canlı durum şeridi: öne çıkan etkinlik şu an hangi aşamada,
 * sıradaki önemli an ne zaman. Büyük jam sitelerindeki "şu an ne oluyor" çubuğu.
 */
export async function StatusTicker() {
  const event = await cachedFeaturedEvent();
  if (!event) return null;
  const now = new Date();
  const phase = currentPhase(event, now);
  const next = nextMilestone(event, now);
  const live = phase === "applications" || phase === "training" || phase === "jam";

  return (
    <div className="border-b border-line bg-bg-elev/90 text-sm backdrop-blur">
      <Link
        href={`/etkinlikler/${event.slug}`}
        className="group mx-auto flex max-w-7xl items-center gap-3 px-4 py-2 sm:px-6"
        aria-label={`${event.name}: ${PHASE_META[phase].label}${next ? `, ${next.label.toLowerCase()} — ${remaining(next.at.getTime() - now.getTime())}` : ""}`}
      >
        <span className="pixel-label flex shrink-0 items-center gap-1.5 rounded border border-line px-2 py-0.5 text-[0.85rem] text-fg">
          <span className={live ? "size-1.5 animate-pulse rounded-full bg-success" : "size-1.5 rounded-full bg-muted"} aria-hidden />
          {live ? "Canlı" : PHASE_META[phase].level}
        </span>
        <span className="min-w-0 truncate text-muted">
          <span className={next ? "max-sm:hidden" : undefined}>
            <b className="font-semibold text-fg">{event.name}</b> · {PHASE_META[phase].label}
          </span>
          {next && (
            <>
              <span className="max-sm:hidden"> · </span>
              {next.label} <b className="font-semibold text-primary">{remaining(next.at.getTime() - now.getTime())}</b>
            </>
          )}
        </span>
        <ChevronRight className="ml-auto size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-fg" aria-hidden />
      </Link>
    </div>
  );
}
