/**
 * Yedekleme / geri yükleme ortak kodu. Veritabanının yapısı (tablolar, sütun türleri, yabancı anahtarlar)
 * çalışma anında PostgreSQL kataloglarından okunur; yeni tablo eklendiğinde betiği değiştirmek gerekmez.
 */
import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

export type Dump = {
  meta: { createdAt: string; app: string; migrations: string[]; counts: Record<string, number> };
  tables: Record<string, Record<string, unknown>[]>;
};
export type Column = { name: string; type: string; nullable: boolean };

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
export const qname = (schema: string, table: string) => `${ident(schema)}.${ident(table)}`;

export async function listTables(db: PrismaClient, schema = "public"): Promise<string[]> {
  const rows = await db.$queryRawUnsafe<{ table_name: string }[]>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name`, schema);
  return rows.map((r) => r.table_name);
}

/** Sütunlar ve PostgreSQL türleri (dönüştürme için): enum → "Ad", dizi → tür[], diğerleri udt adı. */
export async function listColumns(db: PrismaClient, table: string, schema = "public"): Promise<Column[]> {
  const rows = await db.$queryRawUnsafe<{ column_name: string; data_type: string; udt_name: string; is_nullable: string }[]>(
    `SELECT column_name, data_type, udt_name, is_nullable FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 ORDER BY ordinal_position`, schema, table);
  return rows.map((r) => ({
    name: r.column_name, nullable: r.is_nullable === "YES",
    type: r.data_type === "ARRAY" ? `${castName(r.udt_name.replace(/^_/, ""), "x")}[]` : castName(r.udt_name, r.data_type),
  }));
}
const BUILTIN = new Set(["text", "varchar", "bpchar", "int2", "int4", "int8", "numeric", "float4", "float8", "bool", "timestamp", "timestamptz", "date", "json", "jsonb", "uuid", "bytea"]);
const castName = (udt: string, dataType: string) => (dataType === "USER-DEFINED" || !BUILTIN.has(udt) ? `"public".${ident(udt)}` : udt);

export async function listMigrations(db: PrismaClient): Promise<string[]> {
  const rows = await db.$queryRawUnsafe<{ migration_name: string }[]>(`SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY migration_name`).catch(() => []);
  return rows.map((r) => r.migration_name);
}

/** Yabancı anahtarlar: hangi tablo hangisine, hangi sütunla bağlı ve sütun boş olabilir mi. */
export async function listForeignKeys(db: PrismaClient, schema = "public") {
  return db.$queryRawUnsafe<{ tbl: string; col: string; ref: string; nullable: boolean }[]>(
    `SELECT c.conrelid::regclass::text AS tbl, a.attname AS col, c.confrelid::regclass::text AS ref, NOT a.attnotnull AS nullable
     FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
     WHERE c.contype = 'f' AND c.connamespace = $1::regnamespace`, schema)
    .then((rows) => rows.map((r) => ({ ...r, tbl: r.tbl.replace(/"/g, ""), ref: r.ref.replace(/"/g, "") })));
}

/**
 * Ekleme sırası: bir tablo, ZORUNLU (boş olamayan) yabancı anahtarla bağlı olduğu tablolardan sonra gelir.
 * Boş olabilen bağlar (döngüler dahil: Event ↔ EventTheme, Game ↔ GameSubmission) ilk geçişte boş bırakılır,
 * tüm satırlar eklendikten sonra ikinci geçişte doldurulur.
 */
export function insertOrder(tables: string[], fks: { tbl: string; ref: string; nullable: boolean }[]): string[] {
  const deps = new Map(tables.map((t) => [t, new Set(fks.filter((f) => f.tbl === t && !f.nullable && f.ref !== t).map((f) => f.ref))]));
  const out: string[] = [];
  const left = new Set(tables);
  while (left.size) {
    const ready = [...left].filter((t) => [...deps.get(t)!].every((d) => !left.has(d))).sort();
    if (ready.length === 0) throw new Error(`Zorunlu yabancı anahtar döngüsü çözülemedi: ${[...left].join(", ")}`);
    for (const t of ready) {
      out.push(t);
      left.delete(t);
    }
  }
  return out;
}

/** JSON'a yazılabilir hale getirir: tarih → ISO metni, ondalık/bigint → metin. */
export function plain(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return v.map(plain);
  if (typeof v === "object") {
    // Prisma.Decimal
    if (typeof (v as { toFixed?: unknown }).toFixed === "function" && "d" in (v as object)) return (v as { toString(): string }).toString();
    if (Buffer.isBuffer(v)) return (v as Buffer).toString("base64");
    return Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, plain(x)]));
  }
  return v;
}

/** Değeri, sütun türüne dönüştürülecek METİN parametresine çevirir. */
export function toParam(v: unknown, type: string): string | null {
  if (v === null || v === undefined) return null;
  if (type === "json" || type === "jsonb") return JSON.stringify(v);
  if (type.endsWith("[]")) {
    if (!Array.isArray(v)) throw new Error(`Dizi bekleniyordu: ${type}`);
    return `{${v.map((x) => (x === null ? "NULL" : `"${String(x).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`)).join(",")}}`;
  }
  if (typeof v === "boolean") return v ? "true" : "false";
  return String(v);
}

/** Tablonun içerik özeti (satır sırasından bağımsız): geri yükleme provasında karşılaştırılır. */
export function tableHash(rows: Record<string, unknown>[]): string {
  const lines = rows.map((r) => JSON.stringify(Object.keys(r).sort().map((k) => [k, normalize(r[k])]))).sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16);
}
/** Karşılaştırma için: sayı/ondalık metinleri ve tarihleri ortak biçime getirir. */
function normalize(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") {
    if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).getTime();
    if (/^-?\d+(\.\d+)?$/.test(v) && v.length < 20) return Number(v);
    return v;
  }
  if (Array.isArray(v)) return v.map(normalize);
  if (typeof v === "object") return Object.fromEntries(Object.entries(v as object).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, normalize(x)]));
  return v;
}

export async function readTable(db: PrismaClient, table: string, schema = "public") {
  const rows = await db.$queryRawUnsafe<Record<string, unknown>[]>(`SELECT * FROM ${qname(schema, table)}`);
  return rows.map((r) => plain(r) as Record<string, unknown>);
}

/** Satırları ekler. `skip` verilen sütunlar NULL yazılır (ikinci geçişte doldurulacak boş olabilen bağlar). */
export async function insertRows(db: Pick<PrismaClient, "$executeRawUnsafe">, schema: string, table: string, columns: Column[], rows: Record<string, unknown>[], skip: Set<string> = new Set()) {
  const known = columns.filter((c) => rows.length === 0 || c.name in rows[0]);
  const BATCH = Math.max(1, Math.floor(800 / Math.max(1, known.length)));
  for (let i = 0; i < rows.length; i += BATCH) {
    const part = rows.slice(i, i + BATCH);
    const params: (string | null)[] = [];
    const values = part.map((r) => `(${known.map((c) => {
      params.push(skip.has(c.name) ? null : toParam(r[c.name], c.type));
      return `CAST($${params.length} AS ${c.type})`;
    }).join(", ")})`);
    await db.$executeRawUnsafe(`INSERT INTO ${qname(schema, table)} (${known.map((c) => ident(c.name)).join(", ")}) VALUES ${values.join(", ")}`, ...params);
  }
}
