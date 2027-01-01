import { cn } from "@/components/ui/primitives";

/**
 * Küçük piksel çizimler: harf ızgarasından CSS ile üretilir (görsel dosyası yok, tema renklerini kullanır).
 *   # → ana renk, o → vurgu rengi, x → metin rengi, . → boş
 */
const SPRITES = {
  ghost: [
    "...######...", "..########..", ".##########.", ".##xx##xx##.", ".##xo##xo##.", ".##########.",
    "############", "############", "############", "############", "##.###.###.#", "#...#...#..#",
  ],
  invader: [
    "..#......#..", "...#....#...", "..########..", ".##.####.##.", "############", "#.########.#", "#.#......#.#", "...##..##...",
  ],
  heart: ["..##..##..", ".########.", "##########", "##########", ".########.", "..######..", "...####...", "....##...."],
  bug: [
    ".#......#.", "..#....#..", "..######..", ".##o##o##.", "##########", "#.######.#", "#.######.#", "..#....#..",
  ],
  trophy: ["##########", "#.######.#", "#.######.#", ".########.", "..######..", "...####...", "....##....", "...####...", "..######.."],
} as const;
const FILL = { "#": "var(--primary)", o: "var(--accent)", x: "var(--text)" } as const;

export function PixelSprite({ name, size = 8, className, label }: { name: keyof typeof SPRITES; size?: number; className?: string; label?: string }) {
  const rows = SPRITES[name];
  const cols = rows[0].length;
  return (
    <svg viewBox={`0 0 ${cols} ${rows.length}`} width={cols * size} height={rows.length * size} shapeRendering="crispEdges" className={cn("max-w-full", className)} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {rows.flatMap((row, y) => [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={FILL[c as keyof typeof FILL]} />)))}
    </svg>
  );
}
