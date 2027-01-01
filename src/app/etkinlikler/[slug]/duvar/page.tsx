import type { Metadata } from "next";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { appUrl } from "@/lib/email";
import { getPublicEventBySlug } from "@/server/services/events";
import { wallFeed } from "@/server/services/media";
import { EventScope } from "@/components/events/event-ui";
import { LiveWall } from "@/components/media/live-wall";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const e = await getPublicEventBySlug((await params).slug);
  return { title: e ? `${e.name} canlı duvar` : "Etkinlik bulunamadı", robots: { index: false } };
}

/** Salondaki büyük ekran için canlı paylaşım duvarı. Yalnızca herkese açık paylaşımlar gösterilir. */
export default async function WallPage({ params }: { params: Promise<{ slug: string }> }) {
  const event = await getPublicEventBySlug((await params).slug);
  if (!event) notFound();
  const shareUrl = appUrl("/panel/medya");
  const [initial, qrSvg] = await Promise.all([
    wallFeed(event.id),
    QRCode.toString(shareUrl, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } }),
  ]);
  return (
    <EventScope theme={event.activeTheme}>
      <LiveWall slug={event.slug} eventName={event.name} initial={initial} qrSvg={qrSvg} shareUrl={shareUrl} />
    </EventScope>
  );
}
