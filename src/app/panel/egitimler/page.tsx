import Link from "next/link";
import { CalendarDays, Clock, GraduationCap, MapPin, Plus } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { hasEventRole } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { createTrainingAction } from "@/server/actions/training";
import { sendAbsenceWarningsAction } from "@/server/actions/event-admin";
import { attendanceSummary, eventsWithRole } from "@/server/services/training";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, EmptyState, XpBar, cn } from "@/components/ui/primitives";

export const metadata = { title: "Eğitim takvimi" };
export const dynamic = "force-dynamic";

const dayFmt = new Intl.DateTimeFormat("tr-TR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Istanbul" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" });
const timeFmt = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

export default async function TrainingsPage({ searchParams }: { searchParams: Promise<{ etkinlik?: string }> }) {
  const user = await requireActiveUser("/panel/egitimler");
  const events = await eventsWithRole(user);
  if (events.length === 0) {
    return <EmptyState icon={<GraduationCap className="size-7" />} title="Henüz bir etkinliğin yok">Bir etkinliğe kabul edilip katılımını onayladığında eğitim takvimi burada görünür.</EmptyState>;
  }
  const sp = await searchParams;
  const eventId = events.find((e) => e.id === sp.etkinlik)?.id ?? events[0].id;
  const organizer = hasEventRole(user, eventId, ["ORGANIZER"]);
  const trainings = await db.training.findMany({
    where: { eventId },
    orderBy: { startsAt: "asc" },
    include: {
      instructors: { include: { user: { select: { firstName: true, lastName: true } } } },
      _count: { select: { materials: true, questions: true } },
    },
  });
  const now = new Date();
  const isParticipant = user.memberships.some((m) => m.eventId === eventId && m.role === "PARTICIPANT");
  // Organizatör herkesin, katılımcı yalnızca kendi devam durumunu görür.
  const attendance = organizer ? await attendanceSummary(eventId) : isParticipant ? await attendanceSummary(eventId, user.id) : null;
  const me = !organizer ? attendance?.rows[0] : undefined;
  const atRisk = organizer ? (attendance?.rows.filter((x) => !x.ok) ?? []) : [];
  // Takvim görünümü: eğitimler güne göre gruplanır
  const days = new Map<string, typeof trainings>();
  for (const t of trainings) {
    const k = dayKey.format(t.startsAt);
    days.set(k, [...(days.get(k) ?? []), t]);
  }

  return (
    <div className="space-y-6">
      <div>
        <p lang="en" className="pixel-label text-accent">Training grounds</p>
        <h1 className="mt-2 font-display text-3xl">Eğitim takvimi</h1>
        <p className="mt-1 text-muted">Kamp programı, materyaller ve yoklama.</p>
      </div>

      <nav aria-label="Etkinlik seçimi" className="flex flex-wrap gap-2">
        {events.map((e) => (
          <Link key={e.id} href={`/panel/egitimler?etkinlik=${e.id}`} aria-current={e.id === eventId ? "page" : undefined}
            className={cn("rounded-lg border px-3 py-2 text-sm font-medium", e.id === eventId ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
            {e.name}
          </Link>
        ))}
      </nav>

      {organizer && (
        <details className="group rounded-2xl border border-line bg-surface">
          <summary className="flex cursor-pointer items-center gap-2 p-5 font-display text-lg">
            <Plus className="size-5 text-primary transition-transform group-open:rotate-45" aria-hidden /> Yeni eğitim planla
          </summary>
          <div className="border-t border-line p-5">
            <ActionForm action={createTrainingAction.bind(null, eventId)} submitLabel="Eğitimi oluştur" pendingText="Oluşturuluyor…">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block text-sm font-medium lg:col-span-2">Başlık<input name="title" required maxLength={120} className={`${inputClass} mt-1.5`} placeholder="Unity'ye giriş" /></label>
                <label className="block text-sm font-medium">Başlangıç<input type="datetime-local" name="startsAt" required className={`${inputClass} mt-1.5`} /></label>
                <label className="block text-sm font-medium">Süre (dakika)<input type="number" name="plannedMinutes" required min={15} max={600} defaultValue={90} className={`${inputClass} mt-1.5`} /></label>
                <label className="block text-sm font-medium lg:col-span-2">Konum<input name="location" required maxLength={160} className={`${inputClass} mt-1.5`} placeholder="Mühendislik Fakültesi, Lab 2" /></label>
                <label className="block text-sm font-medium lg:col-span-2">Açıklama<input name="description" maxLength={2000} className={`${inputClass} mt-1.5`} /></label>
              </div>
            </ActionForm>
          </div>
        </details>
      )}

      {me && attendance && (
        <section className="hud-frame">
          <div className="hud p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg">Devam durumun</h2>
              <Badge tone={me.ok ? "success" : "danger"}>{me.ok ? "Koşulu karşılıyorsun" : "Devam koşulunun altındasın"}</Badge>
            </div>
            <XpBar className="mt-3" value={Math.round(me.rate)} max={100} label={`Devam oranı · gereken en az %${attendance.threshold}`} />
            <p className="mt-3 text-sm text-muted">
              {attendance.sessions} oturum · {me.present} katılım · {me.late} geç · {me.excused} mazeretli · {me.absent} devamsız
            </p>
            {!me.ok && <Alert kind="warning" className="mt-3" title="Devamsızlık uyarısı">Devam oranın %{attendance.threshold} eşiğinin altında. Katılım belgesi için kalan eğitimlere katılman gerekiyor.</Alert>}
          </div>
        </section>
      )}

      {organizer && attendance && attendance.rows.length > 0 && (
        <details className="group rounded-2xl border border-line bg-surface" open={atRisk.length > 0}>
          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-5">
            <span className="font-display text-lg">Devam durumu</span>
            <Badge tone={atRisk.length ? "danger" : "success"}>{atRisk.length ? `${atRisk.length} katılımcı eşiğin altında` : "Herkes koşulu karşılıyor"}</Badge>
          </summary>
          <div className="overflow-x-auto border-t border-line p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-2 p-4">
              <p className="max-w-xl text-sm text-muted">Koşulun altına düşen ya da bir devamsızlık daha yaparsa düşecek olan katılımcılar otomatik uyarılır (bildirim + e-posta). Aynı durum için ikinci uyarı gitmez.</p>
              <ActionForm action={sendAbsenceWarningsAction.bind(null, eventId)} submitLabel="Uyarıları şimdi gönder" variant="secondary" size="sm" inline />
            </div>
            <table className="w-full min-w-[520px] text-left text-sm">
              <caption className="sr-only">Katılımcı devam oranları (eşik %{attendance.threshold}, {attendance.sessions} oturum)</caption>
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr><th scope="col" className="pb-2">Katılımcı</th><th scope="col" className="pb-2">Oran</th><th scope="col" className="pb-2">Katıldı / geç / mazeretli / yok</th><th scope="col" className="pb-2">Durum</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {attendance.rows.map((x) => (
                  <tr key={x.id}>
                    <td className="py-2 font-medium">{x.firstName} {x.lastName}</td>
                    <td className="py-2 font-pixel text-lg">%{x.rate}</td>
                    <td className="py-2 text-muted">{x.present} / {x.late} / {x.excused} / {x.absent}</td>
                    <td className="py-2"><Badge tone={x.ok ? "success" : "danger"}>{x.ok ? "Uygun" : "Eşiğin altında"}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {trainings.length === 0 ? (
        <EmptyState icon={<CalendarDays className="size-7" />} title="Henüz planlanmış eğitim yok">
          {organizer ? "Yukarıdan ilk eğitimi planlayabilirsin." : "Program açıklandığında burada göreceksin."}
        </EmptyState>
      ) : (
        <ol className="space-y-8">
          {[...days.entries()].map(([k, list]) => (
            <li key={k}>
              <h2 className="mb-3 flex items-center gap-3 font-display text-lg">
                <span className="grid size-10 place-items-center rounded-lg bg-primary/12 font-pixel text-xl text-primary">{k.slice(8)}</span>
                {dayFmt.format(list[0].startsAt)}
              </h2>
              <ul className="space-y-3 border-l-2 border-line pl-5">
                {list.map((t) => {
                  const end = new Date(t.startsAt.getTime() + t.plannedMinutes * 60_000);
                  const live = t.startsAt <= now && now <= end;
                  return (
                    <li key={t.id}>
                      <Link href={`/panel/egitimler/${t.id}`} className="block rounded-xl border border-line bg-surface p-4 transition-colors hover:border-primary">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="font-display text-lg">{t.title}</p>
                            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
                              <span className="flex items-center gap-1.5"><Clock className="size-4 text-accent" aria-hidden /> {timeFmt.format(t.startsAt)}–{timeFmt.format(end)} · {t.plannedMinutes} dk</span>
                              <span className="flex items-center gap-1.5"><MapPin className="size-4 text-accent" aria-hidden /> {t.location}</span>
                            </p>
                          </div>
                          {live ? <Badge tone="success"><span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden /> Şu an</Badge> : end < now ? <Badge>Tamamlandı</Badge> : <Badge tone="accent">Yaklaşan</Badge>}
                        </div>
                        <p className="mt-3 text-sm text-muted">
                          {t.instructors.length ? t.instructors.map((i) => `${i.user.firstName} ${i.user.lastName}`).join(", ") : "Eğitmen atanmadı"} · {t._count.materials} materyal · {t._count.questions} soru
                        </p>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
