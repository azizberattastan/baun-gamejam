import { describe, expect, it } from "vitest";
import {
  gameSlug, isGithubRepoUrl, isSafeUrl, jamState, nextVersion, submissionBlockReason, taskProgress, validateExtension,
} from "@/lib/jam-rules";

const t = (h: number) => new Date(Date.UTC(2027, 0, 10, h));
const win = { jamStart: t(10), jamEnd: t(20) };

describe("jamState ve teslim penceresi", () => {
  it("tarih yoksa planlanmamış sayılır", () => {
    expect(jamState({ jamStart: null, jamEnd: null }, t(12))).toBe("unscheduled");
    expect(submissionBlockReason({ jamStart: t(10), jamEnd: null }, t(12))).toMatch(/belirlenmedi/);
  });
  it("başlamadan önce teslim kapalıdır", () => {
    expect(jamState(win, t(9))).toBe("before");
    expect(submissionBlockReason(win, t(9))).toMatch(/başlamadı/);
  });
  it("pencere içinde teslim açıktır (sınırlar dahil)", () => {
    expect(submissionBlockReason(win, t(10))).toBeNull();
    expect(submissionBlockReason(win, t(15))).toBeNull();
    expect(submissionBlockReason(win, t(20))).toBeNull();
  });
  it("13 — süre dolduktan sonra teslim engellenir", () => {
    expect(jamState(win, new Date(t(20).getTime() + 1))).toBe("closed");
    expect(submissionBlockReason(win, t(21))).toMatch(/süresi doldu/);
  });
  it("süre uzatılınca pencere yeniden açılır", () => {
    expect(submissionBlockReason({ ...win, jamEnd: t(23) }, t(21))).toBeNull();
  });
});

describe("nextVersion", () => {
  it("ilk teslim 1. sürümdür, sonrakiler birer artar", () => {
    expect(nextVersion([])).toBe(1);
    expect(nextVersion([1])).toBe(2);
    expect(nextVersion([1, 2, 3])).toBe(4);
    expect(nextVersion([3, 1, 2])).toBe(4);
  });
});

describe("validateExtension", () => {
  it("yeni bitiş mevcut bitişten sonra olmalı", () => {
    expect(validateExtension(t(20), t(20), t(15))).toMatch(/mevcut bitiş/);
    expect(validateExtension(t(20), t(18), t(15))).toMatch(/mevcut bitiş/);
    expect(validateExtension(t(20), t(22), t(15))).toBeNull();
  });
  it("süre dolduktan sonra da uzatılabilir ama gelecekte olmalı", () => {
    expect(validateExtension(t(20), t(23), t(22))).toBeNull();
    expect(validateExtension(t(20), t(21), t(22))).toMatch(/gelecekte/);
  });
  it("bitiş tarihi yoksa uzatılamaz", () => {
    expect(validateExtension(null, t(22), t(15))).not.toBeNull();
  });
});

describe("gameSlug", () => {
  it("Türkçe harfleri sadeleştirir, boşlukları tireye çevirir", () => {
    expect(gameSlug("Fener Bekçileri: Kış Uykusu")).toBe("fener-bekcileri-kis-uykusu");
    expect(gameSlug("  ŞİİR & Çığ!  ")).toBe("siir-cig");
  });
  it("boş kalırsa varsayılan döner, çok uzunsa kısaltır", () => {
    expect(gameSlug("!!!")).toBe("oyun");
    expect(gameSlug("a".repeat(80)).length).toBe(50);
  });
});

describe("bağlantı doğrulama", () => {
  it("yalnızca https kabul eder", () => {
    expect(isSafeUrl("https://example.com/oyun.zip")).toBe(true);
    expect(isSafeUrl("http://example.com")).toBe(false);
    expect(isSafeUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeUrl("https://example.com/a b")).toBe(false);
    expect(isSafeUrl('https://example.com/"onload="x')).toBe(false);
  });
  it("GitHub depo adresini doğrular", () => {
    expect(isGithubRepoUrl("https://github.com/takim/oyun")).toBe(true);
    expect(isGithubRepoUrl("https://github.com/takim/oyun.git/")).toBe(true);
    expect(isGithubRepoUrl("https://github.com/takim")).toBe(false);
    expect(isGithubRepoUrl("https://github.com.kotu.site/takim/oyun")).toBe(false);
    expect(isGithubRepoUrl("https://gitlab.com/takim/oyun")).toBe(false);
  });
});

describe("taskProgress", () => {
  it("tamamlanan görev yüzdesini verir", () => {
    expect(taskProgress({ todo: 2, doing: 1, done: 1 })).toBe(25);
    expect(taskProgress({ todo: 0, doing: 0, done: 3 })).toBe(100);
    expect(taskProgress({ todo: 0, doing: 0, done: 0 })).toBe(0);
  });
});
