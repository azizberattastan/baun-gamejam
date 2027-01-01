import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock, Sparkles, Timer } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { jamState } from "@/lib/jam-rules";
import { revealedJamTheme } from "@/server/services/events";
import { teamScope } from "@/server/services/jam";
import { TeamTabs } from "@/components/jam/team-tabs";
import { TeamBadge } from "@/components/teams/team-badge";
import { Countdown } from "@/components/ui/countdown";
import { Badge } from "@/components/ui/primitives";

/**
 * Takım sayfalarının ortak çerçevesi: başlık, yarışma durumu ve sekmeler.
 * Yetki burada da kontrol edilir, ama her alt sayfa kendi kontrolünü ayrıca yapar
 * (layout tek başına güvenlik sınırı sayılmaz).
 */
export default async function TeamLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser(`/panel/takimlar/${id}`);
  const scope = await teamScope(user, id);
  if (!scope) notFound();
  const { team } = scope;
  const now = new Date();
  const state = jamState(team.event, now);
  const [theme, openSupport] = await Promise.all([
    revealedJamTheme(team.eventId, now), // açıklanma anından önce null döner
    db.supportRequest.count({ where: { teamId: id, status: { not: "RESOLVED" } } }),
  ]);

  return (
    <div className="space-y-6">
      <Link href="/panel/takimlar" className="inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> Takımlar
      </Link>

      <div className="flex flex-wrap items-center gap-5">
        <TeamBadge name={team.name} logoUrl={team.logoUrl} />
        <div className="min-w-0 flex-1">
          <p className="pixel-label text-accent">{team.event.name}</p>
          <h1 className="mt-1 font-display text-3xl">{team.name}</h1>
          {team.description && <p className="mt-2 max-w-2xl whitespace-pre-wrap text-muted">{team.description}</p>}
        </div>
        {!scope.member && <Badge tone="warning">{scope.organizer ? "Organizatör görünümü" : "Eğitmen görünümü"}</Badge>}
      </div>

      {/* Yarışma durumu: tema ve teslim süresi */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-center gap-3 rounded-xl border border-line bg-surface p-4">
          {theme ? <Sparkles className="size-5 shrink-0 text-accent" aria-hidden /> : <Lock className="size-5 shrink-0 text-muted" aria-hidden />}
          <div className="min-w-0">
            <p className="text-xs text-muted">Jam teması</p>
            {theme ? (
              <p className="truncate font-display text-lg">“{theme}”</p>
            ) : (
              <p className="text-sm text-muted">{team.event.themeRevealAt ? `${fmtDate(team.event.themeRevealAt, true)} tarihinde açıklanacak` : "Açıklanma tarihi belirlenmedi"}</p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center gap-3">
            <Timer className="size-5 shrink-0 text-primary" aria-hidden />
            <div>
              <p className="text-xs text-muted">Teslim</p>
              <p className="text-sm font-semibold">
                {state === "open" ? "Yarışma sürüyor" : state === "before" ? "Henüz başlamadı" : state === "closed" ? "Süre doldu" : "Tarih belirlenmedi"}
              </p>
            </div>
          </div>
          {state === "open" && <Countdown target={team.event.jamEnd!.toISOString()} serverNow={now.getTime()} compact />}
          {state === "before" && <span className="text-sm text-muted">{fmtDate(team.event.jamStart, true)}</span>}
          {state === "closed" && <span className="text-sm text-muted">{fmtDate(team.event.jamEnd, true)}</span>}
        </div>
      </div>

      <TeamTabs
        teamId={id}
        tabs={[
          { slug: "", label: "Genel" },
          { slug: "gorevler", label: "Görevler" },
          { slug: "devlog", label: "Devlog" },
          { slug: "destek", label: "Destek", badge: openSupport },
          { slug: "oyun", label: "Oyun & teslim" },
        ]}
      />
      {children}
    </div>
  );
}
