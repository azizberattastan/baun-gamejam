import Link from "next/link";
import { LifeBuoy } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { listSupport } from "@/server/services/jam";
import { eventsWithRole } from "@/server/services/training";
import { SupportThread } from "@/components/jam/support-thread";
import { Badge, EmptyState, cn } from "@/components/ui/primitives";

export const metadata = { title: "Destek talepleri" };
export const dynamic = "force-dynamic";

/** Eğitmen, yardımcı eğitmen ve organizatörler için etkinliğin tüm destek talepleri. */
export default async function SupportInbox({ searchParams }: { searchParams: Promise<{ etkinlik?: string }> }) {
  const user = await requireActiveUser("/panel/destek");
  const staffEvents = new Set(user.memberships.filter((m) => ["ORGANIZER", "INSTRUCTOR", "ASSISTANT_INSTRUCTOR"].includes(m.role)).map((m) => m.eventId));
  const events = (await eventsWithRole(user)).filter((e) => user.isSystemAdmin || staffEvents.has(e.id));
  if (events.length === 0) {
    return <EmptyState icon={<LifeBuoy className="size-7" />} title="Bu sayfaya erişimin yok">Destek taleplerini eğitmenler ve organizatörler görür. Takımınla ilgili talepler için takım sayfandaki Destek sekmesini kullan.</EmptyState>;
  }
  const sp = await searchParams;
  const eventId = events.find((e) => e.id === sp.etkinlik)?.id ?? events[0].id;
  const requests = await listSupport(user, eventId);
  const open = requests.filter((r) => r.status !== "RESOLVED").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p lang="en" className="pixel-label text-accent">Help desk</p>
          <h1 className="mt-2 font-display text-3xl">Destek talepleri</h1>
          <p className="mt-1 text-muted">Takımların eğitmenlerden istediği yardımlar.</p>
        </div>
        <Badge tone={open ? "warning" : "success"}>{open ? `${open} açık talep` : "Açık talep yok"}</Badge>
      </div>
      <nav aria-label="Etkinlik seçimi" className="flex flex-wrap gap-2">
        {events.map((e) => (
          <Link key={e.id} href={`/panel/destek?etkinlik=${e.id}`} aria-current={e.id === eventId ? "page" : undefined}
            className={cn("rounded-lg border px-3 py-2 text-sm font-medium", e.id === eventId ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
            {e.name}
          </Link>
        ))}
      </nav>
      {requests.length ? (
        <div className="space-y-4">
          {requests.map((r) => <SupportThread key={r.id} item={r} staff canReply />)}
        </div>
      ) : (
        <EmptyState icon={<LifeBuoy className="size-7" />} title="Henüz destek talebi yok">Takımlar yardım istediğinde burada görünür ve e-postayla haber verilir.</EmptyState>
      )}
    </div>
  );
}
