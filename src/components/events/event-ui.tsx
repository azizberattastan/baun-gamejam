import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { ArrowRight, CalendarDays, Code2, Gamepad2, Palette, Swords, Trophy, Users } from "lucide-react";
import type { EventTheme } from "@prisma/client";
import { currentPhase, fmtDate, PHASE_META, type PhaseKey } from "@/lib/event-phase";
import { Badge, cn } from "@/components/ui/primitives";

const HEX = /^#[0-9a-fA-F]{6}$/;
const FONTS = new Set(["chakra", "grotesk", "pixel"]);

/** Etkinlik temasını CSS değişkenlerine çevirir. Değerler doğrulanır (CSS enjeksiyonu engeli). */
export function themeStyle(theme: Pick<EventTheme, "primaryColor" | "accentColor"> | null | undefined): CSSProperties {
  const p = theme && HEX.test(theme.primaryColor) ? theme.primaryColor : "#8b5cf6";
  const a = theme && HEX.test(theme.accentColor) ? theme.accentColor : "#22d3ee";
  return { ["--ev-primary" as string]: p, ["--ev-accent" as string]: a };
}

type ScopeTheme = Pick<EventTheme, "primaryColor" | "accentColor"> & Partial<Pick<EventTheme, "fontFamily">>;

export function EventScope({ theme, className, children }: { theme: ScopeTheme | null | undefined; className?: string; children: ReactNode }) {
  const font = theme?.fontFamily && FONTS.has(theme.fontFamily) ? theme.fontFamily : "chakra";
  return (
    <div className={cn("event-scope", className)} style={themeStyle(theme)} data-font={font}>
      {children}
    </div>
  );
}

const phaseTone: Record<PhaseKey, "primary" | "accent" | "success" | "warning" | "neutral"> = {
  upcoming: "neutral",
  applications: "success",
  review: "warning",
  training: "accent",
  jam: "primary",
  judging: "warning",
  completed: "neutral",
};

export function PhaseBadge({ phase, archived }: { phase: PhaseKey; archived?: boolean }) {
  if (archived) return <Badge tone="neutral">Arşiv</Badge>;
  return (
    <Badge tone={phaseTone[phase]}>
      {phase === "applications" && <span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden />}
      {PHASE_META[phase].label}
    </Badge>
  );
}

type CardEvent = {
  slug: string; name: string; year: number; tagline: string | null; status: string;
  applicationStart: Date; applicationEnd: Date; trainingStart: Date | null; trainingEnd: Date | null;
  jamStart: Date | null; jamEnd: Date | null; resultsAt: Date | null;
  quotaProgrammer: number; quotaDesigner: number;
  activeTheme: EventTheme | null;
};

/** Etkinlik kartı: oyun kartuşu görünümü, etkinliğin kendi renkleriyle. */
export function EventCard({ event }: { event: CardEvent }) {
  const phase = currentPhase(event);
  const archived = event.status === "ARCHIVED";
  return (
    <EventScope theme={event.activeTheme}>
      <Link
        href={`/etkinlikler/${event.slug}`}
        className="group hud-frame block transition-transform duration-200 hover:-translate-y-1 focus-visible:-translate-y-1"
      >
        <div className="hud flex h-full flex-col">
          <div
            className={cn("relative h-36 overflow-hidden border-b border-line", event.activeTheme?.backgroundStyle === "stars" ? "bg-stars" : "bg-grid")}
            style={{ backgroundColor: "color-mix(in oklab, var(--primary) 14%, var(--surface))" }}
          >
            {event.activeTheme?.coverFileId && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/brand/${event.activeTheme.coverFileId}`} alt="" loading="lazy" className="absolute inset-0 size-full object-cover opacity-60 transition-transform duration-500 group-hover:scale-105" />
            )}
            <div className="absolute inset-0 bg-[radial-gradient(70%_80%_at_80%_10%,color-mix(in_oklab,var(--accent)_35%,transparent),transparent)]" aria-hidden />
            <span className="absolute -bottom-4 right-3 font-pixel text-6xl text-primary/25 transition-transform duration-300 group-hover:-translate-y-2" aria-hidden>
              {String(event.year).slice(2)}
            </span>
            {event.activeTheme?.logoFileId ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/brand/${event.activeTheme.logoFileId}`} alt="" loading="lazy" className="absolute left-4 top-4 size-12 rounded-lg border border-line bg-surface/80 object-contain p-1" />
            ) : (
              <Gamepad2 className="absolute left-5 top-5 size-8 text-primary" aria-hidden />
            )}
            <div className="absolute right-4 top-4">
              <PhaseBadge phase={phase} archived={archived} />
            </div>
          </div>
          <div className="flex flex-1 flex-col p-5">
            <p className="pixel-label text-muted">{event.year} sezonu</p>
            <h3 className="mt-2 font-display text-xl font-bold leading-snug">{event.name}</h3>
            {event.tagline && <p className="mt-1.5 text-sm text-muted">{event.tagline}</p>}
            <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
              <div className="flex items-center gap-2 text-muted">
                <CalendarDays className="size-4 text-accent" aria-hidden />
                <dt className="sr-only">Game Jam tarihi</dt>
                <dd>{event.jamStart ? fmtDate(event.jamStart) : "Belirlenecek"}</dd>
              </div>
              <div className="flex items-center gap-2 text-muted">
                <Users className="size-4 text-accent" aria-hidden />
                <dt className="sr-only">Kontenjan</dt>
                <dd>{event.quotaProgrammer + event.quotaDesigner} kişi</dd>
              </div>
            </dl>
            <span className="mt-auto inline-flex items-center gap-1.5 pt-6 text-sm font-semibold text-primary">
              {phase === "applications" && !archived ? "Hemen başvur" : "Detayları gör"}
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden />
            </span>
          </div>
        </div>
      </Link>
    </EventScope>
  );
}

