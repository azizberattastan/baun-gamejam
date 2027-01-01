import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, Boxes, CheckCircle2, ClipboardCheck, Coins, Download, FileText, HandCoins, Laptop, MapPin, PiggyBank, Trash2, UtensilsCrossed, Wallet, Wrench } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { INVENTORY_LABEL, TASK_LABEL, cateringCost, overBudget } from "@/lib/budget-rules";
import { fmtMoney } from "@/lib/event-layout";
import { fmtDate } from "@/lib/event-phase";
import {
  addDefaultCategoriesAction, addEntryAction, allocateAction, deleteCateringAction, deleteCategoryAction, deleteEntryAction, deleteItemAction,
  deleteTaskAction, removeAllocationAction, saveCateringAction, saveCategoryAction, saveItemAction, saveTaskAction, setCateringStatusAction, setTaskStatusAction,
} from "@/server/actions/budget";
import { getBudgetBoard } from "@/server/services/budget";
import { toLocalInput } from "@/server/services/event-admin";
import { ChartCard, GroupedHBars, Meter, SegmentedBar, StatTile } from "@/components/charts/charts";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, EmptyState, XpBar, buttonClass, cn } from "@/components/ui/primitives";

export const metadata = { title: "Bütçe ve kaynaklar" };
export const dynamic = "force-dynamic";

const TABS = [
  ["ozet", "Özet", PiggyBank], ["kalemler", "Gelir & gider", Coins], ["sponsorlar", "Sponsorlar", HandCoins],
  ["envanter", "Envanter", Boxes], ["ikram", "Yemek & ikram", UtensilsCrossed], ["gorevler", "Görevler", ClipboardCheck],
] as const;
const KIND_ICON = { COMPUTER: Laptop, EQUIPMENT: Wrench, WORKSPACE: MapPin } as const;
const CATERING = { PLANNED: ["Planlandı", "accent"], DONE: ["Tamamlandı", "success"], CANCELLED: ["İptal", "neutral"] } as const;
const small = cn(inputClass, "h-9 py-1 text-sm");

