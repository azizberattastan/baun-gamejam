import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { columnName, countBy, dailySeries, neutralize, percent, sheetNames, toCsv, toXlsx, topN } from "@/lib/tabular";

describe("formül enjeksiyonu engeli", () => {
  it("formül gibi başlayan metnin başına tek tırnak ekler", () => {
    for (const bad of ["=HYPERLINK(\"http://kotu\")", "+1+1", "-2+3", "@SUM(A1)", "\tgizli", "\rgizli"]) expect(String(neutralize(bad))[0]).toBe("'");
  });
  it("sayılara ve sıradan metne dokunmaz", () => {
    expect(neutralize(-42.5)).toBe(-42.5);
    expect(neutralize("Arda Yıldız")).toBe("Arda Yıldız");
    expect(neutralize(null)).toBe("");
    expect(neutralize(Number.NaN)).toBe("");
  });
});

describe("CSV", () => {
  it("BOM, noktalı virgül ve çift tırnak kaçışı", () => {
    const csv = toCsv(["Ad", "Tutar"], [['Ali "Hızlı" Can', 1250.5], ["=1+1", null]]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe('"Ad";"Tutar"');
    expect(lines[1]).toBe('"Ali ""Hızlı"" Can";1250,5');
    expect(lines[2]).toBe('"\'=1+1";""');
  });
});

describe("XLSX", () => {
  const sheets = [
    { name: "Başvurular / 2027", columns: ["Bölüm", "Sayı"], rows: [["Bilgisayar <Müh> & \"Yazılım\"", 12], ["=cmd|' /C calc'!A0", 3]] as (string | number)[][] },
    { name: "Başvurular / 2027", columns: ["Yıl"], rows: [[2026], [2027]] },
  ];
  const files = unzipSync(toXlsx(sheets));
  const text = (name: string) => strFromU8(files[name]);

  it("geçerli bir paket üretir (zorunlu parçalar var)", () => {
    expect(Object.keys(files).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]);
    expect(text("xl/workbook.xml")).toContain('<sheet name="Başvurular 2027" sheetId="1"');
    expect(text("xl/workbook.xml")).toContain('<sheet name="Başvurular 2027 (2)" sheetId="2"');
  });
  it("metni XML olarak kaçırır, sayıyı sayı olarak yazar", () => {
    const s = text("xl/worksheets/sheet1.xml");
    expect(s).toContain("Bilgisayar &lt;Müh&gt; &amp; &quot;Yazılım&quot;");
    expect(s).toContain('<c r="B2"><v>12</v></c>');
    expect(s).not.toContain("<Müh>");
  });
  it("formül enjeksiyonunu hücre içinde de etkisizleştirir", () => {
    const s = text("xl/worksheets/sheet1.xml");
    expect(s).toContain("&apos;=cmd|");
    expect(s).not.toContain("<f>");
  });
  it("denetim karakterleri dosyayı bozmaz", () => {
    const f = unzipSync(toXlsx([{ name: "x", columns: ["a"], rows: [["bo\u0000zuk\u0008"]] }]));
    expect(strFromU8(f["xl/worksheets/sheet1.xml"])).toContain("bozuk");
  });
});

describe("yardımcılar", () => {
  it("sütun adları", () => {
    expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA"]);
  });
  it("sayfa adları 31 karakteri aşmaz ve benzersizdir", () => {
    const n = sheetNames(["a".repeat(40), "a".repeat(40), "", "x:y"]);
    expect(n.every((x) => x.length <= 31)).toBe(true);
    expect(new Set(n).size).toBe(4);
    expect(n[2]).toBe("Sayfa 3");
    expect(n[3]).toBe("x y");
  });
  it("sayım, ilk N ve yüzde", () => {
    const c = countBy(["b", "a", "b", "c", "a", "b"], (x) => x);
    expect(c).toEqual([{ label: "b", value: 3 }, { label: "a", value: 2 }, { label: "c", value: 1 }]);
    expect(topN(c, 2)).toEqual([{ label: "b", value: 3 }, { label: "a", value: 2 }, { label: "Diğer (1)", value: 1 }]);
    expect(topN(c, 5)).toBe(c);
    expect(percent(1, 3)).toBe(33.3);
    expect(percent(1, 0)).toBe(0);
  });
  it("günlük seri boş günleri sıfırla doldurur (İstanbul gününe göre)", () => {
    const s = dailySeries([new Date("2027-01-01T22:30:00Z"), new Date("2027-01-03T09:00:00Z"), new Date("2027-01-03T10:00:00Z")], new Date("2027-01-01T00:00:00Z"), new Date("2027-01-04T00:00:00Z"));
    // 01 Ocak 22:30 UTC = 02 Ocak 01:30 İstanbul
    expect(s).toEqual([{ label: "01.01", value: 0 }, { label: "02.01", value: 1 }, { label: "03.01", value: 2 }, { label: "04.01", value: 0 }]);
  });
});
