import { apiRateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/auth/session";
import { CERTIFICATE_KINDS, type CertificateKindKey } from "@/lib/certificate-rules";
import { pdfResponse } from "@/lib/http";
import { previewPdf } from "@/server/services/certificates";

export const dynamic = "force-dynamic";

/** Kayıtlı şablonun örnek verilerle ön izlemesi (organizatör). */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  const q = new URL(req.url).searchParams;
  const kind = q.get("tur") as CertificateKindKey;
  if (!user || user.mustChangePassword || !CERTIFICATE_KINDS.includes(kind)) return new Response("Not found", { status: 404 });
  {
    const limited = await apiRateLimit("certificate-pdf", user.id, 40, 60);
    if (limited) return limited;
  }
  return pdfResponse(() => previewPdf(user, q.get("etkinlik") ?? "", kind), false);
}
