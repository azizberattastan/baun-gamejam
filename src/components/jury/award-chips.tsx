import { Heart, Medal, Sparkles, Trophy } from "lucide-react";
import { placeLabel, type AwardKindRule } from "@/lib/jury-rules";
import { cn } from "@/components/ui/primitives";

export type AwardChip = { category: string; kind: AwardKindRule; place: number };

const ICON = { RANKING: Trophy, CRITERION: Medal, PUBLIC_VOTE: Heart, SPECIAL: Sparkles } as const;

export const awardText = (a: AwardChip) => (a.kind === "RANKING" ? placeLabel(a.place) : a.category);

/** Oyunun kazandığı ödüller (yalnızca açıklanmış sonuçlar için veri gelir). */
export function AwardChips({ awards, className }: { awards: AwardChip[]; className?: string }) {
  if (awards.length === 0) return null;
  return (
    <ul className={cn("flex flex-wrap gap-2", className)} aria-label="Ödüller">
      {awards.map((a, i) => {
        const Icon = ICON[a.kind];
        return (
          <li key={i} className="inline-flex items-center gap-1.5 rounded-md border border-warning/50 bg-warning/12 px-2.5 py-1 text-sm font-semibold text-warning">
            <Icon className="size-4" aria-hidden /> {awardText(a)}
          </li>
        );
      })}
    </ul>
  );
}
