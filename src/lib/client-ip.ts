/**
 * İstemci IP adresinin belirlenmesi (saf fonksiyon).
 *
 * `X-Forwarded-For` başlığını istemci kendisi de gönderebilir; körü körüne ilk değeri almak, IP'ye dayalı
 * hız sınırlarının sahte başlıkla aşılmasına yol açar. Güvenilir olan yalnızca KENDİ vekil sunucularımızın
 * eklediği son değerlerdir. `hops` = uygulamanın önündeki güvenilir vekil sayısı:
 *   hops = 0 → başlığa hiç güvenilmez (doğrudan internete açık sunucu);
 *   hops = 1 → sağdan 1. değer (tek vekil: barındırma platformu / ters vekil) — varsayılan;
 *   hops = 2 → sağdan 2. değer (ör. CDN + platform).
 */
export function clientIpFrom(forwardedFor: string | null | undefined, hops: number, fallback: string | null | undefined = null): string {
  const clean = (v: string | null | undefined) => {
    const s = (v ?? "").trim();
    // Yalnızca IP'ye benzeyen değerler kabul edilir (log ve anahtar enjeksiyonuna karşı); uzunluk sınırlı.
    return /^[0-9a-fA-F:.]{2,45}$/.test(s) ? s : null;
  };
  if (hops > 0) {
    const parts = (forwardedFor ?? "").split(",").map((p) => p.trim()).filter(Boolean);
    const picked = clean(parts[parts.length - hops]);
    if (picked) return picked;
  }
  return clean(fallback) ?? "unknown";
}
