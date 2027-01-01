import type { ReactNode } from "react";
import { cn } from "@/components/ui/primitives";

/**
 * Grafik bileşenleri (sunucuda çizilir; JavaScript gerektirmez).
 * Kurallar: renk yalnızca işaretlerde, metin her zaman metin renginde; ince çubuklar (en çok 24px),
 * veri ucunda 4px yuvarlama, dokunan işaretler arasında 2px boşluk, silik ızgara. Her grafiğin altında
 * "tablo olarak göster" seçeneği vardır; fareyle üzerine gelince ve klavye odağında değer balonu açılır.
 * Seri renkleri globals.css içindeki --series-N değişkenleridir (iki temada da renk körlüğü denetiminden geçti).
 */

export const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)", "var(--series-6)"];
const nf = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
export const fmtNum = (n: number) => nf.format(n);
export const fmtPct = (n: number) => `%${nf.format(n)}`;
/** Eksen için kısa yazım: 12.500 → 12,5 B */
export const fmtCompact = (n: number) => (Math.abs(n) >= 1_000_000 ? `${nf.format(n / 1_000_000)} Mn` : Math.abs(n) >= 10_000 ? `${nf.format(n / 1000)} B` : nf.format(n));

/** Eksen üst sınırı: 1, 2, 2.5, 5 × 10ⁿ basamaklarına yuvarlanır. */
export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= v) return m * pow;
  return 10 * pow;
}

