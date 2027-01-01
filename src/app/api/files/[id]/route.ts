import { NextResponse } from "next/server";
import { getCurrentUser, clientInfo } from "@/lib/auth/session";
import { readPrivateFile } from "@/lib/files";
import { audit } from "@/lib/audit";
import { apiRateLimit } from "@/lib/rate-limit";
import { privateFileFor } from "@/server/services/file-access";

/**
 * Özel dosya indirme (transkript). Erişim kuralı `privateFileFor` içindedir (kabul testi 06).
 * Yetkisiz isteklere 404 dönülür; dosyanın varlığı bile sızdırılmaz. Başkasının dosyasını açan
 * organizatör/yönetici denetim kaydına yazılır.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Not found", { status: 404 });
  const limited = await apiRateLimit("file", user.id, 60, 60);
  if (limited) return limited;

  const file = await privateFileFor(user, id);
  if (!file) return new NextResponse("Not found", { status: 404 });
  const data = await readPrivateFile(file.storedName).catch(() => null);
  if (!data) return new NextResponse("Not found", { status: 404 });
  if (!file.viaOwnership) {
    const { ip } = await clientInfo();
    await audit({ actorId: user.id, action: "file.read", entity: "StoredFile", entityId: file.id, ip });
  }
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
    },
  });
}
