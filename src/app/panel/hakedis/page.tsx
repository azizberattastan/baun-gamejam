import Link from "next/link";
import { Coins, Download } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { adjustEarningAction, advanceEarningAction, saveRateAction } from "@/server/actions/training";
import { eventsWithRole, listEarnings } from "@/server/services/training";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Badge, EmptyState, buttonClass, cn } from "@/components/ui/primitives";

export const metadata = { title: "Hakedişler" };
export const dynamic = "force-dynamic";

const STATUS = { PENDING: ["Ödeme bekliyor", "warning"], APPROVED: ["Onaylandı", "accent"], PAID: ["Ödendi", "success"] } as const;
const tl = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(n);

export default async function EarningsPage({ searchParams }: { searchParams: Promise<{ etkinlik?: string }> }) {
  const user = await requireActiveUser("/panel/hakedis");
  // Yalnızca organizatör, eğitmen veya yardımcı eğitmen rolü olan etkinlikler
  const mine = new Set(user.memberships.filter((m) => ["ORGANIZER", "INSTRUCTOR", "ASSISTANT_INSTRUCTOR"].includes(m.role)).map((m) => m.eventId));
  const events = (await eventsWithRole(user)).filter((e) => user.isSystemAdmin || mine.has(e.id));
  if (events.length === 0) {
    return <EmptyState icon={<Coins className="size-7" />} title="Bu sayfaya erişimin yok">Hakedişleri yalnızca eğitmenler ve organizatörler görebilir.</EmptyState>;
  }
  const sp = await searchParams;
  const eventId = events.find((e) => e.id === sp.etkinlik)?.id ?? events[0].id;
  const { organizer, rows } = await listEarnings(user, eventId);

  const total = rows.reduce((s, r) => s + Number(r.amount), 0);
  const minutes = rows.reduce((s, r) => s + r.minutes, 0);
  const byStatus = (st: keyof typeof STATUS) => rows.filter((r) => r.status === st).reduce((s, r) => s + Number(r.amount), 0);
  // Kişi bazında toplam eğitim süresi ve hakediş
  const perPerson = new Map<string, { name: string; minutes: number; amount: number }>();
  for (const r of rows) {
    const p = perPerson.get(r.userId) ?? { name: `${r.user.firstName} ${r.user.lastName}`, minutes: 0, amount: 0 };
    perPerson.set(r.userId, { ...p, minutes: p.minutes + r.minutes, amount: p.amount + Number(r.amount) });
  }
  const [rates, staff] = organizer
    ? await Promise.all([
        db.feeRate.findMany({ where: { eventId }, include: { user: { select: { firstName: true, lastName: true } } }, orderBy: { role: "asc" } }),
        db.eventMember.findMany({ where: { eventId, role: { in: ["INSTRUCTOR", "ASSISTANT_INSTRUCTOR"] } }, select: { userId: true, user: { select: { firstName: true, lastName: true } } } }),
      ])
    : [[], []];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p lang="en" className="pixel-label text-accent">Loot</p>
          <h1 className="mt-2 font-display text-3xl">{organizer ? "Hakedişler ve eğitim maliyeti" : "Hakedişlerim"}</h1>
          <p className="mt-1 text-muted">{organizer ? "Tarifeler, onay ve ödeme takibi." : "Yalnızca kendi hakedişlerini görürsün."}</p>
        </div>
        {organizer && (
          <a href={`/api/export/earnings?etkinlik=${eventId}`} className={buttonClass("secondary", "sm")}>
            <Download className="size-4" aria-hidden /> CSV dışa aktar
          </a>
        )}
      </div>

      <nav aria-label="Etkinlik seçimi" className="flex flex-wrap gap-2">
        {events.map((e) => (
          <Link key={e.id} href={`/panel/hakedis?etkinlik=${e.id}`} aria-current={e.id === eventId ? "page" : undefined}
            className={cn("rounded-lg border px-3 py-2 text-sm font-medium", e.id === eventId ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
            {e.name}
          </Link>
        ))}
      </nav>

      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          [organizer ? "Toplam eğitim maliyeti" : "Toplam hakediş", tl(total)],
          ["Toplam süre", `${Math.floor(minutes / 60)} sa ${minutes % 60} dk`],
          ["Ödeme bekleyen + onaylı", tl(byStatus("PENDING") + byStatus("APPROVED"))],
          ["Ödenen", tl(byStatus("PAID"))],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-line bg-surface p-4">
            <dt className="text-xs text-muted">{k}</dt>
            <dd className="mt-1 font-pixel text-2xl text-primary">{v}</dd>
          </div>
        ))}
      </dl>

      {organizer && perPerson.size > 0 && (
        <section className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="mb-3 font-display text-lg">Kişi bazında toplam</h2>
          <ul className="divide-y divide-line text-sm">
            {[...perPerson.values()].map((p) => (
              <li key={p.name} className="flex justify-between gap-4 py-2">
                <span className="font-medium">{p.name}</span>
                <span className="text-muted">{Math.floor(p.minutes / 60)} sa {p.minutes % 60} dk · <b className="text-fg">{tl(p.amount)}</b></span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="hk">
        <h2 id="hk" className="mb-3 font-display text-xl">Hakediş kayıtları</h2>
        {rows.length ? (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.id} className="rounded-2xl border border-line bg-surface p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <Link href={`/panel/egitimler/${r.training.id}`} className="font-display text-lg hover:text-primary">{r.training.title}</Link>
                    <p className="mt-1 text-sm text-muted">
                      {organizer && <b className="text-fg">{r.user.firstName} {r.user.lastName} · </b>}
                      {ROLE_LABELS[r.role]} · {fmtDate(r.training.startsAt)} · {r.minutes} dk × {Number(r.hourlyRate)} ₺/saat
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-pixel text-2xl">{tl(Number(r.amount))}</p>
                    <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge>
                  </div>
                </div>
                {r.status === "PAID" && (
                  <p className="mt-3 text-sm text-muted">Ödeme tarihi: {fmtDate(r.paidAt)}{r.paymentNote && ` · ${r.paymentNote}`}</p>
                )}
                {r.adjustments.length > 0 && (
                  <ul className="mt-3 space-y-1 rounded-lg bg-surface-2/60 p-3 text-xs text-muted">
                    {r.adjustments.map((a) => (
                      <li key={a.id}>Düzeltme · {fmtDate(a.createdAt, true)}: {a.oldMinutes} dk → {a.newMinutes} dk ({tl(Number(a.oldAmount))} → {tl(Number(a.newAmount))}) — {a.reason}</li>
                    ))}
                  </ul>
                )}
                {organizer && r.status !== "PAID" && (
                  <div className="mt-4 flex flex-wrap items-end gap-4 border-t border-line pt-4">
                    {r.status === "PENDING" ? (
                      <ActionForm action={advanceEarningAction.bind(null, r.id, "APPROVED")} submitLabel="Ödemeyi onayla" size="sm" inline />
                    ) : (
                      <ActionForm action={advanceEarningAction.bind(null, r.id, "PAID")} submitLabel="Ödendi olarak işaretle" size="sm" className="flex flex-wrap items-end gap-3" confirm="Hakediş ödendi olarak işaretlenecek; sonrasında düzeltilemez. Emin misin?">
                        <label className="block text-xs font-medium">Ödeme tarihi<input type="date" name="paidAt" className={`${inputClass} mt-1`} /></label>
                        <label className="block text-xs font-medium">Açıklama<input name="note" maxLength={300} placeholder="Dekont no vb." className={`${inputClass} mt-1`} /></label>
                      </ActionForm>
                    )}
                    <details className="ml-auto">
                      <summary className="cursor-pointer text-sm font-medium text-muted hover:text-fg">Süreyi düzelt</summary>
                      <ActionForm action={adjustEarningAction.bind(null, r.id)} submitLabel="Düzeltmeyi kaydet" variant="secondary" size="sm" className="mt-3 flex flex-wrap items-end gap-3">
                        <label className="block text-xs font-medium">Yeni süre (dk)<input type="number" name="minutes" min={0} max={600} defaultValue={r.minutes} className={`${inputClass} mt-1 w-28`} /></label>
                        <label className="block text-xs font-medium">Gerekçe<input name="reason" required maxLength={300} className={`${inputClass} mt-1 w-64`} /></label>
                      </ActionForm>
                    </details>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<Coins className="size-7" />} title="Henüz hakediş yok">Bir eğitimin gerçekleşen süresi onaylandığında hakediş otomatik oluşur.</EmptyState>
        )}
      </section>

      {organizer && (
        <section className="rounded-2xl border border-line bg-surface p-6">
          <h2 className="font-display text-xl">Ücret tarifeleri</h2>
          <p className="mt-1 text-sm text-muted">Öncelik: eğitime özel ücret → kişiye özel tarife → rol varsayılanı. Tarife değişikliği önceden oluşmuş hakedişleri değiştirmez.</p>
          {rates.length > 0 && (
            <ul className="mt-4 divide-y divide-line text-sm">
              {rates.map((rt) => (
                <li key={rt.id} className="flex justify-between gap-4 py-2">
                  <span>{rt.user ? <b>{rt.user.firstName} {rt.user.lastName}</b> : <span className="text-muted">Varsayılan</span>} · {ROLE_LABELS[rt.role]}</span>
                  <span className="font-pixel text-lg">{Number(rt.hourlyRate)} ₺/saat</span>
                </li>
              ))}
            </ul>
          )}
          <ActionForm action={saveRateAction.bind(null, eventId)} submitLabel="Tarifeyi kaydet" size="sm" className="mt-5 grid items-end gap-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
            <label className="block text-sm font-medium">Kişi
              <select name="userId" className={`${inputClass} mt-1.5`} defaultValue="">
                <option value="">Rol varsayılanı (herkes)</option>
                {[...new Map(staff.map((s) => [s.userId, s])).values()].map((s) => <option key={s.userId} value={s.userId}>{s.user.firstName} {s.user.lastName}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium">Rol
              <select name="role" className={`${inputClass} mt-1.5`}>
                <option value="INSTRUCTOR">Eğitmen</option>
                <option value="ASSISTANT_INSTRUCTOR">Yardımcı eğitmen</option>
              </select>
            </label>
            <label className="block text-sm font-medium">Saat ücreti (₺)<input type="number" name="hourlyRate" min={0} step="0.01" required className={`${inputClass} mt-1.5`} /></label>
          </ActionForm>
        </section>
      )}
    </div>
  );
}
