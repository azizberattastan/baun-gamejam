import Link from "next/link";

/** Piksel oyun kolu logosu (SVG, renkleri temadan alır). */
export function LogoMark({ className = "size-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden>
      <rect x="2" y="5" width="12" height="7" fill="var(--primary)" />
      <rect x="1" y="6" width="1" height="5" fill="var(--primary)" />
      <rect x="14" y="6" width="1" height="5" fill="var(--primary)" />
      <rect x="1" y="11" width="3" height="2" fill="var(--primary)" />
      <rect x="12" y="11" width="3" height="2" fill="var(--primary)" />
      {/* d-pad */}
      <rect x="4" y="7" width="1" height="3" fill="var(--bg)" />
      <rect x="3" y="8" width="3" height="1" fill="var(--bg)" />
      {/* butonlar */}
      <rect x="10" y="7" width="1" height="1" fill="var(--accent)" />
      <rect x="12" y="8" width="1" height="1" fill="var(--accent)" />
      <rect x="10" y="9" width="1" height="1" fill="var(--bg)" />
      <rect x="11" y="8" width="1" height="1" fill="var(--bg)" opacity="0" />
      <rect x="6" y="3" width="1" height="2" fill="var(--accent)" />
      <rect x="9" y="3" width="1" height="2" fill="var(--accent)" />
    </svg>
  );
}

export function Logo() {
  return (
    <Link href="/" className="group flex items-center gap-2.5" aria-label="BAÜN Game Jam ana sayfa">
      <LogoMark className="size-8 shrink-0 transition-transform group-hover:-rotate-6 sm:size-9" />
      <span className="leading-none max-[359px]:hidden">
        <span className="block whitespace-nowrap font-display text-[0.95rem] font-bold tracking-tight sm:text-[1.05rem]">BAÜN Game Jam</span>
        <span className="pixel-label mt-1 hidden whitespace-nowrap text-[0.85rem] text-muted xl:block">Oyun Geliştirme Kampı</span>
      </span>
    </Link>
  );
}
