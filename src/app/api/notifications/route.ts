import { apiRateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/auth/session";
import { unreadSummary } from "@/server/services/notifications";

export const dynamic = "force-dynamic";

/** Başlıktaki bildirim zili için: oturumdaki kullanıcının okunmamış sayısı ve son bildirimleri. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ unread: 0, items: [] }, { status: 401, headers: { "Cache-Control": "no-store" } });
  {
    const limited = await apiRateLimit("notifications", user.id, 120, 60);
    if (limited) return limited;
  }
  return Response.json(await unreadSummary(user.id), { headers: { "Cache-Control": "no-store" } });
}
