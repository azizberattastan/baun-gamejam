import Link from "next/link";
import { AlertTriangle, ArrowRight, Check, ChevronRight, Gamepad2, Lock, Pencil, Sparkles, Swords, Target, Zap } from "lucide-react";
import { STATUS_META } from "@/lib/status";
import { requireActiveUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { listMyApplications } from "@/server/services/applications";
import { expireInvitations } from "@/server/services/selection";
import { getQuestLog, getTodos } from "@/server/services/dashboard";
import { respondInvitationAction } from "@/server/actions/selection";
import { ActionForm } from "@/components/ui/action-form";
import { Alert, Badge, ButtonLink, EmptyState, cn } from "@/components/ui/primitives";
import { ResendVerification } from "@/components/application/resend-verification";
import { EventScope } from "@/components/events/event-ui";

export const metadata = { title: "Panel" };
export const dynamic = "force-dynamic";


export default async function PanelHome() {
  const user = await requireActiveUser("/panel");
  await expireInvitations(); // süresi dolan davetler burada da kapanır
  const [apps, log, todos] = await Promise.all([listMyApplications(user.id), getQuestLog(user), getTodos(user)]);
  const lv = log.summary;
  const orgIds = organizedEventIds(user);
  const orgEvents =
    orgIds === "ALL" || orgIds.length
      ? await db.event.findMany({
          where: orgIds === "ALL" ? {} : { id: { in: orgIds } },
          orderBy: { applicationStart: "desc" },
          select: {
            id: true, slug: true, name: true, status: true, quotaProgrammer: true, quotaDesigner: true, activeTheme: true,
            _count: { select: { applications: true } },
          },
        })
      : [];
  const byCat = orgEvents.length
    ? await db.application.groupBy({ by: ["eventId", "category"], where: { eventId: { in: orgEvents.map((e) => e.id) } }, _count: true })
    : [];
  const count = (eventId: string, cat: "PROGRAMMER" | "DESIGNER") => byCat.find((r) => r.eventId === eventId && r.category === cat)?._count ?? 0;

  return (
    <div className="space-y-10">
      {/* ───────── Oyuncu kartı: seviye ve XP, tamamlanan gerçek adımlardan hesaplanır ───────── */}
      <section aria-labelledby="oyuncu" className="hud-frame dark:drop-shadow-[0_0_28px_color-mix(in_oklab,var(--primary)_28%,transparent)]">
        <div className="hud relative overflow-hidden p-6 sm:p-8">
          <div className="bg-grid hero-glow absolute inset-0 opacity-70" aria-hidden />
          <div className="relative grid gap-6 lg:grid-cols-[auto_1fr_auto] lg:items-center">
            <div className="flex items-center gap-5">
              <div className="relative grid size-20 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-accent font-pixel text-4xl text-white shadow-[var(--glow)]" aria-hidden>
                {user.firstName[0]}{user.lastName[0]}
                <span className="absolute -bottom-2 -right-2 rounded-md border border-line bg-bg-elev px-1.5 py-0.5 font-pixel text-sm text-accent">LV{lv.level}</span>
              </div>
              <div>
                <p lang="en" className="pixel-label text-accent">Player hub</p>
                <h1 id="oyuncu" className="mt-1 font-display text-2xl font-bold sm:text-3xl">Merhaba, {user.firstName}!</h1>
                <p className="mt-1 text-sm text-muted">Seviye {lv.level} · <span className="font-semibold text-fg">{lv.title}</span></p>
              </div>
            </div>
            <div className="min-w-0">
              <div className="mb-1.5 flex items-baseline justify-between text-xs text-muted">
                <span>Sonraki seviyeye {lv.need - lv.into} XP</span>
                <span className="font-pixel text-base text-fg">{lv.earned} XP</span>
              </div>
              <div className="h-3 overflow-hidden rounded-sm border border-line-strong bg-bg-elev" role="progressbar" aria-valuemin={0} aria-valuemax={lv.need} aria-valuenow={lv.into} aria-label={`Seviye ilerlemesi: ${lv.into} / ${lv.need} XP`}>
                <div className="xp-fill h-full" style={{ width: `${(lv.into / lv.need) * 100}%` }} />
              </div>
              <p className="mt-2 text-xs text-muted">{lv.done} / {lv.count} görev tamamlandı</p>
            </div>
            {lv.next && (
              <div className="rounded-xl border border-line bg-surface/80 p-4 backdrop-blur lg:max-w-64">
                <p className="pixel-label flex items-center gap-1.5 text-warning"><Target className="size-3.5" aria-hidden /> Sıradaki görev</p>
                <p className="mt-1.5 font-semibold leading-snug">{lv.next.title}</p>
                {lv.next.href && (
                  <Link href={lv.next.href} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">Göreve git <ArrowRight className="size-4" aria-hidden /></Link>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ───────── Bekleyen işler (rolüne göre) ───────── */}
      {todos.length > 0 && (
        <section aria-labelledby="isler">
          <h2 id="isler" className="mb-4 flex items-center gap-2 font-display text-xl font-semibold"><Zap className="size-5 text-warning" aria-hidden /> Seni bekleyen işler</h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {todos.map((t) => (
              <li key={t.key}>
                <Link href={t.href} className={cn("group flex items-center gap-4 rounded-xl border bg-surface p-4 transition-colors hover:border-primary", t.tone === "danger" ? "border-danger/45" : t.tone === "warning" ? "border-warning/40" : "border-line")}>
                  <span className={cn("grid size-11 shrink-0 place-items-center rounded-lg font-pixel text-2xl", t.tone === "danger" ? "bg-danger/12 text-danger" : t.tone === "warning" ? "bg-warning/12 text-warning" : "bg-primary/12 text-primary")}>{t.count}</span>
                  <span className="min-w-0 flex-1 text-sm font-medium leading-snug">
                    {t.tone === "danger" && <AlertTriangle className="mr-1 inline size-3.5 text-danger" aria-label="Öncelikli" />}
                    {t.label}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-1" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ───────── Görev günlüğü ───────── */}
      <section aria-labelledby="gorevler">
        <h2 id="gorevler" className="mb-4 flex items-center gap-2 font-display text-xl font-semibold"><Swords className="size-5 text-primary" aria-hidden /> Görev günlüğü</h2>
        <ol className="grid gap-3 md:grid-cols-2">
          {log.quests.map((q) => {
            const inner = (
              <>
                <span className={cn("grid size-10 shrink-0 place-items-center rounded-lg border", q.done ? "border-success/50 bg-success/12 text-success" : q.urgent ? "border-warning/50 bg-warning/12 text-warning" : "border-line bg-surface-2 text-muted")}>
                  {q.done ? <Check className="size-5" aria-label="Tamamlandı" /> : q.href ? <Sparkles className="size-5" aria-label="Açık görev" /> : <Lock className="size-4" aria-label="Henüz açılmadı" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block font-medium leading-snug", q.done && "text-muted line-through decoration-success/60")}>{q.title}</span>
                  {q.detail && <span className="mt-0.5 block text-xs text-muted">{q.detail}</span>}
                  {!q.done && q.progress !== undefined && q.progress > 0 && (
                    <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, q.progress * 100)}%` }} /></span>
                  )}
                </span>
                <span className={cn("shrink-0 font-pixel text-base", q.done ? "text-success" : "text-muted")}>+{q.xp} XP</span>
              </>
            );
            const cls = cn("flex items-center gap-4 rounded-xl border bg-surface p-4", q.done ? "border-line" : q.urgent ? "border-warning/50" : "border-line");
            return <li key={q.key}>{q.href && !q.done ? <Link href={q.href} className={cn(cls, "transition-colors hover:border-primary")}>{inner}</Link> : <div className={cls}>{inner}</div>}</li>;
          })}
        </ol>
      </section>

      {!user.emailVerifiedAt && (
        <Alert kind="warning" title="E-posta adresin doğrulanmadı">
          <span className="block">Başvuru yapabilmek için {user.email} adresine gönderilen bağlantıyla hesabını doğrula.</span>
          <span className="mt-3 block">
            <ResendVerification />
          </span>
        </Alert>
      )}

      {/* ───────── Başvurularım (ekip üyelerinde, başvurusu yoksa gösterilmez) ───────── */}
      <section aria-labelledby="basvurularim" hidden={apps.length === 0 && (user.isSystemAdmin || user.memberships.some((m) => m.role !== "PARTICIPANT"))}>
        <h2 id="basvurularim" className="mb-4 font-display text-xl font-semibold">Başvurularım</h2>
        {apps.length ? (
          <ul className="space-y-4">
            {apps.map((a) => {
              const meta = STATUS_META[a.status];
              const canEdit = ["SUBMITTED", "UNDER_REVIEW"].includes(a.status) && a.event.applicationEnd > new Date();
              return (
                <li key={a.id}>
                  <EventScope theme={a.event.activeTheme ? { primaryColor: a.event.activeTheme.primaryColor, accentColor: "#22d3ee" } : null}>
                    <div className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <Link href={`/etkinlikler/${a.event.slug}`} className="font-display text-lg font-semibold hover:text-primary">
                            {a.event.name}
                          </Link>
                          <p className="mt-1 text-sm text-muted">
                            {a.category === "PROGRAMMER" ? "Programcı" : "Tasarımcı"} · Gönderim: {fmtDate(a.createdAt, true)}
                          </p>
                        </div>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </div>
                      {/* Durum takibi */}
                      <ol className="mt-6 grid grid-cols-3 gap-2" aria-label="Başvuru durumu">
                        {["Gönderildi", "Değerlendirme", "Sonuç"].map((s, i) => (
                          <li key={s} className="space-y-2">
                            <div className={cn("h-1.5 rounded-full", i < meta.step ? "bg-primary" : "bg-surface-2")} />
                            <p className={cn("text-xs", i < meta.step ? "font-semibold text-fg" : "text-muted")}>{s}</p>
                          </li>
                        ))}
                      </ol>
                      {a.status === "ACCEPTED" && (
                        <div className="mt-5 rounded-xl border border-success/40 bg-success/8 p-4">
                          <p lang="en" className="pixel-label text-success">Quest invite</p>
                          <p className="mt-1 font-display text-lg">Tebrikler, kabul edildin!</p>
                          <p className="mt-1 text-sm text-muted">
                            Yerini kesinleştirmek için <b className="text-fg">{fmtDate(a.confirmDeadline, true)}</b> tarihine kadar katılımını onayla. Süre dolarsa yerin yedek adaya geçer.
                          </p>
                          <div className="mt-4 flex flex-wrap gap-3">
                            <ActionForm action={respondInvitationAction.bind(null, a.id, true)} submitLabel="Katılımımı onayla" pendingText="Onaylanıyor…" inline />
                            <ActionForm
                              action={respondInvitationAction.bind(null, a.id, false)}
                              submitLabel="Katılamayacağım"
                              variant="ghost"
                              confirm="Daveti reddedersen yerin yedek adaya verilir ve bu işlem geri alınamaz. Emin misin?"
                              inline
                            />
                          </div>
                        </div>
                      )}
                      {canEdit && (
                        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                          <p className="text-sm text-muted">Son güncelleme: {fmtDate(a.event.applicationEnd, true)}</p>
                          <ButtonLink href={`/etkinlikler/${a.event.slug}/basvuru`} variant="secondary" size="sm">
                            <Pencil className="size-3.5" /> Düzenle
                          </ButtonLink>
                        </div>
                      )}
                    </div>
                  </EventScope>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={<Gamepad2 className="size-7" />}
            title="Henüz başvurun yok"
            action={<ButtonLink href="/etkinlikler">Açık etkinliklere bak</ButtonLink>}
          >
            Başvurusu açık bir etkinlik seçip ilk görevine başla.
          </EmptyState>
        )}
      </section>

      {/* ───────── Organizatör özeti ───────── */}
      {orgEvents.length > 0 && (
        <section aria-labelledby="organizator">
          <div className="mb-4 flex items-center justify-between">
            <h2 id="organizator" className="font-display text-xl font-semibold">Organize ettiğin etkinlikler</h2>
            <Link href="/panel/basvurular" className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
              Tüm başvurular <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {orgEvents.map((e) => (
              <EventScope key={e.id} theme={e.activeTheme}>
                <Link href={`/panel/basvurular?etkinlik=${e.id}`} className="block rounded-2xl border border-line bg-surface p-5 transition-colors hover:border-primary">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-display font-semibold">{e.name}</p>
                    <Badge tone={e.status === "PUBLISHED" ? "success" : "neutral"}>
                      {e.status === "PUBLISHED" ? "Yayında" : e.status === "DRAFT" ? "Taslak" : "Arşiv"}
                    </Badge>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                    <Mini label="Toplam" value={e._count.applications} />
                    <Mini label={`Programcı /${e.quotaProgrammer}`} value={count(e.id, "PROGRAMMER")} />
                    <Mini label={`Tasarımcı /${e.quotaDesigner}`} value={count(e.id, "DESIGNER")} />
                  </div>
                </Link>
              </EventScope>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Mini({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-surface-2 px-2 py-3">
      <p className="font-pixel text-xl text-primary">{value}</p>
      <p className="mt-1 text-[0.7rem] text-muted">{label}</p>
    </div>
  );
}
