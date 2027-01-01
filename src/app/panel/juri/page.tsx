import Link from "next/link";
import { ArrowRight, CheckCircle2, Gamepad2, Gavel, Hourglass, PencilLine, ShieldAlert } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { fmtDate } from "@/lib/event-phase";
import { getJurorDashboard } from "@/server/services/jury";
import { TeamBadge } from "@/components/teams/team-badge";
import { Alert, Badge, EmptyState, XpBar, cn } from "@/components/ui/primitives";

export const metadata = { title: "Jüri değerlendirmesi" };
export const dynamic = "force-dynamic";

const STATUS = {
  NONE: { label: "Bekliyor", tone: "warning", icon: Hourglass, cta: "Değerlendir" },
  DRAFT: { label: "Taslak", tone: "accent", icon: PencilLine, cta: "Taslağa devam et" },
  SUBMITTED: { label: "Onaylandı", tone: "success", icon: CheckCircle2, cta: "Görüntüle" },
} as const;

export default async function JurorPage() {
  const user = await requireActiveUser("/panel/juri");
  // Sıra: değerlendirmesi açık olanlar → henüz açılmayanlar → sonuçlanmış olanlar
  const order = (e: { finalized: boolean; blocked: string | null }) => (e.finalized ? 2 : e.blocked ? 1 : 0);
  const events = (await getJurorDashboard(user)).sort((a, b) => order(a) - order(b));

  return (
    <div className="space-y-8">
      <div>
        <p lang="en" className="pixel-label text-accent">Judge mode</p>
        <h1 className="mt-2 font-display text-3xl">Jüri değerlendirmesi</h1>
        <p className="mt-1 text-muted">Her oyunu bağımsız değerlendirirsin. Diğer jüri üyelerinin puanlarını göremezsin; onayladığın değerlendirme kilitlenir.</p>
      </div>

      {events.length === 0 && (
        <EmptyState icon={<Gavel className="size-7" />} title="Jüri görevin yok">Bir etkinliğe jüri üyesi olarak atandığında değerlendireceğin oyunlar burada listelenir.</EmptyState>
      )}

      {events.map((e) => (
        <section key={e.id} aria-labelledby={`e-${e.id}`} className="space-y-4">
          <div className="hud-frame">
            <div className="hud grid gap-5 p-6 sm:grid-cols-[1fr_260px] sm:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h2 id={`e-${e.id}`} className="font-display text-2xl">{e.name}</h2>
                  {e.finalized ? <Badge tone="success">Sonuçlar kesinleşti</Badge> : e.blocked ? <Badge>Henüz açılmadı</Badge> : <Badge tone="primary">Değerlendirme açık</Badge>}
                </div>
                <p className="mt-2 text-sm text-muted">
                  Teslim bitişi: <b className="text-fg">{fmtDate(e.jamEnd, true)}</b>
                  {e.resultsAt && <> · Sonuç açıklama: <b className="text-fg">{fmtDate(e.resultsAt, true)}</b></>}
                </p>
              </div>
              <XpBar value={e.done} max={e.total} label="Onaylanan değerlendirme" />
            </div>
          </div>

          {e.blocked && !e.finalized && <Alert kind="info" title={e.blocked} />}
          {!e.hasCriteria && <Alert kind="warning" title="Bu etkinlik için jüri kriterleri henüz tanımlanmadı.">Organizatör kriterleri belirleyince puanlamaya başlayabilirsin.</Alert>}

          {e.games.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line-strong px-4 py-3 text-sm text-muted">Henüz teslim edilmiş oyun yok. Takımlar teslim ettikçe burada listelenir.</p>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2">
              {e.games.map((g) => {
                const s = STATUS[g.status];
                const Icon = s.icon;
                return (
                  <li key={g.id} className={cn("flex gap-4 rounded-2xl border bg-surface p-4", g.status === "SUBMITTED" ? "border-success/40" : "border-line")}>
                    <div className="bg-grid relative grid aspect-[4/3] w-28 shrink-0 place-items-center self-start overflow-hidden rounded-lg border border-line bg-surface-2">
                      {g.coverFileId ? (
                        // Yayınlanmamış oyunun görseli yetki kontrollü adresten gelir; next/image önbelleğine alınmaz.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/api/media/${g.coverFileId}`} alt="" className="absolute inset-0 size-full object-cover" />
                      ) : (
                        <Gamepad2 className="size-8 text-primary" aria-hidden />
                      )}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="min-w-0 truncate font-display text-lg">{g.title}</h3>
                        {g.conflict ? <Badge tone="danger"><ShieldAlert className="size-3" aria-hidden /> Kendi takımın</Badge> : <Badge tone={s.tone}><Icon className="size-3" aria-hidden /> {s.label}</Badge>}
                      </div>
                      <p className="mt-1 flex items-center gap-2 text-sm text-muted"><TeamBadge name={g.teamName} logoUrl={g.teamLogo} small /> <span className="truncate">{g.teamName}</span></p>
                      <p className="mt-1 text-xs text-muted">
                        {[g.genre, g.engine, g.version ? `v${g.version}` : null, g.playable ? "tarayıcıda oynanır" : null].filter(Boolean).join(" · ")}
                      </p>
                      <div className="mt-auto pt-3">
                        {g.conflict ? (
                          <p className="text-xs text-muted">Çıkar çatışması: bu oyunu değerlendiremezsin.</p>
                        ) : (
                          <Link href={`/panel/juri/${g.id}`} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
                            {e.blocked && g.status !== "SUBMITTED" ? "Oyunu incele" : s.cta} <ArrowRight className="size-4" aria-hidden />
                          </Link>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
