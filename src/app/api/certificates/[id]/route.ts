import { apiRateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/auth/session";
import { pdfResponse } from "@/lib/http";
import { certificatePdf } from "@/server/services/certificates";

export const dynamic = "force-dynamic";

/** Belge PDF'i. Yalnızca belgenin sahibi ve etkinliğin organizatörü; başkasına belge "yok"tur. `?indir=1` dosya olarak indirir. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Not found", { status: 404 });
  {
    const limited = await apiRateLimit("certificate-pdf", user.id, 40, 60);
    if (limited) return limited;
  }
  const { id } = await params;
  return pdfResponse(() => certificatePdf(user, id), new URL(req.url).searchParams.has("indir"));
}