export function ChartCard({ title, desc, children, className, action }: { title: string; desc?: string; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section className={cn("viz min-w-0 rounded-2xl border border-line bg-surface p-5 sm:p-6", className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-base">{title}</h3>
          {desc && <p className="mt-0.5 text-xs text-muted">{desc}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Legend({ items }: { items: string[] }) {
  return (
    <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Gösterge">
      {items.map((name, i) => (
        <li key={name} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[2px]" style={{ background: SERIES[i] }} aria-hidden /> {name}
        </li>
      ))}
    </ul>
  );
}

/** Grafiğin erişilebilir eşi: aynı veriler tablo olarak. */
export function TableView({ columns, rows, caption }: { columns: string[]; rows: (string | number)[][]; caption: string }) {
  return (
    <details className="mt-4 text-sm">
      <summary className="cursor-pointer text-xs font-medium text-muted hover:text-fg">Tablo olarak göster</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="text-xs uppercase tracking-wider text-muted">
            <tr>{columns.map((c, i) => <th key={c} scope="col" className={cn("border-b border-line py-1.5 pr-4 font-semibold", i > 0 && "text-right")}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-line/60">
                {r.map((c, j) => (j === 0 ? <th key={j} scope="row" className="py-1.5 pr-4 font-normal">{c}</th> : <td key={j} className="py-1.5 pr-4 text-right tabular-nums">{c}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Tip({ children, align = "left" }: { children: ReactNode; align?: "left" | "center" }) {
  return (
    <span role="tooltip" className={cn(
      "pointer-events-none absolute bottom-full z-20 mb-1.5 hidden whitespace-nowrap rounded-lg border border-line-strong bg-bg-elev px-2.5 py-1.5 text-xs shadow-lg group-hover/mark:block group-focus-visible/mark:block",
      align === "center" ? "left-1/2 -translate-x-1/2" : "left-0",
    )}>
      {children}
    </span>
  );
}

// ─────────────────────────── Sayı kutusu ve gösterge ───────────────────────────

export function StatTile({ label, value, hint, delta, icon }: { label: string; value: ReactNode; hint?: ReactNode; delta?: { text: string; good: boolean | null }; icon?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-5">
      <p className="flex items-center gap-2 text-sm text-muted">{icon}{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight">{value}</p>
      {delta && (
        <p className={cn("mt-1 text-xs font-medium", delta.good === null ? "text-muted" : delta.good ? "text-success" : "text-danger")}>
          <span aria-hidden>{delta.good === null ? "• " : delta.good ? "▲ " : "▼ "}</span>{delta.text}
        </p>
      )}
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** Bir oranın sınıra karşı durumu. Dolgu rengi durumu taşır; yanında her zaman yazıyla değer vardır. */
export function Meter({ label, value, max, text, tone = "primary" }: { label: string; value: number; max: number; text: string; tone?: "primary" | "success" | "warning" | "danger" }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const color = { primary: "var(--series-1)", success: "var(--success)", warning: "var(--warning)", danger: "var(--danger)" }[tone];
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <span>{label}</span>
        <span className="font-medium tabular-nums">{text}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full" style={{ background: `color-mix(in oklab, ${color} 18%, transparent)` }} role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={`${label}: ${text}`}>
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}

// ─────────────────────────── Yatay çubuklar ───────────────────────────

export type BarRow = { label: string; value: number; note?: string };

/** Sıralı yatay çubuklar (tek seri, tek renk): büyüklük karşılaştırması. */
export function HBars({ rows, format = fmtNum, unit, caption, max, emptyText = "Gösterilecek veri yok." }: { rows: BarRow[]; format?: (n: number) => string; unit: string; caption: string; max?: number; emptyText?: string }) {
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted">{emptyText}</p>;
  const top = max ?? Math.max(...rows.map((r) => r.value), 0);
  const total = rows.reduce((s, r) => s + r.value, 0);
  return (
    <>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.label} tabIndex={0} className="group/mark relative grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary sm:grid-cols-[minmax(0,14rem)_1fr_auto]">
            <span className="truncate text-sm" title={r.label}>{r.label}</span>
            <span className="h-4 border-l border-line-strong">
              <span className="block h-full rounded-r-[4px] transition-opacity group-hover/mark:opacity-80" style={{ width: `${top > 0 ? (r.value / top) * 100 : 0}%`, minWidth: r.value > 0 ? 2 : 0, background: SERIES[0] }} />
            </span>
            <span className="min-w-10 text-right text-sm font-medium tabular-nums">{format(r.value)}</span>
            <Tip><b className="font-semibold">{format(r.value)}</b> {unit} · {r.label}{max === undefined && total > 0 ? ` · payı ${fmtPct((r.value / total) * 100)}` : ""}{r.note ? ` · ${r.note}` : ""}</Tip>
          </li>
        ))}
      </ul>
      <TableView caption={caption} columns={["", unit]} rows={rows.map((r) => [r.label, format(r.value)])} />
    </>
  );
}

/** Aynı satırda iki-üç serinin karşılaştırması (ör. planlanan / gerçekleşen). */
export function GroupedHBars({ rows, series, format = fmtNum, caption }: { rows: { label: string; values: number[]; note?: string }[]; series: string[]; format?: (n: number) => string; caption: string }) {
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted">Gösterilecek veri yok.</p>;
  const top = Math.max(...rows.flatMap((r) => r.values), 0);
  return (
    <>
      <Legend items={series} />
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(0,8rem)_1fr] items-center gap-3 sm:grid-cols-[minmax(0,11rem)_1fr]">
            <span className="text-sm leading-tight">
              <span className="block truncate" title={r.label}>{r.label}</span>
              {r.note && <span className="block truncate text-[11px] text-muted">{r.note}</span>}
            </span>
            <span className="space-y-[2px] border-l border-line-strong">
              {r.values.map((v, i) => (
                <span key={i} tabIndex={0} className="group/mark relative flex items-center gap-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-primary">
                  <span className="block h-3 rounded-r-[4px] transition-opacity group-hover/mark:opacity-80" style={{ width: `calc((100% - 6.5rem) * ${top > 0 ? v / top : 0})`, minWidth: v > 0 ? 2 : 0, background: SERIES[i] }} />
                  <span className="text-xs font-medium tabular-nums">{format(v)}</span>
                  <Tip><b className="font-semibold">{format(v)}</b> · {series[i]} · {r.label}</Tip>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <TableView caption={caption} columns={["", ...series]} rows={rows.map((r) => [r.label, ...r.values.map(format)])} />
    </>
  );
}

// ─────────────────────────── Sütunlar (zaman / yıl karşılaştırması) ───────────────────────────

export function Columns({ rows, series, format = fmtNum, caption, height = 180 }: { rows: { label: string; values: number[] }[]; series: string[]; format?: (n: number) => string; caption: string; height?: number }) {
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted">Gösterilecek veri yok.</p>;
  const top = niceMax(Math.max(...rows.flatMap((r) => r.values), 0));
  const ticks = [1, 0.5, 0];
  return (
    <>
      {series.length > 1 && <Legend items={series} />}
      <div className="flex gap-2">
        <div className="relative w-10 shrink-0 text-right text-[11px] tabular-nums text-muted" style={{ height }} aria-hidden>
          {ticks.map((t) => <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - t) * 100}%` }}>{fmtCompact(top * t)}</span>)}
        </div>
        <div className="min-w-0 flex-1 overflow-x-auto">
          <div className="relative min-w-max">
            <div className="absolute inset-x-0 top-0" style={{ height }} aria-hidden>
              {ticks.map((t) => <span key={t} className="absolute inset-x-0 border-t border-line/70" style={{ top: `${(1 - t) * 100}%` }} />)}
            </div>
            <ul className="relative flex items-end justify-around gap-4 px-2" style={{ height }}>
              {rows.map((r) => (
                <li key={r.label} className="flex h-full min-w-12 flex-1 items-end justify-center gap-[2px]">
                  {r.values.map((v, i) => (
                    <span key={i} tabIndex={0} className="group/mark relative flex h-full w-full max-w-6 items-end outline-none">
                      <span className="block w-full rounded-t-[4px] transition-opacity group-hover/mark:opacity-80 group-focus-visible/mark:ring-2 group-focus-visible/mark:ring-primary" style={{ height: `${top > 0 ? (v / top) * 100 : 0}%`, minHeight: v > 0 ? 2 : 0, background: SERIES[i] }} />
                      <Tip align="center"><b className="font-semibold">{format(v)}</b>{series.length > 1 ? ` · ${series[i]}` : ""} · {r.label}</Tip>
                    </span>
                  ))}
                </li>
              ))}
            </ul>
            <ul className="flex justify-around gap-4 border-t border-line-strong px-2 pt-1.5" aria-hidden>
              {rows.map((r) => <li key={r.label} className="min-w-12 flex-1 text-center text-[11px] leading-tight text-muted">{r.label}</li>)}
            </ul>
          </div>
        </div>
      </div>
      <TableView caption={caption} columns={["", ...series]} rows={rows.map((r) => [r.label, ...r.values.map(format)])} />
    </>
  );
}

// ─────────────────────────── Bütünün parçaları ───────────────────────────

/** Tek bütünün en çok 6 parçaya bölünüşü. Payı sığan parçanın içine yazılır; adlar göstergededir. */
export function SegmentedBar({ parts, format = fmtNum, caption }: { parts: { label: string; value: number }[]; format?: (n: number) => string; caption: string }) {
  const live = parts.filter((p) => p.value > 0);
  const total = live.reduce((s, p) => s + p.value, 0);
  if (total === 0) return <p className="py-6 text-center text-sm text-muted">Gösterilecek veri yok.</p>;
  // Renk parçanın kendisine bağlıdır (sıfır olan parça atlansa da diğerlerinin rengi değişmez).
  const color = (label: string) => SERIES[parts.findIndex((p) => p.label === label) % SERIES.length];
  return (
    <>
      <div className="flex h-7 gap-[2px]" role="img" aria-label={`${caption}: ${live.map((p) => `${p.label} ${format(p.value)}`).join(", ")}`}>
        {live.map((p) => {
          const share = (p.value / total) * 100;
          return (
            <span key={p.label} tabIndex={0} className="group/mark relative flex min-w-[3px] items-center rounded-[4px] px-2 text-xs font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-primary" style={{ width: `${share}%`, background: color(p.label) }}>
              {share >= 12 && <span aria-hidden>{fmtPct(Math.round(share))}</span>}
              <Tip><span className="font-normal text-fg"><b className="font-semibold">{format(p.value)}</b> · {p.label} · {fmtPct(share)}</span></Tip>
            </span>
          );
        })}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {parts.map((p) => (
          <li key={p.label} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[2px]" style={{ background: color(p.label) }} aria-hidden /> {p.label} <b className="font-medium text-fg">{format(p.value)}</b>
          </li>
        ))}
      </ul>
    </>
  );
}