export default async function BudgetPage({ searchParams }: { searchParams: Promise<{ etkinlik?: string; sekme?: string }> }) {
  const user = await requireActiveUser("/panel/butce");
  const allowed = organizedEventIds(user);
  const events = await db.event.findMany({ where: allowed === "ALL" ? {} : { id: { in: allowed } }, select: { id: true, name: true }, orderBy: { applicationStart: "desc" } });
  if (events.length === 0) {
    return <EmptyState icon={<Wallet className="size-7" />} title="Bu sayfaya erişimin yok">Bütçe ve kaynakları yalnızca organizatörler yönetir.</EmptyState>;
  }
  const sp = await searchParams;
  const eventId = events.find((e) => e.id === sp.etkinlik)?.id ?? events[0].id;
  const tab = TABS.find(([k]) => k === sp.sekme)?.[0] ?? "ozet";
  const b = await getBudgetBoard(user, eventId);
  const s = b.summary;
  const over = overBudget(s.lines);
  const now = new Date();
  const href = (t: string) => `/panel/butce?etkinlik=${eventId}&sekme=${t}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p lang="en" className="pixel-label text-accent">Treasury &amp; inventory</p>
          <h1 className="mt-2 font-display text-3xl">Bütçe ve kaynaklar</h1>
          <p className="mt-1 text-muted">Sponsor destekleri, gelir ve giderler, ekipman, ikram ve organizasyon görevleri.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/export/report?etkinlik=${eventId}&rapor=maliyet&bicim=xlsx`} className={buttonClass("secondary", "sm")}><Download className="size-4" aria-hidden /> Excel</a>
          <a href={`/api/export/report?etkinlik=${eventId}&rapor=maliyet&bicim=csv`} className={buttonClass("secondary", "sm")}><Download className="size-4" aria-hidden /> CSV</a>
          <a href={`/api/export/report?etkinlik=${eventId}&rapor=maliyet&bicim=pdf`} className={buttonClass("secondary", "sm")}><FileText className="size-4" aria-hidden /> Maliyet raporu (PDF)</a>
        </div>
      </div>

      <nav aria-label="Etkinlik seçimi" className="flex flex-wrap gap-2">
        {events.map((e) => (
          <Link key={e.id} href={`/panel/butce?etkinlik=${e.id}&sekme=${tab}`} aria-current={e.id === eventId ? "page" : undefined}
            className={cn("rounded-lg border px-3 py-2 text-sm font-medium", e.id === eventId ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
            {e.name}
          </Link>
        ))}
      </nav>
      <nav aria-label="Bölümler" className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line pb-2">
        {TABS.map(([k, label, Icon]) => (
          <Link key={k} href={href(k)} aria-current={k === tab ? "page" : undefined}
            className={cn("inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium", k === tab ? "bg-primary/12 text-primary" : "text-muted hover:bg-surface-2 hover:text-fg")}>
            <Icon className="size-4" aria-hidden /> {label}
          </Link>
        ))}
      </nav>

      {tab === "ozet" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile label="Gerçekleşen gelir" value={fmtMoney(s.income.actual)} hint={`Planlanan ${fmtMoney(s.income.planned)}`} />
            <StatTile label="Gerçekleşen gider" value={fmtMoney(s.expense.actual)} hint={`Planlanan ${fmtMoney(s.expense.planned)}`} />
            <StatTile label="Kasa (gelir − gider)" value={fmtMoney(s.balance.actual)} delta={{ text: s.balance.actual >= 0 ? "Bütçe artıda" : "Bütçe açıkta", good: s.balance.actual >= 0 }} hint={`Plana göre ${fmtMoney(s.balance.planned)}`} />
            <StatTile label="Ayni destek" value={fmtMoney(s.inKind)} hint="Para girişi değildir; kasaya katılmaz" />
          </div>
          {over.length > 0 && (
            <Alert kind="warning" title="Planı aşan gider kalemleri var">
              {over.map((l) => `${l.name}: ${fmtMoney(l.actual)} / ${fmtMoney(l.planned)}`).join(" · ")}
            </Alert>
          )}
          {s.lines.length === 0 ? (
            <EmptyState icon={<PiggyBank className="size-7" />} title="Bütçe henüz boş" action={<ActionForm action={addDefaultCategoriesAction.bind(null, eventId)} submitLabel="Varsayılan kategorileri ekle" inline />}>
              Gelir ve gider kategorilerini ekleyerek başla. Sponsor nakdi desteği, eğitmen hakedişleri ve ikram planları bütçeye otomatik yansır.
            </EmptyState>
          ) : (
            <div className="grid gap-6 xl:grid-cols-2">
              <ChartCard title="Giderler: planlanan ve gerçekleşen" desc="Otomatik satırlar hakediş ve ikram kayıtlarından hesaplanır.">
                <GroupedHBars caption="Gider kalemleri" series={["Planlanan", "Gerçekleşen"]} format={fmtMoney}
                  rows={s.lines.filter((l) => l.kind === "EXPENSE").map((l) => ({ label: l.name, values: [l.planned, l.actual], note: l.auto ? "otomatik" : undefined }))} />
              </ChartCard>
              <ChartCard title="Gelirler: planlanan ve gerçekleşen" desc="Sponsor nakdi desteği sponsor kayıtlarından gelir.">
                <GroupedHBars caption="Gelir kalemleri" series={["Planlanan", "Gerçekleşen"]} format={fmtMoney}
                  rows={s.lines.filter((l) => l.kind === "INCOME").map((l) => ({ label: l.name, values: [l.planned, l.actual], note: l.auto ? "otomatik" : undefined }))} />
              </ChartCard>
              <ChartCard title="Gerçekleşen giderin dağılımı">
                <SegmentedBar caption="Gider dağılımı" format={fmtMoney}
                  parts={(() => {
                    const ex = s.lines.filter((l) => l.kind === "EXPENSE" && l.actual > 0).sort((a, z) => z.actual - a.actual);
                    const head = ex.slice(0, 5).map((l) => ({ label: l.name, value: l.actual }));
                    const rest = ex.slice(5).reduce((t, l) => t + l.actual, 0);
                    return rest > 0 ? [...head, { label: "Diğer", value: rest }] : head;
                  })()} />
              </ChartCard>
              <ChartCard title="Bütçe kullanımı ve eğitmen maliyeti">
                <div className="space-y-5">
                  <Meter label="Gider bütçesinin kullanımı" value={s.expense.actual} max={Math.max(s.expense.planned, s.expense.actual, 1)} text={`${fmtMoney(s.expense.actual)} / ${fmtMoney(s.expense.planned)}`} tone={s.expense.actual > s.expense.planned ? "danger" : "primary"} />
                  <Meter label="Ödenen eğitmen ücreti" value={s.feesPaid} max={Math.max(s.lines.find((l) => l.key === "auto:fees")?.planned ?? 0, 1)} text={`${fmtMoney(s.feesPaid)} ödendi · ${fmtMoney(s.feesPending)} onay bekliyor`} tone="success" />
                  <Meter label="Organizasyon görevleri" value={b.progress.done} max={Math.max(b.progress.total, 1)} text={`${b.progress.done} / ${b.progress.total} tamamlandı${b.progress.overdue ? ` · ${b.progress.overdue} gecikti` : ""}`} tone={b.progress.overdue ? "warning" : "primary"} />
                </div>
              </ChartCard>
            </div>
          )}
        </div>
      )}

      {tab === "kalemler" && (
        <div className="space-y-6">
          <Box title="Yeni kalem" desc="Gerçekleşen bir gelir ya da gideri kaydet. Eğitmen ücretleri, sponsor nakdi ve ikram burada girilmez; kendi kayıtlarından otomatik gelir.">
            {b.categories.length === 0 ? (
              <ActionForm action={addDefaultCategoriesAction.bind(null, eventId)} submitLabel="Önce varsayılan kategorileri ekle" inline />
            ) : (
              <ActionForm action={addEntryAction.bind(null, eventId)} submitLabel="Kalemi ekle" pendingText="Ekleniyor…" resetOnSuccess>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <L label="Kategori">
                    <select name="categoryId" required className={inputClass}>
                      <optgroup label="Gider">{b.categories.filter((c) => c.kind === "EXPENSE").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
                      <optgroup label="Gelir">{b.categories.filter((c) => c.kind === "INCOME").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
                    </select>
                  </L>
                  <L label="Açıklama"><input name="title" required minLength={2} maxLength={120} className={inputClass} /></L>
                  <L label="Tutar (TL)"><input name="amount" inputMode="decimal" required placeholder="1.250,50" className={inputClass} /></L>
                  <L label="Tarih"><input type="date" name="occurredAt" required defaultValue={toLocalInput(now).slice(0, 10)} className={inputClass} /></L>
                  <L label="İlgili sponsor (varsa)">
                    <select name="sponsorId" className={inputClass} defaultValue="">
                      <option value="">—</option>
                      {b.sponsors.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                  </L>
                  <L label="Not" className="sm:col-span-2 lg:col-span-3"><input name="note" maxLength={300} className={inputClass} /></L>
                </div>
              </ActionForm>
            )}
          </Box>

          <Box title="Kategoriler ve planlanan tutarlar">
            <ul className="divide-y divide-line">
              {b.categories.map((c) => {
                const line = s.lines.find((l) => l.key === c.id)!;
                return (
                  <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                    <Badge tone={c.kind === "INCOME" ? "success" : "warning"}>{c.kind === "INCOME" ? "Gelir" : "Gider"}</Badge>
                    <ActionForm action={saveCategoryAction.bind(null, eventId, c.id)} submitLabel="Kaydet" variant="ghost" size="sm" className="flex flex-1 flex-wrap items-center gap-3">
                      <input type="hidden" name="kind" value={c.kind} />
                      <label className="sr-only" htmlFor={`cn-${c.id}`}>Kategori adı</label>
                      <input id={`cn-${c.id}`} name="name" defaultValue={c.name} required maxLength={60} className={cn(small, "min-w-40 flex-1")} />
                      <label className="sr-only" htmlFor={`cp-${c.id}`}>Planlanan tutar</label>
                      <input id={`cp-${c.id}`} name="planned" inputMode="decimal" defaultValue={Number(c.planned)} className={cn(small, "w-32 text-right")} />
                    </ActionForm>
                    <span className="w-36 text-right text-xs text-muted">Gerçekleşen <b className="font-medium text-fg">{fmtMoney(line.actual)}</b></span>
                    {line.actual === 0 && <ActionForm action={deleteCategoryAction.bind(null, eventId, c.id)} submitLabel={<Trash2 className="size-4" aria-label="Kategoriyi sil" />} variant="ghost" size="sm" inline confirm={`"${c.name}" kategorisi silinsin mi?`} />}
                  </li>
                );
              })}
              {s.lines.filter((l) => l.auto).map((l) => (
                <li key={l.key} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <Badge tone={l.kind === "INCOME" ? "success" : "warning"}>{l.kind === "INCOME" ? "Gelir" : "Gider"}</Badge>
                  <span className="flex-1 font-medium">{l.name} <Badge tone="accent" className="ml-1">Otomatik</Badge><span className="block text-xs font-normal text-muted">{l.note}</span></span>
                  <span className="text-xs text-muted">Planlanan <b className="font-medium text-fg">{fmtMoney(l.planned)}</b> · Gerçekleşen <b className="font-medium text-fg">{fmtMoney(l.actual)}</b></span>
                </li>
              ))}
            </ul>
            <div className="mt-4 border-t border-line pt-4">
              <ActionForm action={saveCategoryAction.bind(null, eventId, null)} submitLabel="Kategori ekle" variant="secondary" size="sm" className="flex flex-wrap items-center gap-3" resetOnSuccess>
                <label className="sr-only" htmlFor="yk-kind">Tür</label>
                <select id="yk-kind" name="kind" className={cn(small, "w-28")}><option value="EXPENSE">Gider</option><option value="INCOME">Gelir</option></select>
                <label className="sr-only" htmlFor="yk-name">Yeni kategori adı</label>
                <input id="yk-name" name="name" required minLength={2} maxLength={60} placeholder="Yeni kategori adı" className={cn(small, "min-w-40 flex-1")} />
                <label className="sr-only" htmlFor="yk-plan">Planlanan tutar</label>
                <input id="yk-plan" name="planned" inputMode="decimal" placeholder="Planlanan (TL)" className={cn(small, "w-36")} />
              </ActionForm>
            </div>
          </Box>

          <Box title={`Kayıtlı kalemler (${b.entries.length})`}>
            {b.entries.length === 0 ? <p className="text-sm text-muted">Henüz kalem girilmedi.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <caption className="sr-only">Gelir ve gider kalemleri</caption>
                  <thead className="text-xs uppercase tracking-wider text-muted"><tr><th scope="col" className="pb-2">Tarih</th><th scope="col" className="pb-2">Açıklama</th><th scope="col" className="pb-2">Kategori</th><th scope="col" className="pb-2 text-right">Tutar</th><th scope="col" className="pb-2"><span className="sr-only">İşlem</span></th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {b.entries.map((e) => (
                      <tr key={e.id}>
                        <td className="whitespace-nowrap py-2.5 pr-3 text-muted">{fmtDate(e.occurredAt)}</td>
                        <td className="py-2.5 pr-3"><span className="font-medium">{e.title}</span>{(e.note || e.sponsor) && <span className="block text-xs text-muted">{[e.sponsor?.name, e.note].filter(Boolean).join(" · ")}</span>}</td>
                        <td className="py-2.5 pr-3">{e.category.name}</td>
                        <td className={cn("whitespace-nowrap py-2.5 pr-3 text-right font-medium tabular-nums", e.category.kind === "INCOME" ? "text-success" : "")}>{e.category.kind === "INCOME" ? "+" : "−"}{fmtMoney(e.amount)}</td>
                        <td className="py-2.5 text-right"><ActionForm action={deleteEntryAction.bind(null, eventId, e.id)} submitLabel={<Trash2 className="size-4" aria-label="Kalemi sil" />} variant="ghost" size="sm" inline confirm={`"${e.title}" (${fmtMoney(e.amount)}) silinsin mi? Silme işlemi denetim kaydına yazılır.`} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Box>
        </div>
      )}

      {tab === "sponsorlar" && (
        <Box title="Sponsor destekleri" desc="Sponsor eklemek ve düzenlemek için etkinlik ayarlarını kullan. Tutarlar yalnızca organizatörlere görünür."
          action={<Link href={`/panel/etkinlikler/${eventId}#sponsorlar`} className={buttonClass("secondary", "sm")}>Sponsorları düzenle</Link>}>
          {b.sponsors.length === 0 ? <p className="text-sm text-muted">Henüz sponsor eklenmedi.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-sm">
                <caption className="sr-only">Sponsorlar ve destekleri</caption>
                <thead className="text-xs uppercase tracking-wider text-muted"><tr><th scope="col" className="pb-2">Sponsor</th><th scope="col" className="pb-2">Kategori</th><th scope="col" className="pb-2 text-right">Nakdi</th><th scope="col" className="pb-2">Ayni destek</th><th scope="col" className="pb-2 text-right">Ayni değer</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {b.sponsors.map((x) => (
                    <tr key={x.id}>
                      <th scope="row" className="py-2.5 pr-3 font-medium">{x.name} {!x.isPublic && <Badge className="ml-1">Sayfada gizli</Badge>}</th>
                      <td className="py-2.5 pr-3">{x.tier}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{x.cashAmount ? fmtMoney(x.cashAmount) : "—"}</td>
                      <td className="py-2.5 pr-3 text-muted">{x.inKindNote ?? "—"}</td>
                      <td className="py-2.5 text-right tabular-nums">{x.inKindValue ? fmtMoney(x.inKindValue) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr className="border-t border-line-strong font-semibold"><th scope="row" colSpan={2} className="py-2.5 text-left">Toplam</th><td className="py-2.5 pr-3 text-right tabular-nums">{fmtMoney(b.sponsors.reduce((t, x) => t + Number(x.cashAmount ?? 0), 0))}</td><td /><td className="py-2.5 text-right tabular-nums">{fmtMoney(s.inKind)}</td></tr></tfoot>
              </table>
            </div>
          )}
        </Box>
      )}

      {tab === "envanter" && (
        <div className="space-y-6">
          <Box title="Yeni kaynak" desc="Bilgisayar, ekipman ve çalışma alanlarını kaydet; sonra takımlara tahsis et. Tahsis toplamı stoğu aşamaz.">
            <ActionForm action={saveItemAction.bind(null, eventId, null)} submitLabel="Kaynak ekle" pendingText="Ekleniyor…" resetOnSuccess>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <L label="Tür"><select name="kind" className={inputClass}>{Object.entries(INVENTORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></L>
                <L label="Ad" className="lg:col-span-2"><input name="name" required minLength={2} maxLength={80} placeholder="Örn. Laboratuvar bilgisayarı" className={inputClass} /></L>
                <L label="Kod / oda"><input name="code" maxLength={40} placeholder="LAB-204" className={inputClass} /></L>
                <L label="Adet"><input type="number" name="quantity" min={1} max={999} defaultValue={1} required className={inputClass} /></L>
                <L label="Not" className="sm:col-span-2 lg:col-span-5"><input name="note" maxLength={300} className={inputClass} /></L>
              </div>
            </ActionForm>
          </Box>
          {b.items.length === 0 && <EmptyState icon={<Boxes className="size-7" />} title="Envanter boş">Etkinlikte kullanılacak bilgisayar, ekipman ve çalışma alanlarını ekle.</EmptyState>}
          <div className="grid gap-4 lg:grid-cols-2">
            {b.items.map((it) => {
              const used = it.allocations.reduce((t, a) => t + a.quantity, 0);
              const Icon = KIND_ICON[it.kind];
              const freeTeams = b.teams.filter((t) => !it.allocations.some((a) => a.teamId === t.id));
              return (
                <section key={it.id} aria-label={it.name} className="rounded-2xl border border-line bg-surface p-5">
                  <div className="flex items-start gap-3">
                    <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/12 text-primary"><Icon className="size-5" aria-hidden /></span>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-display text-base">{it.name}</h3>
                      <p className="text-xs text-muted">{INVENTORY_LABEL[it.kind]}{it.code ? ` · ${it.code}` : ""}{it.note ? ` · ${it.note}` : ""}</p>
                    </div>
                    <ActionForm action={deleteItemAction.bind(null, eventId, it.id)} submitLabel={<Trash2 className="size-4" aria-label="Kaynağı sil" />} variant="ghost" size="sm" inline confirm={`"${it.name}" ve tüm tahsisleri silinsin mi?`} />
                  </div>
                  <XpBar className="mt-4" value={used} max={it.quantity} label={`${used} / ${it.quantity} tahsis edildi · ${it.quantity - used} boşta`} />
                  <ul className="mt-3 space-y-1.5">
                    {it.allocations.map((a) => (
                      <li key={a.id} className="flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-1.5 text-sm">
                        <span className="flex-1 truncate">{a.team.name}{a.note && <span className="text-xs text-muted"> · {a.note}</span>}</span>
                        <span className="font-pixel text-base text-primary">×{a.quantity}</span>
                        <ActionForm action={removeAllocationAction.bind(null, eventId, it.id, a.teamId)} submitLabel={<Trash2 className="size-3.5" aria-label={`${a.team.name} tahsisini kaldır`} />} variant="ghost" size="sm" inline />
                      </li>
                    ))}
                  </ul>
                  {b.teams.length === 0 ? <p className="mt-3 text-xs text-muted">Tahsis için önce takımların oluşturulması gerekir.</p> : (
                    <ActionForm action={allocateAction.bind(null, eventId, it.id)} submitLabel="Tahsis et" variant="secondary" size="sm" className="mt-3 flex flex-wrap items-center gap-2" resetOnSuccess>
                      <label className="sr-only" htmlFor={`at-${it.id}`}>Takım</label>
                      <select id={`at-${it.id}`} name="teamId" className={cn(small, "min-w-32 flex-1")}>
                        {[...freeTeams, ...b.teams.filter((t) => !freeTeams.includes(t))].map((t) => <option key={t.id} value={t.id}>{t.name}{freeTeams.includes(t) ? "" : " (güncelle)"}</option>)}
                      </select>
                      <label className="sr-only" htmlFor={`aq-${it.id}`}>Adet</label>
                      <input id={`aq-${it.id}`} type="number" name="quantity" min={1} max={999} defaultValue={1} className={cn(small, "w-20")} />
                      <label className="sr-only" htmlFor={`an-${it.id}`}>Not</label>
                      <input id={`an-${it.id}`} name="note" maxLength={200} placeholder="Not" className={cn(small, "w-28")} />
                    </ActionForm>
                  )}
                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer text-xs font-medium text-muted hover:text-fg">Kaynağı düzenle</summary>
                    <ActionForm action={saveItemAction.bind(null, eventId, it.id)} submitLabel="Kaydet" variant="ghost" size="sm" className="mt-2 flex flex-wrap items-center gap-2">
                      <input type="hidden" name="kind" value={it.kind} />
                      <input name="name" defaultValue={it.name} required aria-label="Ad" className={cn(small, "min-w-32 flex-1")} />
                      <input name="code" defaultValue={it.code ?? ""} aria-label="Kod" placeholder="Kod" className={cn(small, "w-24")} />
                      <input type="number" name="quantity" min={1} max={999} defaultValue={it.quantity} aria-label="Adet" className={cn(small, "w-20")} />
                      <input type="hidden" name="note" value={it.note ?? ""} />
                    </ActionForm>
                  </details>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {tab === "ikram" && (
        <div className="space-y-6">
          <Box title="Yeni yemek / ikram planı" desc={`Etkinlikte ${b.hint.participants} katılımcı ve ${b.hint.staff} ekip üyesi var (toplam ${b.hint.total} kişi). Kişi sayısı × kişi başı maliyet bütçeye gider olarak yansır.`}>
            <ActionForm action={saveCateringAction.bind(null, eventId, null)} submitLabel="Planı ekle" pendingText="Ekleniyor…" resetOnSuccess>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <L label="Başlık"><input name="title" required minLength={2} maxLength={80} placeholder="Örn. Cumartesi öğle yemeği" className={inputClass} /></L>
                <L label="Tarih ve saat"><input type="datetime-local" name="servedAt" required className={inputClass} /></L>
                <L label="Kişi sayısı"><input type="number" name="headcount" min={1} max={5000} defaultValue={Math.max(b.hint.total, 1)} required className={inputClass} /></L>
                <L label="Kişi başı maliyet (TL)"><input name="unitCost" inputMode="decimal" required placeholder="85,50" className={inputClass} /></L>
                <L label="Menü" className="sm:col-span-2"><input name="menu" maxLength={300} placeholder="Pide, ayran, meyve" className={inputClass} /></L>
                <L label="Not" className="sm:col-span-2"><input name="note" maxLength={300} placeholder="Vejetaryen seçenek, alerji bilgisi…" className={inputClass} /></L>
              </div>
            </ActionForm>
          </Box>
          {b.catering.length === 0 ? <EmptyState icon={<UtensilsCrossed className="size-7" />} title="İkram planı yok">Öğün ve ikramları planla; maliyeti bütçede otomatik görünsün.</EmptyState> : (
            <ul className="grid gap-4 lg:grid-cols-2">
              {b.catering.map((c) => (
                <li key={c.id} className={cn("rounded-2xl border bg-surface p-5", c.status === "CANCELLED" ? "border-line opacity-70" : "border-line")}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-display text-base">{c.title}</h3>
                      <p className="text-xs text-muted">{fmtDate(c.servedAt, true)}</p>
                    </div>
                    <Badge tone={CATERING[c.status][1]}>{CATERING[c.status][0]}</Badge>
                  </div>
                  <p className="mt-3 text-sm"><b className="font-pixel text-xl text-primary">{c.headcount}</b> kişi × {fmtMoney(c.unitCost)} = <b>{fmtMoney(cateringCost(c.headcount, c.unitCost.toString()))}</b></p>
                  {c.menu && <p className="mt-1 text-sm text-muted">Menü: {c.menu}</p>}
                  {c.note && <p className="mt-1 text-sm text-muted">Not: {c.note}</p>}
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                    {c.status !== "DONE" && <ActionForm action={setCateringStatusAction.bind(null, eventId, c.id, "DONE")} submitLabel={<><CheckCircle2 className="size-4" aria-hidden /> Tamamlandı</>} size="sm" inline />}
                    {c.status !== "PLANNED" && <ActionForm action={setCateringStatusAction.bind(null, eventId, c.id, "PLANNED")} submitLabel="Plana geri al" variant="ghost" size="sm" inline />}
                    {c.status !== "CANCELLED" && <ActionForm action={setCateringStatusAction.bind(null, eventId, c.id, "CANCELLED")} submitLabel="İptal et" variant="ghost" size="sm" inline />}
                    <ActionForm action={deleteCateringAction.bind(null, eventId, c.id)} submitLabel={<Trash2 className="size-4" aria-label="Planı sil" />} variant="ghost" size="sm" inline confirm={`"${c.title}" planı silinsin mi?`} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "gorevler" && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-line bg-surface p-5">
            <XpBar value={b.progress.done} max={Math.max(b.progress.total, 1)} label={`Görev ilerlemesi · ${b.progress.done}/${b.progress.total} tamamlandı · ${b.progress.inProgress} sürüyor${b.progress.overdue ? ` · ${b.progress.overdue} gecikti` : ""}`} />
          </div>
          <Box title="Yeni görev" desc="Görevler yalnızca bu etkinliğin organizatörlerine atanabilir; atanan kişiye bildirim gider.">
            <ActionForm action={saveTaskAction.bind(null, eventId, null)} submitLabel="Görev ekle" pendingText="Ekleniyor…" resetOnSuccess>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <L label="Görev" className="lg:col-span-2"><input name="title" required minLength={3} maxLength={120} placeholder="Örn. Ödülleri sipariş et" className={inputClass} /></L>
                <L label="Sorumlu">
                  <select name="assigneeId" className={inputClass} defaultValue=""><option value="">Atanmadı</option>{b.organizers.map((o) => <option key={o.id} value={o.id}>{o.firstName} {o.lastName}</option>)}</select>
                </L>
                <L label="Son tarih"><input type="datetime-local" name="dueAt" className={inputClass} /></L>
                <L label="Açıklama" className="sm:col-span-2 lg:col-span-4"><input name="description" maxLength={600} className={inputClass} /></L>
              </div>
            </ActionForm>
          </Box>
          {b.tasks.length === 0 ? <EmptyState icon={<ClipboardCheck className="size-7" />} title="Görev yok">İş bölümü için ilk görevi ekle.</EmptyState> : (
            <div className="grid gap-4 lg:grid-cols-3">
              {(["TODO", "IN_PROGRESS", "DONE"] as const).map((st) => (
                <section key={st} aria-label={TASK_LABEL[st]} className="rounded-2xl border border-line bg-surface p-4">
                  <h3 className="mb-3 flex items-center justify-between text-sm font-semibold">
                    {TASK_LABEL[st]} <span className="font-pixel text-lg text-muted">{b.tasks.filter((t) => t.status === st).length}</span>
                  </h3>
                  <ul className="space-y-3">
                    {b.tasks.filter((t) => t.status === st).map((t) => {
                      const late = t.status !== "DONE" && t.dueAt && t.dueAt < now;
                      return (
                        <li key={t.id} className={cn("rounded-xl border bg-bg-elev p-3", late ? "border-danger/50" : "border-line")}>
                          <p className="font-medium leading-snug">{t.title}</p>
                          {t.description && <p className="mt-1 text-xs text-muted">{t.description}</p>}
                          <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                            <Badge tone={t.assignee ? "primary" : "neutral"}>{t.assignee ? `${t.assignee.firstName} ${t.assignee.lastName}` : "Atanmadı"}</Badge>
                            {t.dueAt && <span className={cn("inline-flex items-center gap-1", late && "font-semibold text-danger")}>{late && <AlertTriangle className="size-3.5" aria-hidden />}{fmtDate(t.dueAt, true)}{late ? " · gecikti" : ""}</span>}
                          </p>
                          <div className="mt-3 flex flex-wrap items-center gap-1.5">
                            {st !== "TODO" && <ActionForm action={setTaskStatusAction.bind(null, eventId, t.id, st === "DONE" ? "IN_PROGRESS" : "TODO")} submitLabel="← Geri" variant="ghost" size="sm" inline />}
                            {st !== "DONE" && <ActionForm action={setTaskStatusAction.bind(null, eventId, t.id, st === "TODO" ? "IN_PROGRESS" : "DONE")} submitLabel={st === "TODO" ? "Başlat →" : "Tamamla →"} variant="secondary" size="sm" inline />}
                            <ActionForm action={deleteTaskAction.bind(null, eventId, t.id)} submitLabel={<Trash2 className="size-3.5" aria-label="Görevi sil" />} variant="ghost" size="sm" inline confirm={`"${t.title}" görevi silinsin mi?`} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Box({ title, desc, action, children }: { title: string; desc?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg">{title}</h2>
          {desc && <p className="mt-1 max-w-3xl text-sm text-muted">{desc}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function L({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block text-sm font-medium", className)}>
      {label}
      <span className="mt-1.5 block">{children}</span>
    </label>
  );
}