const QUEST_STEPS: { key: PhaseKey; title: string; icon: typeof Gamepad2 }[] = [
  { key: "applications", title: "Başvuru", icon: Gamepad2 },
  { key: "review", title: "Seçim", icon: Users },
  { key: "training", title: "Eğitim Kampı", icon: Code2 },
  { key: "jam", title: "Game Jam", icon: Swords },
  { key: "judging", title: "Jüri & Ödül", icon: Trophy },
];
const ORDER: PhaseKey[] = ["upcoming", "applications", "review", "training", "jam", "judging", "completed"];

/** Aşama zaman çizelgesi: oyun haritasındaki seviyeler gibi. */
export function QuestTimeline({ event }: { event: CardEvent }) {
  const phase = currentPhase(event);
  const idx = ORDER.indexOf(phase);
  const dates: Record<string, string> = {
    applications: `${fmtDate(event.applicationStart)} – ${fmtDate(event.applicationEnd)}`,
    review: "Başvuru sonrası",
    training: event.trainingStart ? `${fmtDate(event.trainingStart)} – ${fmtDate(event.trainingEnd)}` : "Belirlenecek",
    jam: event.jamStart ? `${fmtDate(event.jamStart, true)}` : "Belirlenecek",
    judging: event.resultsAt ? `Sonuçlar: ${fmtDate(event.resultsAt)}` : "Belirlenecek",
  };
  return (
    <ol className="grid gap-4 md:grid-cols-5">
      {QUEST_STEPS.map((s, i) => {
        const stepIdx = ORDER.indexOf(s.key);
        const state = stepIdx < idx ? "done" : stepIdx === idx ? "active" : "locked";
        const Icon = s.icon;
        return (
          <li key={s.key} className="relative">
            {i < QUEST_STEPS.length - 1 && (
              <div
                className={cn("absolute left-[calc(50%+2rem)] top-7 hidden h-0.5 w-[calc(100%-4rem+1rem)] md:block", state === "done" ? "bg-primary" : "border-t-2 border-dashed border-line-strong bg-transparent")}
                aria-hidden
              />
            )}
            <div
              className={cn(
                "flex items-center gap-4 rounded-xl border p-4 md:flex-col md:border-0 md:p-0 md:text-center",
                state === "active" ? "border-primary bg-primary/8" : "border-line",
              )}
            >
              <div
                className={cn(
                  "relative grid size-14 shrink-0 place-items-center rounded-xl border-2 transition-all",
                  state === "done" && "border-primary bg-primary text-primary-ink",
                  state === "active" && "border-primary bg-surface text-primary shadow-[0_0_0_6px_color-mix(in_oklab,var(--primary)_18%,transparent)]",
                  state === "locked" && "border-line-strong bg-surface-2 text-muted",
                )}
              >
                <Icon className="size-6" aria-hidden />
                {state === "active" && <span className="absolute -right-1 -top-1 size-3 animate-ping rounded-full bg-accent" aria-hidden />}
              </div>
              <div className="md:mt-3">
                <p className="pixel-label text-muted">LVL {i + 1}</p>
                <p className="mt-1 font-display font-semibold">{s.title}</p>
                <p className="mt-0.5 text-xs text-muted">{dates[s.key]}</p>
                <span className="sr-only">{state === "done" ? "tamamlandı" : state === "active" ? "şu anki aşama" : "henüz başlamadı"}</span>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Kontenjan "parti slotları": programcı/tasarımcı. */
export function PartySlots({ programmers, designers }: { programmers: number; designers: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {[
        { label: "Programcı", n: programmers, icon: Code2 },
        { label: "Tasarımcı", n: designers, icon: Palette },
      ].map(({ label, n, icon: Icon }) => (
        <div key={label} className="rounded-xl border border-line bg-surface-2/50 p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 font-semibold">
              <Icon className="size-4 text-accent" aria-hidden /> {label}
            </span>
            <span className="font-pixel text-lg">{n}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5" aria-hidden>
            {Array.from({ length: n }).map((_, i) => (
              <span key={i} className="size-3 rounded-[2px] bg-primary/70" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
