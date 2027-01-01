/**
 * Ölçümlü performans testi: çalışan uygulamaya eş zamanlı istek gönderir, yanıt sürelerini ölçer.
 *   npm run perf [-- <adres>]        (varsayılan http://localhost:3000; üretim derlemesiyle ölçün: npm run build && npm run start)
 * Her uç nokta için önce ısınma isteği atılır, sonra `TOTAL` istek `CONCURRENCY` eş zamanlılıkla gönderilir.
 * Çıktı: ortanca (p50), p95, en yavaş yanıt, saniyedeki istek ve hata sayısı — Markdown tablosu olarak.
 */
const BASE = (process.argv[2] ?? process.env.E2E_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const TOTAL = Number(process.env.PERF_TOTAL ?? 60);
const CONCURRENCY = Number(process.env.PERF_CONCURRENCY ?? 10);

const TARGETS: [string, string][] = [
  ["Ana sayfa", "/"],
  ["Etkinlik listesi", "/etkinlikler"],
  ["Etkinlik sayfası (başvurusu açık)", "/etkinlikler/baun-game-jam-2027"],
  ["Arşiv kaydı (oyunlar, takımlar, galeri)", "/etkinlikler/baun-game-jam-2025"],
  ["Arşiv araması", "/arsiv?q=jam"],
  ["Oyun kitaplığı", "/oyunlar"],
  ["Galeri", "/medya"],
  ["Sonuç sayfası", "/etkinlikler/baun-game-jam-2025/sonuclar"],
  ["Belge doğrulama formu", "/belge"],
  ["Giriş sayfası", "/giris"],
];

const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

async function measure(path: string) {
  await fetch(BASE + path).then((r) => r.arrayBuffer()); // ısınma
  const times: number[] = [];
  let errors = 0, bytes = 0, next = 0;
  const started = performance.now();
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < TOTAL) {
      next++;
      const t0 = performance.now();
      try {
        const r = await fetch(BASE + path, { headers: { accept: "text/html" } });
        bytes = (await r.arrayBuffer()).byteLength;
        if (r.status >= 400) errors++;
      } catch {
        errors++;
      }
      times.push(performance.now() - t0);
    }
  }));
  const wall = (performance.now() - started) / 1000;
  times.sort((a, b) => a - b);
  return { p50: pct(times, 50), p95: pct(times, 95), max: times.at(-1)!, rps: times.length / wall, errors, kb: bytes / 1024 };
}

async function main() {
  console.log(`Hedef: ${BASE} · uç başına ${TOTAL} istek · eş zamanlılık ${CONCURRENCY} · ${new Date().toISOString()}\n`);
  console.log("| Sayfa | p50 (ms) | p95 (ms) | En yavaş (ms) | İstek/sn | Boyut (KB) | Hata |");
  console.log("|---|---:|---:|---:|---:|---:|---:|");
  let worst = 0;
  for (const [name, path] of TARGETS) {
    const m = await measure(path);
    worst = Math.max(worst, m.p95);
    console.log(`| ${name} \`${path}\` | ${m.p50.toFixed(0)} | ${m.p95.toFixed(0)} | ${m.max.toFixed(0)} | ${m.rps.toFixed(1)} | ${m.kb.toFixed(0)} | ${m.errors} |`);
  }
  console.log(`\nEn yüksek p95: ${worst.toFixed(0)} ms`);
}
main().catch((e) => {
  console.error("Ölçüm başarısız:", e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
