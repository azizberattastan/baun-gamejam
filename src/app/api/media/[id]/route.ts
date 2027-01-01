import { getCurrentUser } from "@/lib/auth/session";
import { mediaSize, readMedia, readMediaRange, thumbNameOf } from "@/lib/files";
import { parseByteRange } from "@/lib/media-rules";
import { mediaForViewer } from "@/server/services/jam";
import { fileForViewer } from "@/server/services/media";

const notFound = () => new Response("Not found", { status: 404 });
/** Dosya yanıtlarının ortak güvenlik başlıkları: tür sunucuda belirlenmiştir, tarayıcı tahmin yürütmez, belge olarak açılırsa hiçbir şey çalışmaz. */
const secure = (type: string, isPublic: boolean) => ({
  "Content-Type": type,
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  // Etkinliğe özel ve gizlenmiş içerik hiçbir önbellekte tutulmaz; herkese açık içerik kısa süre önbelleklenir
  // (moderasyonla gizlenen bir paylaşım en geç 5 dakikada önbelleklerden de düşer).
  "Cache-Control": isPublic ? "public, max-age=300" : "private, no-store",
});

/**
 * Yetki kontrollü dosya sunumu: oyun görselleri ve paylaşılan fotoğraf/videolar.
 * Her istekte görüntüleyenin o içeriği görme hakkı yeniden denetlenir; hakkı yoksa 404 döner.
 *   ?k=1  → fotoğrafın küçük kopyası (galeri)
 *   Range → videonun istenen bayt aralığı (206)
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();

  const image = await mediaForViewer(user, id);
  if (image) {
    const data = await readMedia(image.storedName).catch(() => null);
    return data ? new Response(new Uint8Array(data), { headers: { ...secure(image.mimeType, image.isPublic), "Cache-Control": image.isPublic ? "public, max-age=3600" : "private, no-store" } }) : notFound();
  }

  const media = await fileForViewer(user, id);
  if (!media) return notFound();
  const headers = secure(media.mimeType, media.isPublic);

  if (media.kind === "media") {
    const wantThumb = new URL(req.url).searchParams.get("k") === "1";
    const data = await readMedia(wantThumb ? thumbNameOf(media.storedName) : media.storedName).catch(() => null);
    return data ? new Response(new Uint8Array(data), { headers }) : notFound();
  }

  // Video: oynatıcılar dosyayı parça parça ister
  const size = await mediaSize(media.storedName).catch(() => -1);
  if (size < 0) return notFound();
  const range = parseByteRange(req.headers.get("range"), size);
  if (range === "invalid") return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const start = range?.start ?? 0;
  const end = Math.min(range?.end ?? size - 1, start + 4 * 1024 * 1024 - 1); // tek yanıtta en fazla 4 MB
  const partial = !!range || end < size - 1;
  const body = await readMediaRange(media.storedName, start, end);
  return new Response(new Uint8Array(body), {
    status: partial ? 206 : 200,
    headers: { ...headers, "Accept-Ranges": "bytes", "Content-Length": String(body.length), ...(partial ? { "Content-Range": `bytes ${start}-${start + body.length - 1}/${size}` } : {}) },
  });
}
