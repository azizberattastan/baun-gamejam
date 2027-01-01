"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui/primitives";

/** Takım sayfasının sekmeleri. Etkin sekme adres çubuğundan belirlenir. */
export function TeamTabs({ teamId, tabs }: { teamId: string; tabs: { slug: string; label: string; badge?: number }[] }) {
  const path = usePathname();
  const base = `/panel/takimlar/${teamId}`;
  return (
    <nav aria-label="Takım bölümleri" className="-mx-1 flex gap-1 overflow-x-auto border-b border-line px-1">
      {tabs.map((t) => {
        const href = t.slug ? `${base}/${t.slug}` : base;
        const active = t.slug ? path.startsWith(href) : path === base;
        return (
          <Link
            key={t.slug}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex shrink-0 items-center gap-2 px-4 py-3 text-sm font-semibold transition-colors",
              active ? "text-primary after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary" : "text-muted hover:text-fg",
            )}
          >
            {t.label}
            {!!t.badge && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary/15 px-1.5 font-pixel text-sm leading-none text-primary">{t.badge}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
