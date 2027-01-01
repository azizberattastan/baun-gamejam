"use client";

import { useEffect, useState } from "react";
import { cn } from "./primitives";

function parts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { gün: Math.floor(s / 86400), saat: Math.floor((s % 86400) / 3600), dk: Math.floor((s % 3600) / 60), sn: s % 60 };
}

/** Sunucu zamanıyla başlar (hydration uyumsuzluğu olmaz), sonra her saniye güncellenir. */
export function Countdown({ target, serverNow, compact }: { target: string; serverNow: number; compact?: boolean }) {
  const t = new Date(target).getTime();
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const offset = Date.now() - serverNow;
    const id = setInterval(() => setNow(Date.now() - offset), 1000);
    return () => clearInterval(id);
  }, [serverNow]);

  const p = parts(t - now);
  const entries = Object.entries(p) as [string, number][];
  return (
    <div className={cn("flex", compact ? "gap-1.5" : "gap-2 sm:gap-3")} role="timer" aria-live="off">
      {entries.map(([label, v]) => (
        <div
          key={label}
          className={cn(
            "flex flex-col items-center rounded-lg border border-line-strong bg-bg-elev/80 backdrop-blur",
            compact ? "min-w-12 px-2 py-1.5" : "min-w-16 px-3 py-2.5 sm:min-w-20",
          )}
        >
          <span className={cn("font-display tabular-nums text-fg", compact ? "text-base" : "text-2xl sm:text-3xl")} suppressHydrationWarning>
            {String(v).padStart(2, "0")}
          </span>
          <span className="mt-1 text-[0.65rem] font-semibold uppercase tracking-widest text-muted">{label}</span>
        </div>
      ))}
    </div>
  );
}
