import "server-only";
import { AppError } from "@/lib/errors";

/**
 * Çerezle kimlik doğrulayan POST rotaları için CSRF koruması: isteğin Origin başlığı sitenin
 * kendi adresi olmalıdır. (Server Action'larda bu kontrolü Next.js kendisi yapar; elle yazılan
 * route handler'larda biz yaparız. Oturum çerezinin SameSite=Lax olması ikinci savunma hattıdır.)
 */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** PDF yanıtı: beklenen hatalar durum koduyla döner; belge kişisel veri içerdiği için önbelleklenmez. */
export async function pdfResponse(make: () => Promise<{ pdf: Buffer; filename: string }>, download: boolean): Promise<Response> {
  try {
    const { pdf, filename } = await make();
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    // Yetkisiz istekte belgenin varlığı da açıklanmaz
    if (e instanceof AppError) return e.status === 410 ? new Response(e.publicMessage, { status: 410, headers: { "Content-Type": "text/plain; charset=utf-8" } }) : new Response("Not found", { status: 404 });
    console.error("[pdf]", e);
    return new Response("Belge oluşturulamadı.", { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}
