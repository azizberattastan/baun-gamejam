import { startScheduler } from "@/server/jobs";

/**
 * Sunucusuz (serverless) barındırmada süreç kalıcı olmadığı için DISABLE_BACKGROUND_JOBS=1 verilir
 * ve /api/cron/tick bir dış zamanlayıcıdan çağrılır.
 */
export function startBackgroundJobs() {
  if (process.env.DISABLE_BACKGROUND_JOBS === "1" || process.env.NODE_ENV === "test") return;
  startScheduler();
}
