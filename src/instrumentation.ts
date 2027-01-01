/**
 * Sunucu açılışında bir kez çalışır. Zamana bağlı işleri (planlı duyuru, hatırlatma, e-posta yeniden
 * deneme) dakikada bir çalıştıran zamanlayıcıyı başlatır.
 *
 * İçe aktarma doğrudan NEXT_RUNTIME denetiminin içinde olmalıdır: derleyici böylece Node'a özgü
 * modülleri (veritabanı, e-posta) edge paketine dahil etmez.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startBackgroundJobs } = await import("./instrumentation-node");
    startBackgroundJobs();
  }
}
