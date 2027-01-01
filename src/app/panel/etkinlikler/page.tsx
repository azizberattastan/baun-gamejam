import Link from "next/link";
import { CalendarPlus, Settings2 } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { currentPhase, PHASE_META } from "@/lib/event-phase";
import { createEventAction } from "@/server/actions/event-admin";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Badge, EmptyState } from "@/components/ui/primitives";
import { EventScope } from "@/components/events/event-ui";

export const metadata = { title: "Etkinlik yönetimi" };
export const dynamic = "force-dynamic";

const STATUS = { DRAFT: ["Taslak", "warning"], PUBLISHED: ["Yayında", "success"], ARCHIVED: ["Arşiv", "neutral"] } as const;

export default async function EventAdminList() {
  const user = await requireActiveUser("/panel/etkinlikler");
  const allowed = organizedEventIds(user);
  if (allowed !== "ALL" && allowed.length === 0) {
    return <EmptyState icon={<Settings2 className="size-7" />} title="Bu sayfaya erişimin yok">Etkinlikleri yalnızca organizatörler yönetebilir.</EmptyState>;
  }
  const events = await db.event.findMany({
    where: allowed === "ALL" ? {} : { id: { in: allowed } },
    orderBy: [{ year: "desc" }, { applicationStart: "desc" }],
    include: { activeTheme: true, _count: { select: { applications: true, members: true } } },
  });

  return (
    <div className="space-y-8">
      <div>
        <p lang="en" className="pixel-label text-accent">Level editor</p>
        <h1 className="mt-2 font-display text-3xl">Etkinlik yönetimi</h1>
        <p className="mt-1 text-muted">Etkinlik oluştur, tarihleri, kontenjanı, görsel temayı ve değerlendirme kurallarını ayarla.</p>
      </div>

      <section className="hud-frame">
        <div className="hud p-6">
          <h2 className="mb-4 flex items-center gap-2 font-display text-lg">
            <CalendarPlus className="size-5 text-primary" aria-hidden /> Yeni etkinlik
          </h2>
          <ActionForm action={createEventAction} submitLabel="Taslak oluştur" pendingText="Oluşturuluyor…" className="grid items-end gap-4 md:grid-cols-[2fr_1fr_2fr_auto]">
            <label className="block text-sm font-medium">
              Etkinlik adı
              <input name="name" required maxLength={100} className={`${inputClass} mt-1.5`} placeholder="BAÜN Game Jam 2028" />
            </label>
            <label className="block text-sm font-medium">
              Yıl
              <input name="year" type="number" required defaultValue={new Date().getFullYear() + 1} className={`${inputClass} mt-1.5`} />
            </label>
            <label className="block text-sm font-medium">
              Ayarları kopyala
              <select name="copyFromId" className={`${inputClass} mt-1.5`} defaultValue="">
                <option value="">Kopyalama (boş başla)</option>
                {events.map((e) => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </select>
            </label>
          </ActionForm>
          <p className="mt-3 text-xs text-muted">Kopyalanınca kontenjan, kriterler, form alanları, SSS, sponsorlar ve tema aktarılır; tarihler ve başvurular aktarılmaz.</p>
        </div>
      </section>

      <ul className="grid gap-4 md:grid-cols-2">
        {events.map((e) => (
          <li key={e.id}>
            <EventScope theme={e.activeTheme}>
              <Link href={`/panel/etkinlikler/${e.id}`} className="block rounded-2xl border border-line bg-surface p-5 transition-colors hover:border-primary">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="pixel-label text-muted">{e.year} sezonu</p>
                    <p className="mt-1 font-display text-lg">{e.name}</p>
                  </div>
                  <Badge tone={STATUS[e.status][1]}>{STATUS[e.status][0]}</Badge>
                </div>
                <p className="mt-3 text-sm text-muted">
                  {PHASE_META[currentPhase(e)].label} · {e._count.applications} başvuru · {e._count.members} ekip üyesi
                </p>
                <div className="mt-4 flex gap-1.5" aria-hidden>
                  <span className="h-2 flex-1 rounded-full bg-primary" />
                  <span className="h-2 w-10 rounded-full bg-accent" />
                </div>
              </Link>
            </EventScope>
          </li>
        ))}
      </ul>
    </div>
  );
}
