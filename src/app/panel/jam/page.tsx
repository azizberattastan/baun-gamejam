import Link from "next/link";
import { CalendarClock, Download, ExternalLink, GitBranch, LifeBuoy, Radar, Swords } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { jamState, taskProgress } from "@/lib/jam-rules";
import { extendDeadlineAction, overrideFinalAction, setPublishedAction } from "@/server/actions/jam";
import { toLocalInput } from "@/server/services/event-admin";
import { getJamBoard } from "@/server/services/jam";
import { TeamBadge } from "@/components/teams/team-badge";
import { ActionForm } from "@/components/ui/action-form";
import { Countdown } from "@/components/ui/countdown";
import { inputClass } from "@/components/ui/styles";
import { Badge, EmptyState, XpBar, cn } from "@/components/ui/primitives";

export const metadata = { title: "Game Jam izleme" };
export const dynamic = "force-dynamic";

const GAME = { DRAFT: ["Taslak", "neutral"], SUBMITTED: ["Teslim edildi", "accent"], PUBLISHED: ["Yayında", "success"] } as const;
const STATE = { unscheduled: "Tarih belirlenmedi", before: "Henüz başlamadı", open: "Yarışma sürüyor", closed: "Teslim süresi doldu" } as const;

export default async function JamBoardPage({ searchParams }: { searchParams: Promise<{ etkinlik?: string }> }) {
  const user = await requireActiveUser("/panel/jam");
  const allowed = organizedEventIds(user);
  const events = await db.event.findMany({
    where: allowed === "ALL" ? {} : { id: { in: allowed } },
    select: { id: true, name: true },
    orderBy: { applicationStart: "desc" },
  });
  if (events.length === 0) {
    return <EmptyState icon={<Swords className="size-7" />} title="Bu sayfaya erişimin yok">Game Jam sürecini yalnızca organizatörler izleyebilir.</EmptyState>;
  }
  const sp = await searchParams;
  const eventId = events.find((e) => e.id === sp.etkinlik)?.id ?? events[0].id;
  const { event, teams, extensions } = await getJamBoard(user, eventId);
  const now = new Date();
  const state = jamState(event, now);
  const submitted = teams.filter((t) => t.game?.finalSubmissionId).length;
  const published = teams.filter((t) => t.game?.status === "PUBLISHED").length;

  return (
    <div className="space-y-6">
      <div>
        <p lang="en" className="pixel-label text-accent">Mission control</p>
        <h1 className="mt-2 font-display text-3xl">Game Jam izleme</h1>
        <p className="mt-1 text-muted">Takımların geliştirme ve teslim durumu, süre uzatma ve yayın onayı.</p>
      </div>

      <nav aria-label="Etkinlik seçimi" className="flex flex-wrap gap-2">
        {events.map((e) => (
          <Link key={e.id} href={`/panel/jam?etkinlik=${e.id}`} aria-current={e.id === eventId ? "page" : undefined}
            className={cn("rounded-lg border px-3 py-2 text-sm font-medium", e.id === eventId ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
            {e.name}
          </Link>
        ))}
      </nav>

      <section className="hud-frame">
        <div className="hud grid gap-6 p-6 lg:grid-cols-[1fr_auto]">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone={state === "open" ? "success" : state === "closed" ? "danger" : "neutral"}>{STATE[state]}</Badge>
              <span className="text-sm text-muted">
                {event.jamStart ? `${fmtDate(event.jamStart, true)} → ${fmtDate(event.jamEnd, true)}` : "Tarihleri etkinlik ayarlarından belirle."}
              </span>
            </div>
            <dl className="mt-5 grid grid-cols-3 gap-3 text-center">
              {[["Takım", teams.length], ["Teslim eden", submitted], ["Yayında", published]].map(([k, v]) => (
                <div key={k as string} className="rounded-lg bg-surface-2 px-2 py-3">
                  <dd className="font-pixel text-2xl text-primary">{v}</dd>
                  <dt className="mt-1 text-xs text-muted">{k}</dt>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-sm text-muted">
              Tema: <b className="text-fg">{event.jamTheme ?? "belirlenmedi"}</b>
              {event.themeRevealAt && <> · {event.themeRevealAt > now ? `${fmtDate(event.themeRevealAt, true)} tarihinde açıklanacak` : "açıklandı"}</>}
            </p>
          </div>
          {state === "open" && (
            <div>
              <p className="mb-2 text-sm font-medium text-muted">Teslime kalan</p>
              <Countdown target={event.jamEnd!.toISOString()} serverNow={now.getTime()} />
            </div>
          )}
        </div>
      </section>

      {event.jamEnd && (
        <details className="group rounded-2xl border border-line bg-surface">
          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-5">
            <span className="flex items-center gap-2 font-display text-lg"><CalendarClock className="size-5 text-warning" aria-hidden /> Süre uzatma</span>
            <span className="text-sm text-muted">{extensions.length ? `${extensions.length} kez uzatıldı` : "Uzatma yapılmadı"}</span>
          </summary>
          <div className="space-y-4 border-t border-line p-5">
            <ActionForm action={extendDeadlineAction.bind(null, eventId)} submitLabel="Süreyi uzat" size="sm" variant="secondary" className="grid items-end gap-3 sm:grid-cols-[1fr_2fr_auto]" resetOnSuccess
              confirm="Teslim süresi uzatılacak ve tüm takımlara e-postayla bildirilecek. Emin misin?">
              <label className="block text-sm font-medium">Yeni bitiş<input type="datetime-local" name="newEnd" defaultValue={toLocalInput(event.jamEnd)} required className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium">Gerekçe<input name="reason" required maxLength={300} placeholder="ör. Elektrik kesintisi" className={`${inputClass} mt-1.5`} /></label>
            </ActionForm>
            {extensions.length > 0 && (
              <ul className="space-y-1 text-sm text-muted">
                {extensions.map((x) => (
                  <li key={x.id}>{fmtDate(x.createdAt, true)}: {fmtDate(x.oldEnd, true)} → <b className="text-fg">{fmtDate(x.newEnd, true)}</b> — {x.reason}</li>
                ))}
              </ul>
            )}
          </div>
        </details>
      )}

      {teams.length ? (
        <ul className="grid gap-4 xl:grid-cols-2">
          {teams.map((t) => {
            const final = t.game?.submissions.find((s) => s.id === t.game?.finalSubmissionId);
            const total = t.tasks.todo + t.tasks.doing + t.tasks.done;
            return (
              <li key={t.id} className="rounded-2xl border border-line bg-surface p-5">
                <div className="flex flex-wrap items-center gap-3">
                  <TeamBadge name={t.name} logoUrl={t.logoUrl} small />
                  <Link href={`/panel/takimlar/${t.id}`} className="min-w-0 flex-1 truncate font-display text-lg hover:text-primary">{t.name}</Link>
                  {t.game ? <Badge tone={GAME[t.game.status][1]}>{GAME[t.game.status][0]}</Badge> : <Badge>Oyun kaydı yok</Badge>}
                </div>
                {t.game && <p className="mt-2 text-sm"><span className="text-muted">Oyun:</span> <b>{t.game.title}</b></p>}

                <XpBar className="mt-4" value={t.tasks.done} max={total} label={`Görevler · %${taskProgress(t.tasks)}`} />
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                  <span>{t._count.members} üye</span>
                  <span>{t._count.devlogs} devlog{t.devlogs[0] && ` · son: ${fmtDate(t.devlogs[0].createdAt)}`}</span>
                  {t.openSupport > 0 && <Link href={`/panel/takimlar/${t.id}/destek`} className="inline-flex items-center gap-1 font-semibold text-warning hover:underline"><LifeBuoy className="size-3.5" aria-hidden /> {t.openSupport} açık destek talebi</Link>}
                  {t.repoUrl ? (
                    <a href={t.repoUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-primary hover:underline"><GitBranch className="size-3.5" aria-hidden /> Depo <ExternalLink className="size-3" aria-hidden /></a>
                  ) : (
                    <span>Depo yok</span>
                  )}
                </div>

                {t.game && (
                  <div className="mt-4 space-y-3 border-t border-line pt-4">
                    {final ? (
                      <p className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-pixel text-xl text-primary">v{final.version}</span>
                        <span className="text-muted">jüriye sunulacak · {fmtDate(final.createdAt, true)} · toplam {t.game.submissions.length} sürüm</span>
                        {final.downloadUrl && <a href={final.downloadUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><Download className="size-3.5" aria-hidden /> İndir</a>}
                      </p>
                    ) : (
                      <p className="text-sm text-muted">Henüz teslim yok.</p>
                    )}
                    <div className="flex flex-wrap items-center gap-3">
                      {t.game.status === "PUBLISHED" ? (
                        <>
                          <Link href={`/oyunlar/${t.game.slug}`} className="text-sm font-semibold text-primary hover:underline">Oyun sayfasını gör</Link>
                          <ActionForm action={setPublishedAction.bind(null, t.game.id, false)} submitLabel="Yayından kaldır" size="sm" variant="ghost" inline confirm="Oyun sayfası ziyaretçilere kapanacak. Emin misin?" />
                        </>
                      ) : (
                        final && <ActionForm action={setPublishedAction.bind(null, t.game.id, true)} submitLabel="Yayınla" size="sm" inline confirm="Oyun herkese açık oyun sayfasında yayınlanacak. Emin misin?" />
                      )}
                    </div>
                    {t.game.submissions.length > 1 && (
                      <details>
                        <summary className="cursor-pointer text-sm font-medium text-muted hover:text-fg">Kesin sürümü değiştir</summary>
                        <ActionForm action={overrideFinalAction.bind(null, t.game.id)} submitLabel="Değiştir" size="sm" variant="secondary" className="mt-3 flex flex-wrap items-end gap-3">
                          <label className="block text-xs font-medium">Sürüm
                            <select name="submissionId" defaultValue={t.game.finalSubmissionId ?? ""} className={`${inputClass} mt-1`}>
                              {t.game.submissions.map((s) => <option key={s.id} value={s.id}>v{s.version} · {fmtDate(s.createdAt, true)}</option>)}
                            </select>
                          </label>
                          <label className="block min-w-48 flex-1 text-xs font-medium">Gerekçe<input name="reason" required maxLength={300} className={`${inputClass} mt-1`} /></label>
                        </ActionForm>
                      </details>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={<Radar className="size-7" />} title="Bu etkinlikte henüz takım yok">Takımlar oluşturulduğunda geliştirme ve teslim durumlarını buradan izlersin.</EmptyState>
      )}
    </div>
  );
}
