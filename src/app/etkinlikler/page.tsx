import Link from "next/link";
import { Archive, Gamepad2 } from "lucide-react";
import { connection } from "next/server";
import { cachedPublicEvents } from "@/server/public-data";
import { EventCard } from "@/components/events/event-ui";
import { EmptyState, cn } from "@/components/ui/primitives";

export const metadata = { title: "Etkinlikler" };
// Sayfa her istekte işlenir (connection); herkese açık sorgular kısa süreli veri önbelleğinden gelir (src/server/public-data.ts).

const TABS = [
  { key: "tum", label: "Tümü" },
  { key: "aktif", label: "Aktif" },
  { key: "arsiv", label: "Arşiv" },
] as const;

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ durum?: string; yil?: string }> }) {
  const sp = await searchParams;
  const tab = TABS.some((t) => t.key === sp.durum) ? sp.durum! : "tum";
  await connection();
  const all = await cachedPublicEvents();
  const years = [...new Set(all.map((e) => e.year))].sort((a, b) => b - a);
  const year = Number(sp.yil) || null;
  const events = all.filter(
    (e) =>
      (tab === "tum" || (tab === "aktif" ? e.status === "PUBLISHED" : e.status === "ARCHIVED")) && (!year || e.year === year),
  );
  const qs = (p: Record<string, string | null>) => {
    const u = new URLSearchParams();
    const merged = { durum: tab, yil: year ? String(year) : null, ...p };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "durum" && v === "tum")) u.set(k, v);
    const s = u.toString();
    return s ? `?${s}` : "";
  };

  return (
    <div className="relative">
      <div className="bg-grid hero-glow absolute inset-x-0 top-0 -z-10 h-80 [mask-image:linear-gradient(black,transparent)]" aria-hidden />
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <p lang="en" className="pixel-label text-accent">Select level</p>
        <h1 className="mt-3 font-display text-4xl font-bold tracking-tight sm:text-5xl">Etkinlikler</h1>
        <p className="mt-3 max-w-2xl text-lg text-muted">Başvurusu açık etkinliklere katıl, geçmiş jam&apos;lerin oyunlarına ve sonuçlarına göz at.</p>

        <div className="mt-10 flex flex-wrap items-center gap-3">
          <nav aria-label="Durum filtresi" className="inline-flex rounded-lg border border-line bg-surface p-1">
            {TABS.map((t) => (
              <Link
                key={t.key}
                href={`/etkinlikler${qs({ durum: t.key })}`}
                aria-current={tab === t.key ? "page" : undefined}
                className={cn(
                  "rounded-md px-4 py-2 text-sm font-semibold transition-colors",
                  tab === t.key ? "bg-primary text-primary-ink" : "text-muted hover:text-fg",
                )}
              >
                {t.label}
              </Link>
            ))}
          </nav>
          <nav aria-label="Yıl filtresi" className="flex flex-wrap gap-2">
            <Link href={`/etkinlikler${qs({ yil: null })}`} className={cn("rounded-md border px-3 py-2 text-sm font-medium", !year ? "border-primary text-primary" : "border-line text-muted hover:text-fg")}>
              Tüm yıllar
            </Link>
            {years.map((y) => (
              <Link key={y} href={`/etkinlikler${qs({ yil: String(y) })}`} className={cn("rounded-md border px-3 py-2 font-pixel text-base", year === y ? "border-primary text-primary" : "border-line text-muted hover:text-fg")}>
                {y}
              </Link>
            ))}
          </nav>
        </div>

        <div className="mt-10">
          {events.length ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {events.map((e) => (
                <EventCard key={e.id} event={e} />
              ))}
            </div>
          ) : (
            <EmptyState icon={tab === "arsiv" ? <Archive className="size-7" /> : <Gamepad2 className="size-7" />} title="Bu filtrede etkinlik bulunamadı">
              Farklı bir yıl ya da durum seçmeyi dene.
            </EmptyState>
          )}
        </div>
      </div>
    </div>
  );
}
