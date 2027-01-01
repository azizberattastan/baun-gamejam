/**
 * Önbelleğe yazılan verinin kodlanması. Önbellek JSON saklar; düz JSON'da tarih metne, ondalık sayı nesneye
 * dönüşür ve geri okununca tür kaybolur. Burada tarihler ve ondalıklar işaretlenerek yazılır ve okunurken
 * yeniden kurulur: tarih → Date, ondalık (Prisma.Decimal) → number.
 */
type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

const isDecimal = (v: object) => typeof (v as { toFixed?: unknown }).toFixed === "function" && "d" in v && "e" in v && "s" in v;

export function pack(v: unknown): Json {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return { $date: v.toISOString() };
  if (typeof v === "bigint") return { $num: v.toString() };
  if (Array.isArray(v)) return v.map(pack);
  if (typeof v === "object") {
    if (isDecimal(v)) return { $num: (v as { toString(): string }).toString() };
    const out: { [k: string]: Json } = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = pack(x);
    return out;
  }
  return v as Json;
}

export function unpack<T>(v: Json): T {
  const walk = (x: Json): unknown => {
    if (x === null || typeof x !== "object") return x;
    if (Array.isArray(x)) return x.map(walk);
    const keys = Object.keys(x);
    if (keys.length === 1 && keys[0] === "$date" && typeof x.$date === "string") return new Date(x.$date);
    if (keys.length === 1 && keys[0] === "$num" && typeof x.$num === "string") return Number(x.$num);
    const out: Record<string, unknown> = {};
    for (const k of keys) out[k] = walk(x[k]);
    return out;
  };
  return walk(v) as T;
}
