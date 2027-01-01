import { apiRateLimit } from "@/lib/rate-limit";
import { clientInfo } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { wallFeed } from "@/server/services/media";

export const dynamic = "force-dynamic";

/** Canlı paylaşım duvarının veri kaynağı: etkinliğin herkese açık, görünür son paylaşımları. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  {
    // Herkese açık uç nokta: IP başına sınır (canlı duvar 10 saniyede bir sorar).
    const limited = await apiRateLimit("wall", (await clientInfo()).ip, 60, 60);
    if (limited) return limited;
  }
  const event = await db.event.findFirst({ where: { slug, status: { in: ["PUBLISHED", "ARCHIVED"] } }, select: { id: true } });
  if (!event) return Response.json({ items: [] }, { status: 404 });
  return Response.json({ items: await wallFeed(event.id) }, { headers: { "Cache-Control": "no-store" } });
}
