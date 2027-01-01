"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Camera, ClipboardList, Coins, FileBadge, Gamepad2, Gavel, GraduationCap, LayoutDashboard, LifeBuoy, Lightbulb, Mail, Medal, Megaphone, Radar, Settings2, SlidersHorizontal, Trophy, UserCog, Users, UsersRound, Wallet, BarChart3 } from "lucide-react";
import { cn } from "@/components/ui/primitives";

const ICONS = { dashboard: LayoutDashboard, clipboard: ClipboardList, gamepad: Gamepad2, user: UserCog, trophy: Trophy, settings: Settings2, school: GraduationCap, coins: Coins, idea: Lightbulb, team: UsersRound, radar: Radar, help: LifeBuoy, gavel: Gavel, medal: Medal, bell: Bell, megaphone: Megaphone, mail: Mail, camera: Camera, badge: FileBadge, sliders: SlidersHorizontal, users: Users, wallet: Wallet, chart: BarChart3 };

type Item = { href: string; label: string; icon: keyof typeof ICONS };

/**
 * Panel menüsü. Geniş ekranda bölüm başlıklı dikey liste; dar ekranda yatay kaydırılan tek şerit
 * (bölüm başlıkları ince ayraç olur). Etkin sayfa aria-current ile işaretlenir.
 */
export function PanelNav({ groups }: { groups: { title: string; items: Item[] }[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Panel menüsü" className="no-scrollbar mt-5 flex gap-1 overflow-x-auto border-t border-line pt-4 lg:flex-col lg:gap-0 lg:overflow-visible">
      {groups.map((g, gi) => (
        <div key={g.title} className="flex shrink-0 gap-1 lg:block" role="group" aria-label={g.title}>
          {gi > 0 && <span className="mx-1 w-px shrink-0 self-stretch bg-line lg:hidden" aria-hidden />}
          <p className={cn("pixel-label hidden px-3 pb-1.5 text-[0.8rem] text-muted lg:block", gi > 0 && "mt-4")} aria-hidden>{g.title}</p>
          {g.items.map((it) => {
            const Icon = ICONS[it.icon];
            const active = it.href === "/panel" ? path === "/panel" : path.startsWith(it.href);
            return (
              <Link
                key={it.href}
                href={it.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active ? "bg-primary/12 text-primary" : "text-muted hover:bg-surface-2 hover:text-fg",
                )}
              >
                {active && <span className="absolute inset-y-2 left-0 hidden w-0.5 rounded-full bg-primary lg:block" aria-hidden />}
                <Icon className="size-4" aria-hidden /> {it.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
