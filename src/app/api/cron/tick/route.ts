import { timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { runDueJobs } from "@/server/jobs";

export const dynamic = "force-dynamic";

/**
 * Dış zamanlayıcı (ör. barındırma sağlayıcısının cron özelliği) için tetikleyici.
 * CRON_SECRET tanımlı değilse adres yokmuş gibi davranır; tanımlıysa yalnızca
 * "Authorization: Bearer <CRON_SECRET>" başlığıyla çalışır (sabit zamanlı karşılaştırma).
 */
async function handle(req: Request) {
  const secret = env.CRON_SECRET;
  if (!secret) return new Response("Not found", { status: 404 });
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return new Response("Unauthorized", { status: 401 });
  return Response.json(await runDueJobs());
}

export const GET = handle;
export const POST = handle;
