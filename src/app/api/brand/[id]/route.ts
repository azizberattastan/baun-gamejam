import { db } from "@/lib/db";
import { readMedia } from "@/lib/files";

/**
 * Herkese açık marka görselleri: etkinlik logosu, kapak görseli, sponsor logosu.
 * Yalnızca türü "brand" ve görünürlüğü PUBLIC olan kayıtlar sunulur; başka hiçbir dosya bu yoldan okunamaz.
 * İçerik değişmez (her yükleme yeni kayıt), bu yüzden uzun süre önbelleklenir.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9]{10,40}$/.test(id)) return new Response("Not found", { status: 404 });
  const file = await db.storedFile.findUnique({ where: { id }, select: { kind: true, visibility: true, storedName: true, mimeType: true, purgedAt: true } });
  if (!file || file.kind !== "brand" || file.visibility !== "PUBLIC" || file.purgedAt) return new Response("Not found", { status: 404 });
  const data = await readMedia(file.storedName).catch(() => null);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": file.mimeType,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
