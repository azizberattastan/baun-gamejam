import { db } from "@/lib/db";
import { BUILD_TYPES, extOf, safePlayPath } from "@/lib/file-rules";
import { readBuildFile } from "@/lib/files";

/**
 * Yüklenen HTML5 oyun dosyalarını YALITILMIŞ olarak sunar (kabul testi 23).
 *
 * Yalıtım katmanları:
 *  1. `Content-Security-Policy: sandbox allow-scripts` — belge "opak" (benzersiz) bir kökene
 *     sahip olur: sitenin çerezlerine, localStorage'ına ve üst sayfasına erişemez; form
 *     gönderemez, açılır pencere açamaz, üst pencereyi yönlendiremez. Adres doğrudan sekmede
 *     açılsa bile aynı kısıtlar geçerlidir (iframe `sandbox` özniteliğine bağlı değildir).
 *  2. Opak kökenden siteye giden istekler "siteler arası" sayılır: SameSite=Lax oturum çerezi
 *     gönderilmez, yani oyun kodu kullanıcı adına hiçbir işlem yapamaz.
 *  3. CSP ağ erişimini de kısıtlar: oyun yalnızca kendi dosyalarını yükleyebilir, dış sunucuya
 *     veri gönderemez (connect-src 'self').
 *  4. Dosyalar yalnızca statik olarak okunur; sunucuda hiçbir şey çalıştırılmaz. Yol, dizin
 *     dışına çıkamayacak şekilde iki kez doğrulanır ve yalnızca izinli uzantılar sunulur.
 *  5. Adres tahmin edilemez bir anahtar içerir; yayınlanmamış derlemenin adresini yalnızca
 *     yetkili sayfalar üretir.
 */
const CSP = [
  "sandbox allow-scripts allow-pointer-lock",
  "default-src 'self' data: blob:",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:", // oyun motorları (Unity/Godot) eval ve satır içi betik kullanır
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

const notFound = () => new Response("Not found", { status: 404, headers: { "Content-Security-Policy": "sandbox", "X-Content-Type-Options": "nosniff" } });

export async function GET(_req: Request, { params }: { params: Promise<{ token: string; path: string[] }> }) {
  const { token, path } = await params;
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return notFound();
  const rel = safePlayPath(path);
  if (!rel) return notFound();
  const sub = await db.gameSubmission.findUnique({ where: { playToken: token }, select: { id: true } });
  if (!sub) return notFound();
  const data = await readBuildFile(sub.id, rel);
  if (!data) return notFound();

  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": BUILD_TYPES[extOf(rel)],
      "Content-Security-Policy": CSP,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      // Opak kökenli belgeden gelen fetch/XHR (wasm, veri paketleri) çapraz köken sayılır; dosyalar
      // çerez gerektirmediği için herkese açık CORS güvenlidir.
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Cache-Control": "private, max-age=300",
    },
  });
}
