import { apiRateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { revalidatePath } from "next/cache";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { isSameOrigin } from "@/lib/http";
import { MEDIA_LIMITS } from "@/lib/media-rules";
import { createPost } from "@/server/services/media";

const json = (message: string, status: number, extra: object = {}) => NextResponse.json({ ok: status === 200, message, ...extra }, { status });

/**
 * Fotoğraf / video paylaşımı. Büyük dosya ve yükleme ilerlemesi için Server Action yerine route
 * handler kullanılır; CSRF için istek kaynağı denetlenir. Dosya türü ve boyutu serviste içerikten doğrulanır.
 */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return json("Geçersiz istek kaynağı.", 403);
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return json("Oturumunuz sona ermiş. Lütfen tekrar giriş yapın.", 401);
  {
    const limited = await apiRateLimit("media-upload", user.id, 30, 600);
    if (limited) return limited;
  }
  if (Number(req.headers.get("content-length") ?? 0) > MEDIA_LIMITS.videoBytes + 1024 * 1024) return json("Dosya çok büyük (fotoğraf en fazla 10 MB, video en fazla 40 MB).", 413);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json("Yükleme okunamadı.", 400);
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return json("Bir fotoğraf ya da video seçin.", 400);
  if (file.size > MEDIA_LIMITS.videoBytes) return json("Video en fazla 40 MB olabilir.", 413);
  const visibility = form.get("visibility") === "PUBLIC" ? "PUBLIC" : "EVENT"; // belirtilmezse dar kapsam
  const ids = (name: string) => form.getAll(name).map(String).filter((v) => /^[a-z0-9]{10,40}$/.test(v)).slice(0, 40);

  try {
    const { ip } = await clientInfo();
    const post = await createPost(user, String(form.get("eventId") ?? ""), {
      bytes: new Uint8Array(await file.arrayBuffer()), originalName: file.name, caption: String(form.get("caption") ?? ""), visibility,
      albumId: String(form.get("albumId") ?? "") || null, tagUserIds: ids("tagUser"), tagTeamIds: ids("tagTeam"),
    }, ip);
    revalidatePath("/medya");
    revalidatePath("/panel/medya");
    revalidateTag("public"); // galeri önizlemeleri hemen güncellensin
    return json("Paylaşıldı.", 200, { id: post.id });
  } catch (e) {
    if (e instanceof AppError) return json(e.publicMessage, e.status);
    console.error("[media-upload]", e);
    return json("Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.", 500);
  }
}
