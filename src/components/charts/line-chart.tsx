"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Tek serili zaman çizgisi. Fare (ya da ok tuşları) dikey bir kılavuz çizgisini en yakın güne taşır
 * ve o günün değerini gösterir; kullanıcının 2 piksellik çizgiye nişan alması gerekmez.
 * Aynı veriler grafiğin altındaki tabloda da vardır.
 */
export function LineChart({ points, unit, height = 200 }: { points: { label: string; value: number }[]; unit: string; height?: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (points.length < 2) return <p className="py-6 text-center text-sm text-muted">Çizgi için en az iki günlük veri gerekli.</p>;

  const pad = { l: 34, r: 14, t: 12, b: 24 };
  const top = niceMax(Math.max(...points.map((p) => p.value)));
  const iw = width - pad.l - pad.r, ih = height - pad.t - pad.b;
  const x = (i: number) => pad.l + (i / (points.length - 1)) * iw;
  const y = (v: number) => pad.t + ih - (v / top) * ih;
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const every = Math.ceil(points.length / Math.max(2, Math.floor(iw / 56)));
  const peak = points.reduce((m, p, i) => (p.value > points[m].value ? i : m), 0);
  const pick = (clientX: number) => {
    const rect = wrap.current!.getBoundingClientRect();
    const i = Math.round(((clientX - rect.left - pad.l) / iw) * (points.length - 1));
    setActive(Math.min(points.length - 1, Math.max(0, i)));
  };
  const a = active === null ? null : points[active];

  return (
    <div ref={wrap} className="relative" tabIndex={0} role="img" aria-label={`Günlük ${unit}: en yüksek ${points[peak].value} (${points[peak].label}), toplam ${points.reduce((s, p) => s + p.value, 0)}`}
      onPointerMove={(e) => pick(e.clientX)} onPointerLeave={() => setActive(null)} onBlur={() => setActive(null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") setActive((v) => Math.min(points.length - 1, (v ?? -1) + 1));
        if (e.key === "ArrowLeft") setActive((v) => Math.max(0, (v ?? points.length) - 1));
      }}>
      <svg width={width} height={height} className="block max-w-full" aria-hidden>
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={width - pad.r} y1={y(top * t)} y2={y(top * t)} stroke="var(--border)" strokeWidth={1} />
            <text x={pad.l - 6} y={y(top * t) + 3.5} textAnchor="end" fontSize={11} fill="var(--muted)" style={{ fontVariantNumeric: "tabular-nums" }}>{Math.round(top * t * 10) / 10}</text>
          </g>
        ))}
        {points.map((p, i) => (i % every === 0 || i === points.length - 1) && (i === points.length - 1 || points.length - 1 - i >= every * 0.6) && (
          <text key={i} x={x(i)} y={height - 6} textAnchor="middle" fontSize={11} fill="var(--muted)">{p.label}</text>
        ))}
        <path d={`${path} L${x(points.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill="var(--series-1)" opacity={0.1} />
        <path d={path} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {/* Yalnızca en yüksek gün doğrudan etiketlenir */}
        <circle cx={x(peak)} cy={y(points[peak].value)} r={4} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} />
        {active === null && <text x={Math.min(width - pad.r - 4, Math.max(pad.l + 14, x(peak)))} y={Math.max(11, y(points[peak].value) - 9)} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--text)">{points[peak].value}</text>}
        {a && active !== null && (
          <g>
            <line x1={x(active)} x2={x(active)} y1={pad.t} y2={pad.t + ih} stroke="var(--border-strong)" strokeWidth={1} />
            <circle cx={x(active)} cy={y(a.value)} r={4.5} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} />
          </g>
        )}
      </svg>
      {a && active !== null && (
        <div className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-lg border border-line-strong bg-bg-elev px-2.5 py-1.5 text-xs shadow-lg"
          style={{ left: Math.min(width - 120, Math.max(0, x(active) + 10)) }}>
          <b className="font-semibold">{a.value}</b> {unit} · {a.label}
        </div>
      )}
    </div>
  );
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= v) return m * pow;
  return 10 * pow;
}
