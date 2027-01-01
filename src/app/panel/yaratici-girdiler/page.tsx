import Link from "next/link";
import { Lightbulb } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { hasEventRole } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { saveCreativeFieldsAction } from "@/server/actions/teams";
import { toLocalInput } from "@/server/services/event-admin";
import { creativeStatus, myCreativeInputs } from "@/server/services/teams";
import { eventsWithRole } from "@/server/services/training";
import { CreativeForm } from "@/components/teams/creative-form";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, EmptyState, cn } from "@/components/ui/primitives";

export const metadata = { title: "Yaratıcı girdiler" };
export const dynamic = "force-dynamic";

const TYPE_LABEL = { CONCEPT: "Kavram", COLOR: "Renk", SENTENCE: "Cümle" } as const;

export default async function CreativePage({ searchParams }: { searchParams: Promise<{ etkinlik?: string }> }) {
  const user = await requireActiveUser("/panel/yaratici-girdiler");
  // Yalnızca katılımcı ya da organizatör olunan etkinlikler
  const relevant = new Set(user.memberships.filter((m) => m.role === "PARTICIPANT" || m.role === "ORGANIZER").map((m) => m.eventId));
  const events = (await eventsWithRole(user)).filter((e) => user.isSystemAdmin || relevant.has(e.id));
  if (events.length === 0) {
    return (
      <EmptyState icon={<Lightbulb className="size-7" />} title="Henüz yaratıcı girdi verebileceğin bir etkinlik yok">
        Bir etkinliğe kabul edilip katılımını onayladığında, oyununa ilham verecek girdilerini buradan paylaşırsın.
      </EmptyState>
    );
  }
  const sp = await searchParams;
  const eventId = events.find((e) => e.id === sp.etkinlik)?.id ?? events[0].id;
  const organizer = hasEventRole(user, eventId, ["ORGANIZER"]);
  const participant = user.memberships.some((m) => m.eventId === eventId && m.role === "PARTICIPANT");
  const event = await db.event.findUniqueOrThrow({
    where: { id: eventId },
    select: { name: true, creativeDeadline: true, teamsPublishedAt: true, creativeFields: { orderBy: { sortOrder: "asc" }, include: { _count: { select: { inputs: true } } } } },
  });
  const locked = !!event.creativeDeadline && event.creativeDeadline < new Date();
  const [mine, status] = await Promise.all([
    participant ? myCreativeInputs(user.id, eventId) : null,
    organizer ? creativeStatus(user, eventId) : null,
  ]);
  const missing = status?.rows.filter((r) => r.filled < status.total) ?? [];

  return (
    <div className="space-y-6">
      <div>
        <p lang="en" className="pixel-label text-accent">Idea forge</p>
        <h1 className="mt-2 font-display text-3xl">Yaratıcı girdiler</h1>
        <p className="mt-1 max-w-2xl text-muted">
          Her katılımcı oyunlara ilham verecek kavramlar, renkler ve bir cümle paylaşır. Takımlar oluşunca takım arkadaşlarının girdileri birleşir ve oyununuzun çıkış noktası olur.
        </p>
      </div>

      <nav aria-label="Etkinlik seçimi" className="flex flex-wrap gap-2">
        {events.map((e) => (
          <Link key={e.id} href={`/panel/yaratici-girdiler?etkinlik=${e.id}`} aria-current={e.id === eventId ? "page" : undefined}
            className={cn("rounded-lg border px-3 py-2 text-sm font-medium", e.id === eventId ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
            {e.name}
          </Link>
        ))}
      </nav>

      <p className="text-sm text-muted">
        Son tarih: <b className="text-fg">{event.creativeDeadline ? fmtDate(event.creativeDeadline, true) : "belirlenmedi"}</b>
        {event.teamsPublishedAt && <> · Takımlar {fmtDate(event.teamsPublishedAt)} tarihinde oluşturuldu.</>}
      </p>

      {participant && mine && (
        <CreativeForm
          eventId={eventId}
          locked={locked}
          fields={event.creativeFields.map(({ id, label, type }) => ({ id, label, type }))}
          initial={Object.fromEntries(mine)}
        />
      )}
      {!participant && !organizer && <Alert kind="info">Bu etkinlikte katılımcı değilsin.</Alert>}

      {organizer && status && (
        <>
          <section className="rounded-2xl border border-line bg-surface p-6" aria-labelledby="takip">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="takip" className="font-display text-xl">Eksik girdi takibi</h2>
              <Badge tone={missing.length ? "warning" : "success"}>
                {status.rows.length === 0 ? "Katılımcı yok" : missing.length ? `${missing.length} / ${status.rows.length} katılımcının eksiği var` : "Herkes tamamladı"}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-muted">Girdilerin içeriği burada gösterilmez; yalnızca kimin kaç alanı doldurduğunu görürsün.</p>
            {status.rows.length > 0 && (
              <ul className="mt-4 divide-y divide-line text-sm">
                {status.rows.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-4 py-2.5">
                    <span>
                      <b className="font-medium">{r.name}</b> <span className="text-muted">· {r.category === "PROGRAMMER" ? "Programcı" : "Tasarımcı"}</span>
                    </span>
                    <Badge tone={r.filled >= status.total ? "success" : r.filled === 0 ? "danger" : "warning"}>
                      {r.filled}/{status.total}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-line bg-surface p-6" aria-labelledby="alanlar">
            <h2 id="alanlar" className="font-display text-xl">Girdi alanları ve son tarih</h2>
            <p className="mt-1 text-sm text-muted">Kaç girdi isteneceği ve türleri etkinliğe göre ayarlanır. Girdi verilmiş bir alan silinemez ve türü değiştirilemez.</p>
            <ActionForm action={saveCreativeFieldsAction.bind(null, eventId)} submitLabel="Alanları kaydet" pendingText="Kaydediliyor…" className="mt-5">
              <label className="block max-w-xs text-sm font-medium">
                Son tarih
                <input type="datetime-local" name="deadline" defaultValue={toLocalInput(event.creativeDeadline)} className={`${inputClass} mt-1.5`} />
              </label>
              <div className="space-y-2">
                <div className="grid grid-cols-[1fr_9rem_3rem] gap-3 text-xs uppercase tracking-wider text-muted">
                  <span>Alan adı</span><span>Tür</span><span>Sil</span>
                </div>
                {[...event.creativeFields, null].map((f, i) => (
                  <div key={f?.id ?? "new"} className="grid grid-cols-[1fr_9rem_3rem] items-center gap-3">
                    <input type="hidden" name="id" value={f?.id ?? ""} />
                    <input name="label" defaultValue={f?.label ?? ""} maxLength={60} placeholder={f ? undefined : "Yeni alan ekle…"} aria-label={`Alan ${i + 1} adı`} className={inputClass} />
                    <select name="type" defaultValue={f?.type ?? "CONCEPT"} aria-label={`Alan ${i + 1} türü`} className={inputClass}>
                      {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                    {f ? (
                      <input type="checkbox" name="remove" value={f.id} disabled={f._count.inputs > 0} title={f._count.inputs > 0 ? "Girdi verilmiş, silinemez" : "Sil"} aria-label={`${f.label} alanını sil`} className="size-4 justify-self-center accent-[var(--danger)]" />
                    ) : (
                      <span />
                    )}
                  </div>
                ))}
              </div>
            </ActionForm>
          </section>
        </>
      )}
    </div>
  );
}
