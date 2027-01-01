import { describe, expect, it } from "vitest";
import { LAYOUT_SECTIONS, defaultLayout, fmtMoney, layoutFromForm, parseMoney, readLayout, visibleSections } from "@/lib/event-layout";
import { absenceLevel, missedCount } from "@/lib/training-rules";

const KEYS = LAYOUT_SECTIONS.map((s) => s.key);

describe("etkinlik sayfası düzeni", () => {
  it("eski biçim ve bozuk veri varsayılan düzene döner", () => {
    expect(readLayout(["hero", "countdown", "faq"])).toEqual(defaultLayout());
    expect(readLayout(null)).toEqual(defaultLayout());
    expect(readLayout("x")).toEqual(defaultLayout());
  });
  it("bilinmeyen anahtarları atar, eksikleri sona ekler, yinelenenleri tekilleştirir", () => {
    const l = readLayout({ order: ["faq", "<script>", "faq", "games"], hidden: ["staff", "yok", "staff"] });
    expect(l.order.slice(0, 2)).toEqual(["faq", "games"]);
    expect([...l.order].sort()).toEqual([...KEYS].sort());
    expect(l.hidden).toEqual(["staff"]);
  });
  it("gizlenen bölüm gösterilmez, sıra korunur", () => {
    const v = visibleSections(readLayout({ order: ["sponsors", "faq", "news"], hidden: ["faq"] }));
    expect(v.slice(0, 2)).toEqual(["sponsors", "news"]);
    expect(v).not.toContain("faq");
  });
  it("form girdisinden sıra ve görünürlük üretir", () => {
    const l = layoutFromForm(KEYS.map((key, i) => ({ key, position: key === "sponsors" ? 0 : i + 1, visible: key !== "rules" })));
    expect(l.order[0]).toBe("sponsors");
    expect(l.hidden).toEqual(["rules"]);
    expect(l.order).toHaveLength(KEYS.length);
  });
  it("aynı sıra numarasında varsayılan sıra bozulmaz; yabancı anahtar yok sayılır", () => {
    const l = layoutFromForm([...KEYS.map((key) => ({ key, position: 5, visible: true })), { key: "admin", position: 0, visible: false }]);
    expect(l).toEqual(defaultLayout());
  });
});

describe("para tutarı okuma", () => {
  it("Türkçe ve noktalı yazımları kabul eder", () => {
    expect(parseMoney("1.250,50")).toBe(1250.5);
    expect(parseMoney("1250.5")).toBe(1250.5);
    expect(parseMoney("1 250 TL")).toBe(1250);
    expect(parseMoney("15000")).toBe(15000);
    expect(parseMoney("0,75")).toBe(0.75);
    expect(parseMoney("")).toBeNull();
  });
  it("negatif, bilimsel gösterim ve metni reddeder", () => {
    for (const bad of ["-5", "1e9", "abc", "12,345", "1.2.3", "999999999999"]) expect(parseMoney(bad)).toBeNull();
  });
  it("tutarı TL olarak biçimler", () => {
    expect(fmtMoney(1250.5).replace(/\s/g, "")).toBe("₺1.250,50");
    expect(fmtMoney("8662.50").replace(/\s/g, "")).toBe("₺8.662,50");
    expect(fmtMoney(27500).replace(/\s/g, "")).toBe("₺27.500");
    expect(fmtMoney(null).replace(/\s/g, "")).toBe("₺0");
  });
});

describe("devamsızlık uyarı düzeyi", () => {
  const base = { planned: 6, threshold: 80, lateCountsAsPresent: true };
  it("eğitim yapılmadıysa uyarı yok", () => {
    expect(absenceLevel({ ...base, held: 0, statuses: [] })).toBe("ok");
  });
  it("oran koşulun altındaysa 'below'", () => {
    expect(absenceLevel({ ...base, held: 3, statuses: ["PRESENT", "PRESENT"] })).toBe("below");
  });
  it("bir devamsızlık daha koşulu bozacaksa 'risk'", () => {
    // 4/4 = %100; sonraki kaçarsa 4/5 = %80 (koşul sağlanır) → ok
    expect(absenceLevel({ ...base, held: 4, statuses: ["PRESENT", "PRESENT", "PRESENT", "PRESENT"] })).toBe("ok");
    // 3/3 = %100; sonraki kaçarsa 3/4 = %75 → risk
    expect(absenceLevel({ ...base, held: 3, statuses: ["PRESENT", "PRESENT", "PRESENT"] })).toBe("risk");
  });
  it("son eğitimden sonra 'risk' verilmez", () => {
    expect(absenceLevel({ ...base, planned: 3, held: 3, statuses: ["PRESENT", "PRESENT", "PRESENT"] })).toBe("ok");
  });
  it("mazeretli devamsızlık paydadan düşer", () => {
    expect(absenceLevel({ ...base, planned: 2, held: 2, statuses: ["PRESENT", "EXCUSED"] })).toBe("ok");
    expect(missedCount(3, ["PRESENT", "EXCUSED"], true)).toBe(1);
  });
  it("geç kalma ayarına göre sayılır", () => {
    expect(missedCount(2, ["LATE", "PRESENT"], true)).toBe(0);
    expect(missedCount(2, ["LATE", "PRESENT"], false)).toBe(1);
    expect(absenceLevel({ ...base, planned: 2, held: 2, statuses: ["LATE", "PRESENT"], lateCountsAsPresent: false })).toBe("below");
  });
});
