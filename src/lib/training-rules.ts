/**
 * Eğitim, hakediş ve yoklama kuralları — saf fonksiyonlar (veritabanı yok), birim testleri kolay.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

// ───────── Hakediş ─────────

/**
 * Saat ücreti çözümleme önceliği: eğitime özel ücret → kişiye özel tarife → rol varsayılanı → 0.
 */
export function resolveRate(opts: { trainingRate: number | null; personRate: number | null; roleRate: number | null }): number {
  return opts.trainingRate ?? opts.personRate ?? opts.roleRate ?? 0;
}

/** Tutar = onaylanan dakika / 60 × saat ücreti, kuruşa yuvarlanır (kayan nokta hatası olmasın diye tam sayı hesabı). */
export function earningAmount(minutes: number, hourlyRate: number): number {
  return Math.round((minutes * Math.round(hourlyRate * 100)) / 60) / 100;
}

// ───────── Yoklama ─────────

export type AttStatus = "PRESENT" | "LATE" | "EXCUSED" | "ABSENT";

/** QR ile gelen katılımcı, başlangıçtan `lateAfterMinutes` sonra geldiyse "geç" sayılır. */
export function arrivalStatus(startsAt: Date, now: Date, lateAfterMinutes: number): "PRESENT" | "LATE" {
  return now.getTime() > startsAt.getTime() + lateAfterMinutes * 60_000 ? "LATE" : "PRESENT";
}

/**
 * Devam oranı (%). Mazeretli devamsızlık paydadan düşülür; kayıt girilmemiş oturum devamsızlık sayılır.
 * Hiç sayılacak oturum yoksa oran 100'dür (henüz eğitim yapılmamış).
 */
export function attendanceRate(sessionCount: number, statuses: AttStatus[], lateCountsAsPresent: boolean): number {
  const excused = statuses.filter((s) => s === "EXCUSED").length;
  const counted = sessionCount - excused;
  if (counted <= 0) return 100;
  const attended = statuses.filter((s) => s === "PRESENT" || (s === "LATE" && lateCountsAsPresent)).length;
  return Math.round((attended / counted) * 1000) / 10;
}

export type AbsenceLevel = "ok" | "risk" | "below";

/**
 * Devamsızlık uyarı düzeyi:
 *  - below: devam oranı koşulun altına düştü;
 *  - risk : şu an koşulu sağlıyor ama sıradaki eğitimi kaçırırsa altına düşecek;
 *  - ok   : uyarı gerekmez.
 * `held` tamamlanmış, `planned` planlanan toplam eğitim sayısıdır.
 */
export function absenceLevel(o: { held: number; planned: number; statuses: AttStatus[]; threshold: number; lateCountsAsPresent: boolean }): AbsenceLevel {
  if (o.held <= 0) return "ok";
  if (attendanceRate(o.held, o.statuses, o.lateCountsAsPresent) < o.threshold) return "below";
  if (o.planned > o.held && attendanceRate(o.held + 1, o.statuses, o.lateCountsAsPresent) < o.threshold) return "risk";
  return "ok";
}

/** Mazeretsiz kaçırılan oturum sayısı (kayıt girilmemiş oturum devamsızlık sayılır). */
export function missedCount(held: number, statuses: AttStatus[], lateCountsAsPresent: boolean): number {
  const covered = statuses.filter((x) => x === "PRESENT" || x === "EXCUSED" || (x === "LATE" && lateCountsAsPresent)).length;
  return Math.max(0, held - covered);
}

// ───────── Süreli QR kodu ─────────

export const QR_WINDOW_MS = 30_000;
/** Kod, üretildiği pencere ve sonraki pencere boyunca geçerlidir (okutma + sayfa açılma payı). */
const QR_GRACE_WINDOWS = 1;

function codeFor(secret: string, trainingId: string, window: number) {
  return createHmac("sha256", secret).update(`${trainingId}:${window}`).digest("base64url").slice(0, 20);
}

export function qrCode(secret: string, trainingId: string, now = Date.now()): string {
  return codeFor(secret, trainingId, Math.floor(now / QR_WINDOW_MS));
}

/** Sabit zamanlı karşılaştırma; eski (süresi dolmuş) kodlar reddedilir (kabul testi 08). */
export function verifyQrCode(secret: string, trainingId: string, code: string, now = Date.now()): boolean {
  const w = Math.floor(now / QR_WINDOW_MS);
  for (let i = 0; i <= QR_GRACE_WINDOWS; i++) {
    const expected = Buffer.from(codeFor(secret, trainingId, w - i));
    const given = Buffer.from(code);
    if (expected.length === given.length && timingSafeEqual(expected, given)) return true;
  }
  return false;
}
