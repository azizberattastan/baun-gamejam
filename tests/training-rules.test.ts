import { describe, expect, it } from "vitest";
import { QR_WINDOW_MS, arrivalStatus, attendanceRate, earningAmount, qrCode, resolveRate, verifyQrCode } from "@/lib/training-rules";

describe("ücret çözümleme ve hakediş tutarı", () => {
  it("eğitime özel ücret en önceliklidir, sonra kişi, sonra rol tarifesi", () => {
    expect(resolveRate({ trainingRate: 900, personRate: 700, roleRate: 500 })).toBe(900);
    expect(resolveRate({ trainingRate: null, personRate: 700, roleRate: 500 })).toBe(700);
    expect(resolveRate({ trainingRate: null, personRate: null, roleRate: 500 })).toBe(500);
    expect(resolveRate({ trainingRate: null, personRate: null, roleRate: null })).toBe(0);
  });
  it("eğitime özel 0 ücret (gönüllü) tarifeyi ezer", () => {
    expect(resolveRate({ trainingRate: 0, personRate: 700, roleRate: 500 })).toBe(0);
  });
  it("tutarı onaylanan dakikadan hesaplar ve kuruşa yuvarlar", () => {
    expect(earningAmount(90, 600)).toBe(900);
    expect(earningAmount(45, 500)).toBe(375);
    expect(earningAmount(50, 333.33)).toBe(277.78);
    expect(earningAmount(0, 600)).toBe(0);
  });
  it("kayan nokta hatası üretmez", () => {
    expect(earningAmount(20, 0.1)).toBe(0.03);
    expect(earningAmount(60, 199.99)).toBe(199.99);
  });
});

describe("devam oranı", () => {
  it("katılım / sayılan oturum oranını verir", () => {
    expect(attendanceRate(4, ["PRESENT", "PRESENT", "PRESENT", "ABSENT"], true)).toBe(75);
  });
  it("kayıt girilmemiş oturumu devamsızlık sayar", () => {
    expect(attendanceRate(4, ["PRESENT", "PRESENT"], true)).toBe(50);
  });
  it("mazeretli devamsızlığı paydadan düşer", () => {
    expect(attendanceRate(4, ["PRESENT", "PRESENT", "PRESENT", "EXCUSED"], true)).toBe(100);
  });
  it("geç katılımın sayılıp sayılmayacağı ayara bağlıdır", () => {
    expect(attendanceRate(2, ["PRESENT", "LATE"], true)).toBe(100);
    expect(attendanceRate(2, ["PRESENT", "LATE"], false)).toBe(50);
  });
  it("henüz oturum yoksa %100 döner", () => {
    expect(attendanceRate(0, [], true)).toBe(100);
    expect(attendanceRate(1, ["EXCUSED"], true)).toBe(100);
  });
});

describe("geç katılım", () => {
  const start = new Date("2027-01-10T10:00:00+03:00");
  it("tolerans içinde gelen zamanında sayılır", () => {
    expect(arrivalStatus(start, new Date("2027-01-10T10:15:00+03:00"), 15)).toBe("PRESENT");
    expect(arrivalStatus(start, new Date("2027-01-10T09:50:00+03:00"), 15)).toBe("PRESENT");
  });
  it("toleranstan sonra gelen geç sayılır", () => {
    expect(arrivalStatus(start, new Date("2027-01-10T10:15:01+03:00"), 15)).toBe("LATE");
  });
});

describe("süreli QR kodu (kabul testi 08: süresi dolmuş QR reddedilir)", () => {
  const secret = "test-gizli-anahtar";
  const t0 = 1_800_000_000_000;
  it("güncel kodu kabul eder", () => {
    expect(verifyQrCode(secret, "egitim1", qrCode(secret, "egitim1", t0), t0)).toBe(true);
  });
  it("bir sonraki pencerede de (okutma payı) kabul eder", () => {
    expect(verifyQrCode(secret, "egitim1", qrCode(secret, "egitim1", t0), t0 + QR_WINDOW_MS)).toBe(true);
  });
  it("süresi dolmuş kodu reddeder", () => {
    expect(verifyQrCode(secret, "egitim1", qrCode(secret, "egitim1", t0), t0 + 2 * QR_WINDOW_MS)).toBe(false);
    expect(verifyQrCode(secret, "egitim1", qrCode(secret, "egitim1", t0), t0 + 10 * 60_000)).toBe(false);
  });
  it("başka eğitimin kodunu reddeder", () => {
    expect(verifyQrCode(secret, "egitim2", qrCode(secret, "egitim1", t0), t0)).toBe(false);
  });
  it("başka anahtarla üretilmiş veya uydurma kodu reddeder", () => {
    expect(verifyQrCode(secret, "egitim1", qrCode("baska-anahtar", "egitim1", t0), t0)).toBe(false);
    expect(verifyQrCode(secret, "egitim1", "", t0)).toBe(false);
    expect(verifyQrCode(secret, "egitim1", "x".repeat(20), t0)).toBe(false);
  });
  it("kod her pencerede değişir", () => {
    expect(qrCode(secret, "egitim1", t0)).not.toBe(qrCode(secret, "egitim1", t0 + QR_WINDOW_MS));
  });
});
