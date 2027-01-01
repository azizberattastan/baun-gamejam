import { cn } from "@/components/ui/primitives";

/** Takım rozeti: logo yoksa adın baş harfleri. */
export function TeamBadge({ name, logoUrl, small }: { name: string; logoUrl: string | null; small?: boolean }) {
  const size = small ? "size-9 text-base" : "size-14 text-2xl";
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- harici, önceden bilinmeyen alan adları; next/image uzak kalıp ister
    return <img src={logoUrl} alt="" className={cn(size, "shrink-0 rounded-lg border border-line object-cover")} referrerPolicy="no-referrer" loading="lazy" />;
  }
  const initials = name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return <span className={cn(size, "grid shrink-0 place-items-center rounded-lg bg-gradient-to-br from-primary to-accent font-pixel text-white")} aria-hidden>{initials}</span>;
}
