import Link from "next/link";
import { AlarmClock, CalendarClock, Globe, Mail, Megaphone, PenSquare, Pin, Play, Plus } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { REMINDER_META, announcementState, audienceText } from "@/lib/notify-rules";
import { deleteAnnouncementAction, markReadAction, runEventJobsAction, saveReminderSettingsAction } from "@/server/actions/notify";
import { listForOrganizer, listForViewer } from "@/server/services/announcements";
import { toLocalInput } from "@/server/services/event-admin";
import { getReminderSettings } from "@/server/services/reminders";
import { AnnouncementForm } from "@/components/notify/announcement-form";
import { ScrollTo } from "@/components/notify/scroll-to";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Badge, EmptyState, XpBar, cn } from "@/components/ui/primitives";

export const metadata = { title: "Duyurular" };
export const dynamic = "force-dynamic";

const STATE = { draft: ["Taslak", "neutral"], scheduled: ["Planlandı", "accent"], published: ["Yayında", "success"] } as const;

export default async function AnnouncementsPage({ searchParams }: { searchParams: Promise<{ etkinlik?: string; d?: string }> }) {
  const user = await requireUser("/panel/duyurular");
  const now = new Date();
  const allowed = organizedEventIds(user);
  const [inbox, events] = await Promise.all([
    listForViewer(user, now),
    allowed === "ALL" || allowed.length
      ? db.event.findMany({ where: allowed === "ALL" ? {} : { id: { in: allowed } }, select: { id: true, name: true }, orderBy: { applicationStart: "desc" } })
      : [],
  ]);
  const sp = await searchParams;
  const eventId = events.find((e) => e.id === sp.etkinlik)?.id ?? events[0]?.id;
  const focus = inbox.find((a) => a.id === sp.d)?.id; // bildirimden gelinen duyuru
  const [managed, reminders] = eventId ? await Promise.all([listForOrganizer(user, eventId), getReminderSettings(eventId)]) : [[], []];

  return (
    <div className="space-y-10">
      {focus && <ScrollTo id={`d-${focus}`} />}
      <div>
        <p lang="en" className="pixel-label text-accent">Broadcast</p>
        <h1 className="mt-2 font-display text-3xl">Duyurular</h1>
        <p className="mt-1 text-muted">Etkinliklerinle ilgili, sana hitap eden duyurular.{events.length > 0 && " Organizatör olduğun etkinlikler için duyuru yayınlayabilir ve hatırlatmaları ayarlayabilirsin."}</p>
      </div>

      {/* ───────── Gelen duyurular ───────── */}
      <section aria-labelledby="gelen" className="space-y-4">
        <h2 id="gelen" className="flex items-center gap-2 font-display text-xl"><Megaphone className="size-5 text-primary" aria-hidden /> Sana gelen duyurular</h2>
        {inbox.length === 0 ? (
          <EmptyState icon={<Megaphone className="size-7" />} title="Henüz duyuru yok">Bir etkinliğe başvurduğunda ya da ekibine katıldığında o etkinliğin duyuruları burada görünür.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {inbox.map((a) => (
              <li key={a.id} id={`d-${a.id}`} className={cn("scroll-mt-24 rounded-2xl border p-5 target:ring-2 target:ring-primary", a.id === focus && "ring-2 ring-primary", a.unread ? "border-primary/40 bg-primary/5" : "border-line bg-surface")}>
                <div className="flex flex-wrap items-center gap-2">
                  {a.pinned && <Pin className="size-4 text-warning" aria-label="Sabitlendi" />}
                  <h3 className="font-display text-lg">{a.title}</h3>
                  {a.unread && <Badge tone="primary">Yeni</Badge>}
                </div>
                <p className="mt-1 text-xs text-muted">
                  <Link href={`/etkinlikler/${a.event.slug}`} className="font-medium hover:text-primary">{a.event.name}</Link> · {fmtDate(a.publishAt, true)} · {a.author.firstName} {a.author.lastName} · {audienceText(a.audience)}
                </p>
                <p className="mt-3 whitespace-pre-wrap leading-relaxed">{a.body}</p>
                {a.unread && a.notificationId && <div className="mt-3"><ActionForm action={markReadAction.bind(null, a.notificationId)} submitLabel="Okundu işaretle" variant="ghost" size="sm" inline /></div>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ───────── Organizatör: yönetim ───────── */}
      {eventId && (
        <section aria-labelledby="yonetim" className="space-y-5 border-t border-line pt-8">
          <h2 id="yonetim" className="flex items-center gap-2 font-display text-xl"><PenSquare className="size-5 text-primary" aria-hidden /> Duyuru yönetimi</h2>
          <nav aria-label="Etkinlik seçimi" className="flex flex-wrap gap-2">
            {events.map((e) => (
              <Link key={e.id} href={`/panel/duyurular?etkinlik=${e.id}#yonetim`} aria-current={e.id === eventId ? "page" : undefined}
                className={cn("rounded-lg border px-3 py-2 text-sm font-medium", e.id === eventId ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
                {e.name}
              </Link>
            ))}
          </nav>

          <div className="hud-frame">
            <div className="hud p-6">
              <h3 className="mb-4 flex items-center gap-2 font-display text-lg"><Plus className="size-5 text-primary" aria-hidden /> Yeni duyuru</h3>
              <AnnouncementForm eventId={eventId} />
            </div>
          </div>

          {managed.length === 0 ? (
            <p className="text-sm text-muted">Bu etkinlik için henüz duyuru yok.</p>
          ) : (
            <ul className="space-y-3">
              {managed.map((a) => {
                const state = announcementState(a, now);
                return (
                  <li key={a.id} className="rounded-2xl border border-line bg-surface p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="min-w-0 flex-1 truncate font-display text-lg">{a.title}</h3>
                      <Badge tone={STATE[state][1]}>{STATE[state][0]}</Badge>
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                      <span>{audienceText(a.audience)}</span>
                      {state === "scheduled" && <span className="inline-flex items-center gap-1 text-accent"><CalendarClock className="size-3.5" aria-hidden /> {fmtDate(a.publishAt, true)}</span>}
                      {state === "published" && <span>{fmtDate(a.publishAt, true)}</span>}
                      {a.sendEmail && <span className="inline-flex items-center gap-1"><Mail className="size-3.5" aria-hidden /> e-posta</span>}
                      {a.isPublic && <span className="inline-flex items-center gap-1"><Globe className="size-3.5" aria-hidden /> herkese açık</span>}
                      {a.pinned && <span className="inline-flex items-center gap-1"><Pin className="size-3.5" aria-hidden /> sabit</span>}
                    </p>
                    <p className="mt-3 line-clamp-3 whitespace-pre-wrap text-sm text-muted">{a.body}</p>
                    {a.dispatchedAt ? (
                      <XpBar className="mt-4 max-w-sm" value={a.read} max={a.recipients} label="Okunma durumu" />
                    ) : state === "published" ? (
                      <p className="mt-3 text-xs text-warning">Yayın zamanı geldi; bildirimler bir dakika içinde dağıtılacak.</p>
                    ) : null}
                    <div className="mt-4 flex flex-wrap items-start gap-3">
                      <details className="min-w-0 flex-1">
                        <summary className="cursor-pointer text-sm font-semibold text-primary">Düzenle</summary>
                        <div className="mt-4 rounded-xl border border-line p-4">
                          <AnnouncementForm
                            key={a.updatedAt.getTime()}
                            eventId={eventId}
                            locked={!!a.dispatchedAt}
                            initial={{ id: a.id, title: a.title, body: a.body, audience: a.audience, isPublic: a.isPublic, sendEmail: a.sendEmail, pinned: a.pinned, publishAtLocal: state === "scheduled" ? toLocalInput(a.publishAt) : "" }}
                          />
                        </div>
                      </details>
                      <ActionForm action={deleteAnnouncementAction.bind(null, a.id)} submitLabel="Sil" variant="ghost" size="sm" inline confirm="Duyuru ve ona bağlı bildirimler silinecek. Emin misin?" />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* ───────── Otomatik hatırlatmalar ───────── */}
          <details className="rounded-2xl border border-line bg-surface" id="hatirlatmalar">
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-5">
              <span className="flex items-center gap-2 font-display text-lg"><AlarmClock className="size-5 text-primary" aria-hidden /> Otomatik hatırlatmalar</span>
              <span className="text-sm text-muted">{reminders.filter((r) => r.enabled).length} / {reminders.length} açık</span>
            </summary>
            <div className="space-y-4 border-t border-line p-5">
              <p className="text-sm text-muted">Hatırlatmalar hedef zamandan belirlediğin süre önce, ilgili kişilere uygulama içi bildirim (ve seçiliyse e-posta) olarak bir kez gönderilir. Tarih değişirse yeni tarih için yeniden gönderilir.</p>
              <ActionForm action={saveReminderSettingsAction.bind(null, eventId)} submitLabel="Hatırlatma ayarlarını kaydet" size="sm" variant="secondary">
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {reminders.map((r) => (
                    <li key={r.kind} className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                      <label className="flex items-start gap-3">
                        <input type="checkbox" name={`enabled_${r.kind}`} defaultChecked={r.enabled} className="mt-1 size-4 accent-[var(--primary)]" />
                        <span><span className="block text-sm font-semibold">{REMINDER_META[r.kind].label}</span><span className="block text-xs text-muted">{REMINDER_META[r.kind].description}</span></span>
                      </label>
                      <label className="flex items-center gap-2 text-sm">
                        <input type="number" name={`hours_${r.kind}`} defaultValue={r.hoursBefore} min={1} max={336} aria-label={`${REMINDER_META[r.kind].label}: kaç saat önce`} className={`${inputClass} w-20`} />
                        <span className="whitespace-nowrap text-muted">saat önce</span>
                      </label>
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={`email_${r.kind}`} defaultChecked={r.sendEmail} className="size-4 accent-[var(--primary)]" /> e-posta</label>
                    </li>
                  ))}
                </ul>
              </ActionForm>
              <div className="rounded-xl border border-line bg-surface-2/50 p-4">
                <p className="text-sm text-muted">Planlı duyurular ve hatırlatmalar arka planda dakikada bir denetlenir. Beklemeden şimdi denetlemek için:</p>
                <ActionForm action={runEventJobsAction.bind(null, eventId)} submitLabel={<><Play className="size-4" aria-hidden /> Şimdi çalıştır</>} size="sm" variant="secondary" className="mt-3" />
              </div>
            </div>
          </details>
        </section>
      )}
    </div>
  );
}
