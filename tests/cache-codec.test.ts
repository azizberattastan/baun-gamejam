import { describe, expect, it } from "vitest";
import { pack, unpack } from "@/lib/cache-codec";

/** Prisma.Decimal'e benzeyen nesne (decimal.js biçimi) */
const decimal = (s: string) => ({ d: [1], e: 0, s: 1, toFixed: () => s, toString: () => s });

describe("önbellek kodlaması", () => {
  it("tarihler Date olarak geri gelir", () => {
    const d = new Date("2027-02-13T15:00:00.000Z");
    const back = unpack<{ at: Date; list: Date[]; none: null }>(JSON.parse(JSON.stringify(pack({ at: d, list: [d], none: null }))));
    expect(back.at).toBeInstanceOf(Date);
    expect(back.at.getTime()).toBe(d.getTime());
    expect(back.list[0] <= new Date("2028-01-01")).toBe(true);
    expect(back.none).toBeNull();
  });
  it("ondalıklar sayı olarak geri gelir", () => {
    const back = unpack<{ score: number; rows: { v: number }[] }>(JSON.parse(JSON.stringify(pack({ score: decimal("81.50"), rows: [{ v: decimal("0.1") }] }))));
    expect(back.score).toBe(81.5);
    expect(back.rows[0].v.toFixed(2)).toBe("0.10");
  });
  it("iç içe yapı, dizi ve düz değerler korunur; undefined alanlar düşer", () => {
    const v = { a: 1, b: "x", c: true, d: [1, "y", { e: null }], f: undefined, g: { h: { i: [] } } };
    expect(unpack(JSON.parse(JSON.stringify(pack(v))))).toEqual({ a: 1, b: "x", c: true, d: [1, "y", { e: null }], g: { h: { i: [] } } });
  });
  it("veride gerçekten '$date' adlı başka alanlar varsa yanlış çevrilmez", () => {
    const v = { $date: "metin", other: 1 };
    expect(unpack(JSON.parse(JSON.stringify(pack(v))))).toEqual(v);
    expect(unpack(JSON.parse(JSON.stringify(pack({ $date: 5 }))))).toEqual({ $date: 5 });
  });
});
