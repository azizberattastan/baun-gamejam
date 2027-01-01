import Link from "next/link";
import { Download, ListOrdered, Trophy, UserPlus } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { STATUS_META } from "@/lib/status";
import { getSelectionBoard } from "@/server/services/selection";
import { applySuggestionsAction, inviteReserveAction } from "@/server/actions/selection";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, EmptyState, XpBar, buttonClass, cn } from "@/components/ui/primitives";

export const metadata = { title: "Aday seçimi" };
export const dynamic = "force-dynamic";

export default async function SelectionPage({ searchParams }: { searchParams: Promise<{ etkinlik?: string }> }) {
  const user = await requireActiveUser("/panel/secim");
  const allowed = organizedEventIds(user);
  const events = await db.event.findMany({
    where: allowed === "ALL" ? {} : { id: { in: allowed } },
    select: { id: true, name: true },
    orderBy: { applicationStart: "desc" },
  });
  if (events.length === 0) {
    return <EmptyState icon={<ListOrdered className="size-7" />} title="Bu sayfaya erişimin yok">Aday seçimini yalnızca etkinlik organizatörleri yapabilir.</EmptyState>;
  }
  const sp = await searchParams;
  const eventId = events.find((e) => e.id === sp.etkinlik)?.id ?? events[0].id;
  const { event, boards } = await getSelectionBoard(user, eventId);
  const pendingSuggestions = boards.flatMap((b) => b.rows).filter((r) => ["SUBMITTED", "UNDER_REVIEW"].includes(r.status) && r.suggestion).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p lang="en" className="pixel-label text-accent">Draft pick</p>
          <h1 className="mt-2 font-display text-3xl">Aday seçimi</h1>
          <p className="mt-1 text-muted">Puan sıralaması, asil/yedek önerileri ve kontenjan durumu.</p>
        </div>
        <a href={`/api/export/applications?etkinlik=${eventId}`} className={buttonClass("secondary", "sm")}>
          <Download className="size-4" aria-hidden /> CSV dışa aktar
        </a>
      </div>

      <nav aria-label="Etkinlik seçimi" className="flex flex-wrap gap-2">
        {events.map((e) => (
          <Link
            key={e.id}
            href={`/panel/secim?etkinlik=${e.id}`}
            aria-current={e.id === eventId ? "page" : undefined}
            className={cn("rounded-lg border px-3 py-2 text-sm font-medium", e.id === eventId ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}
          >
            {e.name}
          </Link>
        ))}
      </nav>

      <section className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-xl text-sm text-muted">
            <p className="font-semibold text-fg">Sıralama nasıl hesaplanıyor?</p>
            Kriter puanlarının organizatör ortalaması ağırlıklarla 100 üzerinden toplanır. Öncelikli sınıflara ({event.priorityClassYears.join(". ve ")}. sınıf) +
            {Number(event.priorityClassBonus)}, önceki yıllarda reddedilenlere +{Number(event.priorityRejectedBonus)} puan eklenir. Eşitlikte not ortalaması, sonra erken başvuru öne geçer.
          </div>
          <ActionForm
            action={applySuggestionsAction.bind(null, eventId)}
            submitLabel={<><Trophy className="size-4" aria-hidden /> Önerileri uygula ({pendingSuggestions})</>}
            confirm={`${pendingSuggestions} aday için öneriler uygulanacak ve sonuç e-postaları gönderilecek. Emin misin?`}
            pendingText="Uygulanıyor…"
            inline
          />
        </div>
      </section>

      {boards.map((b) => (
        <section key={b.category} aria-labelledby={`b-${b.category}`} className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-56">
              <h2 id={`b-${b.category}`} className="font-display text-xl">{b.category === "PROGRAMMER" ? "Programcılar" : "Tasarımcılar"}</h2>
              <XpBar className="mt-2" value={b.seated} max={b.quota} label="Dolu kontenjan" />
            </div>
            {b.free > 0 && b.rows.some((r) => r.status === "WAITLISTED") && (
              <ActionForm
                action={inviteReserveAction.bind(null, eventId, b.category)}
                submitLabel={<><UserPlus className="size-4" aria-hidden /> Sıradaki yedeği davet et</>}
                variant="secondary"
                size="sm"
                confirm="Yedek listedeki en yüksek puanlı aday davet edilecek. Emin misin?"
                inline
              />
            )}
          </div>

          {b.rows.length ? (
            <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
              <table className="w-full min-w-[760px] text-left text-sm">
                <caption className="sr-only">{b.category === "PROGRAMMER" ? "Programcı" : "Tasarımcı"} sıralaması</caption>
                <thead className="border-b border-line bg-surface-2/60 text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th scope="col" className="px-4 py-3">#</th>
                    <th scope="col" className="px-4 py-3">Aday</th>
                    <th scope="col" className="px-4 py-3">Puan</th>
                    <th scope="col" className="px-4 py-3">Öneri</th>
                    <th scope="col" className="px-4 py-3">Durum</th>
                    <th scope="col" className="px-4 py-3"><span className="sr-only">İşlem</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {b.rows.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-2/40">
                      <td className="px-4 py-3 font-pixel text-lg text-muted">{r.rank}</td>
                      <td className="px-4 py-3">
                        <p className="font-semibold">{r.fullName}</p>
                        <p className="text-xs text-muted">
                          {r.department} · {r.classYear}. sınıf · GNO {r.gpa.toFixed(2)}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {r.priorityClass && <Badge tone="accent">Öncelikli sınıf</Badge>}
                          {r.previousRejections > 0 && <Badge tone="primary">Önceki ret</Badge>}
                          {r.manualOverride && <Badge tone="warning">Manuel</Badge>}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-pixel text-xl">{r.total?.toFixed(2) ?? "—"}</p>
                        <p className="text-xs text-muted">{r.reviewers} puanlayan</p>
                      </td>
                      <td className="px-4 py-3">
                        {["SUBMITTED", "UNDER_REVIEW", "WAITLISTED"].includes(r.status) && r.suggestion ? (
                          <Badge tone={r.suggestion === "PRIMARY" ? "success" : "warning"}>{r.suggestion === "PRIMARY" ? "Asil" : "Yedek"}</Badge>
                        ) : (
                          <span className="text-xs text-muted">{r.total === null && ["SUBMITTED", "UNDER_REVIEW"].includes(r.status) ? "Puan bekliyor" : "—"}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={STATUS_META[r.status].tone}>{STATUS_META[r.status].label}</Badge>
                        {r.status === "ACCEPTED" && r.confirmDeadline && <p className="mt-1 text-xs text-muted">Son onay: {fmtDate(r.confirmDeadline, true)}</p>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link href={`/panel/basvurular/${r.id}`} className={buttonClass("secondary", "sm")}>
                          İncele
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState icon={<ListOrdered className="size-7" />} title="Bu kategoride başvuru yok" />
          )}
        </section>
      ))}
    </div>
  );
}
