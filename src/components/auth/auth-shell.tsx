import type { ReactNode } from "react";
import { LogoMark } from "@/components/layout/logo";

/** Giriş/kayıt sayfalarının ortak "oyun başlangıç ekranı" çerçevesi. */
export function AuthShell({ kicker, title, subtitle, children, footer }: { kicker: string; title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="relative overflow-hidden">
      <div className="bg-grid hero-glow absolute inset-0 -z-10" aria-hidden />
      <div className="mx-auto grid min-h-[calc(100dvh-4rem)] max-w-6xl items-center gap-12 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_440px]">
        <div className="hidden lg:block">
          <p lang="en" className="pixel-label text-accent">{kicker}</p>
          <h1 className="mt-4 font-display text-5xl font-bold leading-[1.05] tracking-tight">{title}</h1>
          {subtitle && <p className="mt-5 max-w-md text-lg text-muted">{subtitle}</p>}
          <div className="mt-10 flex items-end gap-4" aria-hidden>
            <LogoMark className="float size-24" />
            <div lang="en" className="pixel-label pb-3 text-muted">
              Player 1 ready<span className="blink">_</span>
            </div>
          </div>
        </div>
        <div>
          <div className="mb-6 lg:hidden">
            <p lang="en" className="pixel-label text-accent">{kicker}</p>
            <h1 className="mt-3 font-display text-3xl font-bold tracking-tight">{title}</h1>
          </div>
          <div className="hud-frame dark:drop-shadow-[0_0_24px_color-mix(in_oklab,var(--primary)_25%,transparent)]">
            <div className="hud p-6 sm:p-8">{children}</div>
          </div>
          {footer && <div className="mt-6 text-center text-sm text-muted">{footer}</div>}
        </div>
      </div>
    </div>
  );
}
