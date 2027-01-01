import Link from "next/link";
import type { ReactNode } from "react";
import { BarChart3, CalendarRange, ClipboardList, Coins, Download, FileText, Gavel, GraduationCap, Wallet } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtMoney } from "@/lib/event-layout";
import { percent, topN } from "@/lib/tabular";
import { getEventReport, getYearComparison, type ReportFilter } from "@/server/services/reports";
import { ChartCard, Columns, GroupedHBars, HBars, Meter, SegmentedBar, StatTile, TableView, fmtPct } from "@/components/charts/charts";
import { LineChart } from "@/components/charts/line-chart";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, EmptyState, buttonClass, cn } from "@/components/ui/primitives";

export const metadata = { title: "Raporlar" };
export const dynamic = "force-dynamic";

const TABS = [
  ["basvuru", "Başvurular", ClipboardList], ["devam", "Devam & eğitim", GraduationCap], ["hakedis", "Hakedişler", Coins],
  ["teslim", "Teslim & jüri", Gavel], ["butce", "Bütçe", Wallet], ["karsilastirma", "Yıllar arası", CalendarRange],
] as const;
type Tab = (typeof TABS)[number][0];
const EXPORT_KEY: Record<Tab, string> = { basvuru: "basvuru", devam: "devam", hakedis: "hakedis", teslim: "teslim", butce: "maliyet", karsilastirma: "karsilastirma" };
type SP = { etkinlik?: string; sekme?: string; kategori?: string; sinif?: string; fakulte?: string };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireActiveUser("/panel/raporlar");
  const allowed = organizedEventIds(user);
  const events = await db.event.findMany({ where: allowed === "ALL" ? {} : { id: { in: allowed } }, select: { id: true, name: true }, orderBy: { applicationStart: "desc" } });
  if (events.length === 0) {
    return <EmptyState icon={<BarChart3 className="size-7" />} title="Bu sayfaya erişimin yok">Raporları yalnızca organizatörler görebilir.</EmptyState>;
  }
  const sp = await searchParams;
  const eventId = events.find((e) => e.id === sp.etkinlik)?.id ?? events[0].id;
  const tab: Tab = TABS.find(([k]) => k === sp.sekme)?.[0] ?? "basvuru";
  const filter: ReportFilter = {
    category: sp.kategori === "PROGRAMMER" || sp.kategori === "DESIGNER" ? sp.kategori : undefined,
    classYear: /^[1-6]$/.test(sp.sinif ?? "") ? Number(sp.sinif) : undefined,
    facultyId: sp.fakulte && /^[a-z0-9]{10,40}$/.test(sp.fakulte) ? sp.fakulte : undefined,
  };
  const filtered = !!(filter.category || filter.classYear || filter.facultyId);
  const r = tab === "karsilastirma" ? null : await getEventReport(user, eventId, tab === "basvuru" ? filter : {});
  const years = tab === "karsilastirma" ? await getYearComparison(user) : null;
  const exp = (format: string, key = EXPORT_KEY[tab]) => `/api/export/report?etkinlik=${eventId}&rapor=${key}&bicim=${format}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p lang="en" className="pixel-label text-accent">Stats screen</p>
          <h1 className="mt-2 font-display text-3xl">Raporlar</h1>
          <p className="mt-1 text-muted">Başvurudan bütçeye tüm süreçlerin sayıları. Her rapor Excel, CSV ve PDF olarak indirilebilir.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={exp("xlsx")} className={buttonClass("secondary", "sm")}><Download className="size-4" aria-hidden /> Excel</a>
          <a href={exp("csv")} className={buttonClass("secondary", "sm")}><Download className="size-4" aria-hidden /> CSV</a>
          <a href={exp("pdf")} className={buttonClass("secondary", "sm")}><FileText className="size-4" aria-hidden /> PDF</a>
          {tab !== "karsilastirma" && <a href={exp("xlsx", "tam")} className={buttonClass("primary", "sm")}><Download className="size-4" aria-hidden /> Tüm raporlar (Excel)</a>}
        </div>
      </div>

      {tab !== "karsilastirma" && (
        <nav aria-label="Etkinlik seçimi" className="flex flex-wrap gap-2">
          {events.map((e) => (
            <Link key={e.id} href={`/panel/raporlar?etkinlik=${e.id}&sekme=${tab}`} aria-current={e.id === eventId ? "page" : undefined}
              className={cn("rounded-lg border px-3 py-2 text-sm font-medium", e.id === eventId ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
              {e.name}
            </Link>
          ))}
        </nav>
      )}
      <nav aria-label="Rapor türü" className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line pb-2">
        {TABS.map(([k, label, Icon]) => (
          <Link key={k} href={`/panel/raporlar?etkinlik=${eventId}&sekme=${k}`} aria-current={k === tab ? "page" : undefined}
            className={cn("inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium", k === tab ? "bg-primary/12 text-primary" : "text-muted hover:bg-surface-2 hover:text-fg")}>
            <Icon className="size-4" aria-hidden /> {label}
          </Link>
        ))}
      </nav>

      {r && tab === "basvuru" && (
        <>
          {/* Süzgeçler: tek satır, altındaki bütün sayı ve grafikleri birlikte daraltır */}
          <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-surface p-4">
            <input type="hidden" name="etkinlik" value={eventId} />
            <input type="hidden" name="sekme" value="basvuru" />
            <F label="Kategori"><select name="kategori" defaultValue={filter.category ?? ""} className={inputClass}><option value="">Tümü</option><option value="PROGRAMMER">Programcı</option><option value="DESIGNER">Tasarımcı</option></select></F>
            <F label="Sınıf"><select name="sinif" defaultValue={filter.classYear ?? ""} className={inputClass}><option value="">Tümü</option>{[1, 2, 3, 4, 5, 6].map((y) => <option key={y} value={y}>{y}. sınıf</option>)}</select></F>
            <F label="Fakülte"><select name="fakulte" defaultValue={filter.facultyId ?? ""} className={cn(inputClass, "max-w-64")}><option value="">Tümü</option>{r.faculties.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></F>
            <button className={buttonClass("secondary")}>Uygula</button>
            {filtered && <Link href={`/panel/raporlar?etkinlik=${eventId}&sekme=basvuru`} className={buttonClass("ghost")}>Süzgeci temizle</Link>}
          </form>
          {filtered && <Alert kind="info">Süzgeç uygulandı: aşağıdaki sayılar yalnızca seçilen başvuruları kapsar. İndirilen dosyalar tüm başvuruları içerir.</Alert>}
          {r.applications.total === 0 ? <EmptyState icon={<ClipboardList className="size-7" />} title="Başvuru yok">Bu süzgeçle eşleşen başvuru bulunamadı.</EmptyState> : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatTile label="Toplam başvuru" value={r.applications.total} hint={`${r.applications.pending} karar bekliyor`} />
                <StatTile label="Kabul edilen" value={r.applications.accepted} hint={`${r.applications.confirmed} kişi katılımını onayladı`} />
                <StatTile label="Kabul oranı" value={fmtPct(r.applications.acceptanceRate)} hint={`${r.applications.rejected} başvuru kabul edilmedi`} />
                <StatTile label="Tekrar başvuran" value={r.applications.repeat.again} hint={`${r.applications.repeat.previouslyRejected} kişi önceki yıllarda reddedilmişti`} />
              </div>
              <div className="grid gap-6 xl:grid-cols-2">
                <ChartCard title="Günlük başvuru" desc="Başvuru döneminde her gün gelen başvuru sayısı." className="xl:col-span-2">
                  <LineChart points={r.applications.daily} unit="başvuru" />
                  <TableView caption="Günlük başvuru sayıları" columns={["Gün", "Başvuru"]} rows={r.applications.daily.map((d) => [d.label, d.value])} />
                </ChartCard>
                <ChartCard title="Başvuru durumları"><SegmentedBar caption="Başvuru durumları" parts={topN(r.applications.byStatus, 5)} /></ChartCard>
                <ChartCard title="Programcı / tasarımcı" desc="Kategori bazında başvuru, kabul ve kontenjan.">
                  <GroupedHBars caption="Kategori dağılımı" series={["Başvuru", "Kabul", "Kontenjan"]} rows={r.applications.byCategory.map((c) => ({ label: c.label, values: [c.value, c.accepted, c.quota] }))} />
                </ChartCard>
                <ChartCard title="Fakülte / yüksekokul"><HBars caption="Fakülteye göre başvuru" unit="başvuru" rows={topN(r.applications.byFaculty, 8)} /></ChartCard>
                <ChartCard title="Bölüm" desc="En çok başvuru gelen bölümler."><HBars caption="Bölüme göre başvuru" unit="başvuru" rows={topN(r.applications.byDepartment, 8)} /></ChartCard>
                <ChartCard title="Sınıf"><Columns caption="Sınıfa göre başvuru" series={["Başvuru"]} rows={r.applications.byClass.map((c) => ({ label: c.label, values: [c.value] }))} /></ChartCard>
                <ChartCard title="Başvuru geçmişi" desc="İlk kez başvuranlar ile önceki etkinliklere de başvurmuş olanlar.">
                  <SegmentedBar caption="Tekrar başvuru" parts={[{ label: "İlk başvuru", value: r.applications.repeat.first }, { label: "Tekrar başvuru", value: r.applications.repeat.again }]} />
                  <p className="mt-4 text-sm text-muted">Tekrar başvuranların <b className="text-fg">{r.applications.repeat.previouslyRejected}</b> tanesi önceki yıllarda reddedilmişti; bu adaylara seçimde öncelik puanı uygulanır. Ortalama GNO <b className="text-fg">{r.applications.averageGpa.toFixed(2)}</b>, öğrenciliği doğrulanan <b className="text-fg">{r.applications.verified}</b> başvuru.</p>
                </ChartCard>
              </div>
            </>
          )}
        </>
      )}

      {r && tab === "devam" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile label="Ortalama devam" value={fmtPct(r.attendance.average)} hint={`Gereken en az ${fmtPct(r.attendance.threshold)}`} />
            <StatTile label="Koşulun altında" value={r.attendance.below} hint={`${r.attendance.people.length} katılımcıdan`} delta={r.attendance.people.length ? { text: r.attendance.below ? "Uyarı gönderilmeli" : "Herkes koşulu karşılıyor", good: r.attendance.below === 0 } : undefined} />
            <StatTile label="Tamamlanan eğitim" value={`${r.attendance.sessions} / ${r.attendance.planned}`} />
            <StatTile label="Eğitim saati" value={`${r.attendance.hours.actual} sa`} hint={`Planlanan ${r.attendance.hours.planned} saat · onaylanan süre`} />
          </div>
          {r.attendance.people.length === 0 ? <EmptyState icon={<GraduationCap className="size-7" />} title="Katılımcı yok">Katılımı onaylanmış katılımcı olduğunda devam raporu burada görünür.</EmptyState> : (
            <div className="grid gap-6 xl:grid-cols-2">
              <ChartCard title="Devam oranı dağılımı" desc="Katılımcıların devam oranı aralıklarına göre sayısı.">
                <Columns caption="Devam oranı dağılımı" series={["Katılımcı"]} rows={r.attendance.buckets.map((b) => ({ label: b.label, values: [b.value] }))} />
              </ChartCard>
              <ChartCard title="Eğitim saatleri" desc="Planlanan süre ile organizatörün onayladığı gerçekleşen süre.">
                <GroupedHBars caption="Eğitim saatleri" series={["Planlanan (saat)", "Onaylanan (saat)"]} rows={r.attendance.hours.perTraining.map((t) => ({ label: t.label, values: [t.planned, t.actual], note: t.approved ? undefined : "süre onayı bekliyor" }))} />
              </ChartCard>
              <ChartCard title="Eğitim bazında yoklama" className="xl:col-span-2">
                <GroupedHBars caption="Eğitim bazında yoklama" series={["Katıldı", "Geç", "Mazeretli", "Devamsız"]} rows={r.attendance.perTraining.map((t) => ({ label: t.label, values: [t.present, t.late, t.excused, t.absent] }))} />
              </ChartCard>
              <ChartCard title="Katılımcı devam durumu" desc="Oranı en düşük olan en üstte." className="xl:col-span-2">
                <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
                  {r.attendance.people.map((p) => <Meter key={p.name} label={p.name} value={p.rate} max={100} text={`${fmtPct(p.rate)} · ${p.absent} devamsız`} tone={p.ok ? "success" : "danger"} />)}
                </div>
              </ChartCard>
            </div>
          )}
        </>
      )}

      {r && tab === "hakedis" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile label="Toplam hakediş" value={fmtMoney(r.earnings.total)} />
            {r.earnings.byStatus.map((s) => <StatTile key={s.label} label={s.label} value={fmtMoney(s.value)} />)}
          </div>
          {r.earnings.perPerson.length === 0 ? <EmptyState icon={<Coins className="size-7" />} title="Hakediş yok">Eğitim süreleri onaylandığında hakedişler burada görünür.</EmptyState> : (
            <div className="grid gap-6 xl:grid-cols-2">
              <ChartCard title="Kişi bazında hakediş"><HBars caption="Kişi bazında hakediş" unit="TL" format={fmtMoney} rows={r.earnings.perPerson.map((p) => ({ label: p.name, value: p.amount, note: `${p.role} · ${p.hours} saat` }))} /></ChartCard>
              <ChartCard title="Ödeme durumu"><SegmentedBar caption="Hakediş ödeme durumu" format={fmtMoney} parts={r.earnings.byStatus} /></ChartCard>
              <ChartCard title="Ayrıntı" className="xl:col-span-2">
                <Table caption="Kişi bazında eğitim süresi ve hakediş" head={["Kişi", "Görev", "Süre (saat)", "Hakediş", "Ödenen", "Onay bekleyen"]}
                  rows={r.earnings.perPerson.map((p) => [p.name, p.role, p.hours, fmtMoney(p.amount), fmtMoney(p.paid), fmtMoney(p.pending)])} />
              </ChartCard>
            </div>
          )}
        </>
      )}

      {r && tab === "teslim" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile label="Takım" value={r.teams.total} />
            <StatTile label="Teslim eden" value={`${r.teams.submitted} / ${r.teams.total}`} hint={`Teslim oranı ${fmtPct(percent(r.teams.submitted, r.teams.total))}`} />
            <StatTile label="Yayınlanan oyun" value={r.teams.published} />
            <StatTile label="Jüri değerlendirmesi" value={`${r.jury.approved} / ${r.jury.expected}`} hint={`Tamamlanma ${fmtPct(percent(r.jury.approved, r.jury.expected))}`} />
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <ChartCard title="Jüri ilerlemesi" desc="Her jüri üyesinin onayladığı değerlendirme sayısı.">
              {r.jury.jurors.length === 0 ? <p className="py-6 text-center text-sm text-muted">Jüri atanmadı.</p> : (
                <div className="space-y-4">{r.jury.jurors.map((j) => <Meter key={j.name} label={j.name} value={j.approved} max={Math.max(j.total, 1)} text={`${j.approved} / ${j.total} onaylandı${j.draft ? ` · ${j.draft} taslak` : ""}`} tone={j.total > 0 && j.approved >= j.total ? "success" : "primary"} />)}</div>
              )}
            </ChartCard>
            <ChartCard title="Sonuçlar" desc={r.results.finalized ? "Kesinleşen sıralama (jüri puanı, 100 üzerinden)." : "Sonuçlar henüz kesinleştirilmedi."}>
              <HBars caption="Jüri puanına göre sıralama" unit="puan" max={100} rows={r.results.rows.slice(0, 10).map((x) => ({ label: `${x.rank}. ${x.game}`, value: x.score, note: `${x.team} · ${x.votes} halk oyu` }))} emptyText="Kesinleşmiş sonuç yok." />
            </ChartCard>
            <ChartCard title="Takım teslimleri" className="xl:col-span-2">
              <Table caption="Takım teslim durumu" head={["Takım", "Üye", "Oyun", "Sürüm", "Görev", "Devlog", "Durum"]}
                rows={r.teams.list.map((t) => [t.team, t.members, t.game, t.versions, t.tasks, t.devlogs, <Badge key="s" tone={t.status === "Yayında" ? "success" : t.status === "Teslim edildi" ? "accent" : "neutral"}>{t.status}</Badge>])} />
            </ChartCard>
          </div>
        </>
      )}

      {r && tab === "butce" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile label="Gerçekleşen gelir" value={fmtMoney(r.budget.income.actual)} hint={`Planlanan ${fmtMoney(r.budget.income.planned)}`} />
            <StatTile label="Gerçekleşen gider" value={fmtMoney(r.budget.expense.actual)} hint={`Planlanan ${fmtMoney(r.budget.expense.planned)}`} />
            <StatTile label="Kasa" value={fmtMoney(r.budget.balance.actual)} delta={{ text: r.budget.balance.actual >= 0 ? "Bütçe artıda" : "Bütçe açıkta", good: r.budget.balance.actual >= 0 }} />
            <StatTile label="Ayni destek" value={fmtMoney(r.budget.inKind)} hint="Kasaya katılmaz" />
          </div>
          {r.budget.lines.length === 0 ? <EmptyState icon={<Wallet className="size-7" />} title="Bütçe kaydı yok" action={<Link href={`/panel/butce?etkinlik=${eventId}`} className={buttonClass("primary")}>Bütçeyi oluştur</Link>}>Bu etkinlik için henüz gelir ya da gider girilmedi.</EmptyState> : (
            <div className="grid gap-6 xl:grid-cols-2">
              <ChartCard title="Giderler"><GroupedHBars caption="Gider kalemleri" series={["Planlanan", "Gerçekleşen"]} format={fmtMoney} rows={r.budget.lines.filter((l) => l.kind === "EXPENSE").map((l) => ({ label: l.name, values: [l.planned, l.actual], note: l.auto ? "otomatik" : undefined }))} /></ChartCard>
              <ChartCard title="Gelirler"><GroupedHBars caption="Gelir kalemleri" series={["Planlanan", "Gerçekleşen"]} format={fmtMoney} rows={r.budget.lines.filter((l) => l.kind === "INCOME").map((l) => ({ label: l.name, values: [l.planned, l.actual], note: l.auto ? "otomatik" : undefined }))} /></ChartCard>
            </div>
          )}
          <p className="text-sm text-muted">Kalem eklemek, envanter ve ikram planı için <Link href={`/panel/butce?etkinlik=${eventId}`} className="font-medium text-primary underline-offset-4 hover:underline">Bütçe ve kaynaklar</Link> sayfasını kullan.</p>
        </>
      )}

      {years && (
        years.length === 0 ? <EmptyState icon={<CalendarRange className="size-7" />} title="Karşılaştırılacak etkinlik yok">Yayınlanmış ya da arşivlenmiş etkinlikler burada karşılaştırılır.</EmptyState> : (
          <div className="grid gap-6 xl:grid-cols-2">
            <ChartCard title="Başvuru, kabul ve katılım" desc="Etkinlikler eskiden yeniye sıralıdır." className="xl:col-span-2">
              <Columns caption="Etkinliklere göre başvuru, kabul ve katılımcı" series={["Başvuru", "Kabul", "Katılımcı"]} rows={years.map((y) => ({ label: y.label, values: [y.applications, y.accepted, y.participants] }))} />
            </ChartCard>
            <ChartCard title="Takım ve yayınlanan oyun">
              <Columns caption="Etkinliklere göre takım ve oyun" series={["Takım", "Yayınlanan oyun"]} rows={years.map((y) => ({ label: y.label, values: [y.teams, y.games] }))} />
            </ChartCard>
            <ChartCard title="Ortalama devam oranı" desc="Katılımcıların ortalama devam oranı (%).">
              <HBars caption="Etkinliklere göre ortalama devam" unit="%" max={100} format={fmtPct} rows={years.map((y) => ({ label: y.label, value: y.attendance }))} />
            </ChartCard>
            <ChartCard title="Gelir ve gider" desc="Gerçekleşen tutarlar." className="xl:col-span-2">
              <Columns caption="Etkinliklere göre gelir ve gider" series={["Gelir", "Gider"]} format={fmtMoney} rows={years.map((y) => ({ label: y.label, values: [y.income, y.expense] }))} />
            </ChartCard>
            <ChartCard title="Tüm göstergeler" className="xl:col-span-2">
              <Table caption="Yıllar arası karşılaştırma" head={["Etkinlik", "Yıl", "Başvuru", "Kabul", "Kabul oranı", "Katılımcı", "Takım", "Oyun", "Ort. devam", "Eğitim (sa)", "Gelir", "Gider", "Kasa"]}
                rows={years.map((y) => [y.name, y.year, y.applications, y.accepted, fmtPct(y.acceptanceRate), y.participants, y.teams, y.games, fmtPct(y.attendance), y.trainingHours, fmtMoney(y.income), fmtMoney(y.expense), fmtMoney(y.balance)])} />
            </ChartCard>
          </div>
        )
      )}
    </div>
  );
}

function F({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-sm font-medium">{label}<span className="mt-1.5 block">{children}</span></label>;
}

function Table({ caption, head, rows }: { caption: string; head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-xs uppercase tracking-wider text-muted">
          <tr>{head.map((h, i) => <th key={h} scope="col" className={cn("border-b border-line pb-2 pr-4 font-semibold", i > 0 && "text-right")}>{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line/70">
          {rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => (j === 0 ? <th key={j} scope="row" className="py-2.5 pr-4 font-medium">{c}</th> : <td key={j} className="whitespace-nowrap py-2.5 pr-4 text-right tabular-nums">{c}</td>))}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
