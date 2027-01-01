import "server-only";
import { retryFailedEmails } from "@/lib/email";
import { dispatchDueAnnouncements } from "./services/announcements";
import { runAutoIssue } from "./services/certificates";
import { announceResults, runReminders } from "./services/reminders";
import { expireInvitations } from "./services/selection";
import { runRetentionIfDue } from "./services/system";
import { runAbsenceWarnings } from "./services/training";

/**
 * Zamana bağlı işler: planlanmış duyuruların dağıtımı, otomatik hatırlatmalar, sonuç duyurusu,
 * otomatik belge verme, süresi dolan davetler, başarısız e-postaların yeniden denenmesi ve saklama süresi dolan verinin silinmesi.
 *
 * Her adım kendi içinde tekrar çalıştırılabilir (koşullu güncelleme / tekil anahtar), bu yüzden
 * görev iki yerde aynı anda çalışsa da mükerrer bildirim ya da e-posta oluşmaz. İstekleri bekletmez:
 * sunucu sürecindeki zamanlayıcıdan ya da dış zamanlayıcının çağırdığı /api/cron/tick adresinden tetiklenir.
 */
export async function runDueJobs(now = new Date()) {
  const out: Record<string, unknown> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      out[name] = await fn();
    } catch (err) {
      console.error(`[jobs] ${name} başarısız`, err);
      out[name] = "hata";
    }
  };
  await step("announcements", () => dispatchDueAnnouncements(now));
  await step("reminders", () => runReminders(now));
  await step("absenceWarnings", () => runAbsenceWarnings(now));
  await step("results", () => announceResults(now));
  await step("certificates", () => runAutoIssue(now));
  await step("expiredInvitations", () => expireInvitations());
  await step("emailRetries", () => retryFailedEmails());
  await step("retention", () => runRetentionIfDue(now));
  return out;
}

const INTERVAL_MS = 60_000;
const holder = globalThis as unknown as { __gjScheduler?: ReturnType<typeof setInterval>; __gjRunning?: boolean };

/** Uzun ömürlü Node sunucusunda (next dev / next start) dakikada bir çalışan zamanlayıcı. */
export function startScheduler() {
  if (holder.__gjScheduler) return;
  const tick = async () => {
    if (holder.__gjRunning) return; // önceki tur bitmediyse atla
    holder.__gjRunning = true;
    try {
      await runDueJobs();
    } finally {
      holder.__gjRunning = false;
    }
  };
  holder.__gjScheduler = setInterval(() => void tick(), INTERVAL_MS);
  holder.__gjScheduler.unref?.();
}
