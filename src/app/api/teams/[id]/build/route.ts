import { apiRateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { BUILD_LIMITS } from "@/lib/file-rules";
import { isSameOrigin } from "@/lib/http";
import { isSafeUrl } from "@/lib/jam-rules";
import { submitVersion } from "@/server/services/jam";

const json = (message: string, status: number, ok = false) => NextResponse.json({ ok, message }, { status });

/**
 * Yeni sürüm teslimi (HTML5 derleme zip'i ve/veya indirme bağlantısı).
 * Büyük dosya ve yükleme ilerlemesi için Server Action yerine route handler kullanılır.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return json("Geçersiz istek kaynağı.", 403);
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return json("Oturumunuz sona ermiş. Lütfen tekrar giriş yapın.", 401);
  {
    const limited = await apiRateLimit("build-upload", user.id, 10, 600);
    if (limited) return limited;
  }
  // Gövde okunmadan önce bildirilen boyuta bakılır (gereksiz yere 100 MB'lık gövde alınmasın).
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > BUILD_LIMITS.zipBytes + 1024 * 1024) return json("Zip dosyası en fazla 50 MB olabilir.", 413);

  const { id } = await params;
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json("Yükleme okunamadı.", 400);
  }
  const file = form.get("build");
  const downloadUrl = String(form.get("downloadUrl") ?? "").trim().slice(0, 300) || undefined;
  const notes = String(form.get("notes") ?? "").trim().slice(0, 1000) || undefined;
  if (downloadUrl && !isSafeUrl(downloadUrl)) return json("İndirme bağlantısı https:// ile başlamalı.", 400);
  const hasFile = file instanceof File && file.size > 0;
  if (hasFile && file.size > BUILD_LIMITS.zipBytes) return json("Zip dosyası en fazla 50 MB olabilir.", 413);

  try {
    const { ip } = await clientInfo();
    const version = await submitVersion(user, id, { notes, downloadUrl, build: hasFile ? new Uint8Array(await file.arrayBuffer()) : undefined }, ip);
    revalidatePath(`/panel/takimlar/${id}/oyun`);
    return json(`Sürüm ${version} teslim edildi ve jüriye sunulacak sürüm olarak işaretlendi.`, 200, true);
  } catch (e) {
    if (e instanceof AppError) return json(e.publicMessage, e.status);
    console.error("[build-upload]", e);
    return json("Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.", 500);
  }
}
