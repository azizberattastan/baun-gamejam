/**
 * Geri yükleme: npm run db:restore -- <yedek.json.gz> [--verify | --force]
 *
 *   (seçenek yok)  Migrasyonları uygulanmış BOŞ veritabanına yükler. Veritabanında satır varsa durur.
 *   --force        Önce tüm tabloları boşaltır, sonra yükler. MEVCUT VERİ SİLİNİR.
 *   --verify       Geri yükleme provası: yedeği geçici bir şemaya yükler, satır sayılarını ve içerik özetlerini
 *                  yedekle karşılaştırır, sonra geçici şemayı siler. Canlı veriye dokunmaz.
 *
 * Yükleme tek bir işlem (transaction) içinde yapılır: hata olursa hiçbir şey yazılmaz.
 */
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { PrismaClient } from "@prisma/client";
import { insertOrder, insertRows, listColumns, listForeignKeys, listMigrations, listTables, qname, readTable, tableHash, toParam, type Dump } from "./db-backup-lib";

// Yerelde .env okunur; kapsayıcıda dosya yoktur, değerler doğrudan ortam değişkeni olarak verilir.
try {
  process.loadEnvFile(".env");
} catch {
  /* .env yok: ortam değişkenleri kullanılır */
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL tanımlı değil (.env dosyası ya da ortam değişkeni gerekli).");
  process.exit(1);
}
const db = new PrismaClient();
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const force = args.includes("--force"), verify = args.includes("--verify");

async function load(): Promise<Dump> {
  if (!file) throw new Error("Kullanım: npm run db:restore -- <yedek.json.gz> [--verify | --force]");
  let dump: Dump;
  try {
    dump = JSON.parse(gunzipSync(await readFile(file)).toString("utf8")) as Dump;
  } catch {
    throw new Error("Dosya okunamadı: geçerli bir yedek (.json.gz) değil ya da bozuk.");
  }
  if (dump?.meta?.app !== "baun-gamejam" || typeof dump.tables !== "object") throw new Error("Dosya bu uygulamanın yedeği değil.");
  return dump;
}

/** Yedeği geçici şemaya yükleyip içeriği karşılaştırır. */
async function drill(dump: Dump) {
  const schema = "restore_check";
  const tables = await listTables(db);
  await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await db.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  let bad = 0;
  try {
    for (const t of tables) {
      // Aynı sütunlar ve türler; yabancı anahtarlar kopyalanmaz (prova canlı tablolara bağlanmasın).
      await db.$executeRawUnsafe(`CREATE TABLE ${qname(schema, t)} (LIKE ${qname("public", t)} INCLUDING DEFAULTS)`);
      const rows = dump.tables[t] ?? [];
      await insertRows(db, schema, t, await listColumns(db, t), rows);
      const back = await readTable(db, t, schema);
      const ok = back.length === rows.length && tableHash(back) === tableHash(rows);
      if (!ok) bad++;
      console.log(`${ok ? "  ✓" : "  ✗"} ${t.padEnd(24)} ${String(rows.length).padStart(6)} satır${ok ? "" : `  (geri okunan: ${back.length})`}`);
    }
    const missing = Object.keys(dump.tables).filter((t) => !tables.includes(t));
    if (missing.length) console.log(`Uyarı: yedekte olup bu veritabanında olmayan tablolar: ${missing.join(", ")}`);
  } finally {
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  }
  if (bad) throw new Error(`${bad} tablo yedekle eşleşmedi.`);
  console.log("Prova başarılı: yedekteki tüm tablolar eksiksiz geri yüklenebiliyor. Canlı veriye dokunulmadı.");
}

async function restore(dump: Dump) {
  const tables = await listTables(db);
  const fks = await listForeignKeys(db);
  const order = insertOrder(tables, fks);
  const existing = (await Promise.all(tables.map((t) => db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM ${qname("public", t)}`)))).reduce((s, r) => s + Number(r[0].n), 0);
  if (existing > 0 && !force) throw new Error(`Veritabanında ${existing} satır var. Üzerine yazmak için --force kullanın (mevcut veri silinir) ya da boş bir veritabanına yükleyin.`);
  const have = await listMigrations(db);
  if (have.join() !== dump.meta.migrations.join()) console.warn(`Uyarı: migrasyon listesi yedekle aynı değil (yedek: ${dump.meta.migrations.at(-1)}, veritabanı: ${have.at(-1)}).`);

  const columns = new Map(await Promise.all(tables.map(async (t) => [t, await listColumns(db, t)] as const)));
  // Boş olabilen yabancı anahtar sütunları ilk geçişte boş bırakılır (döngüsel bağlar için).
  const deferred = new Map(tables.map((t) => [t, new Set(fks.filter((f) => f.tbl === t && f.nullable).map((f) => f.col))]));
  // Birincil anahtarlar işlemden ÖNCE okunur: işlem sürerken başka bağlantıdan sorgu yapılmaz
  // (tek bağlantılı havuzda kendi kendini beklemeye düşmemek için).
  const pks = new Map<string, string>();
  for (const t of tables) if (deferred.get(t)!.size > 0 && (dump.tables[t]?.length ?? 0) > 0) pks.set(t, await primaryKey(t));
  await db.$transaction(async (tx) => {
    if (existing > 0) await tx.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => qname("public", t)).join(", ")} CASCADE`);
    for (const t of order) await insertRows(tx, "public", t, columns.get(t)!, dump.tables[t] ?? [], deferred.get(t));
    for (const t of order) {
      const cols = columns.get(t)!.filter((c) => deferred.get(t)!.has(c.name));
      if (cols.length === 0) continue;
      const pk = pks.get(t);
      if (!pk) continue;
      for (const row of dump.tables[t] ?? []) {
        const set = cols.filter((c) => row[c.name] !== null && row[c.name] !== undefined);
        if (set.length === 0) continue;
        const params = set.map((c) => toParam(row[c.name], c.type));
        await tx.$executeRawUnsafe(
          `UPDATE ${qname("public", t)} SET ${set.map((c, i) => `"${c.name}" = CAST($${i + 1} AS ${c.type})`).join(", ")} WHERE "${pk}" = $${set.length + 1}`, ...params, String(row[pk]));
      }
    }
  }, { timeout: 600_000, maxWait: 20_000 });
  for (const t of order) {
    const n = Number((await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM ${qname("public", t)}`))[0].n);
    if (n !== (dump.tables[t]?.length ?? 0)) throw new Error(`${t}: beklenen ${dump.tables[t]?.length ?? 0} satır, yüklenen ${n}.`);
  }
  console.log(`Geri yükleme tamam: ${order.length} tablo, ${Object.values(dump.meta.counts).reduce((a, b) => a + b, 0)} satır (yedek tarihi ${dump.meta.createdAt}).`);
  console.log("Not: storage/ klasörünü de aynı tarihli kopyadan geri yükleyin.");
}

async function primaryKey(table: string): Promise<string> {
  const rows = await db.$queryRawUnsafe<{ col: string }[]>(
    `SELECT a.attname AS col FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey) WHERE i.indrelid = $1::regclass AND i.indisprimary`, `"${table}"`);
  if (rows.length !== 1) throw new Error(`${table}: tek sütunlu birincil anahtar bekleniyordu.`);
  return rows[0].col;
}

load().then((d) => (verify ? drill(d) : restore(d))).catch((e) => {
  console.error("Geri yükleme başarısız:", e instanceof Error ? e.message : e);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
