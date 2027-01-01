/**
 * Veritabanı yedeği: npm run db:backup [-- <hedef-klasör>]
 * Tüm tabloları tek bir sıkıştırılmış JSON dosyasına yazar (backups/yedek-<tarih>.json.gz).
 * Yedek KİŞİSEL VERİ içerir (ad, e-posta, öğrenci no, şifre özetleri): erişimi kısıtlı, şifreli bir yerde saklayın.
 * Yüklenen dosyalar (storage/ klasörü) bu yedeğe dahil değildir; ayrıca kopyalanmalıdır.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { PrismaClient } from "@prisma/client";
import { listMigrations, listTables, readTable, tableHash, type Dump } from "./db-backup-lib";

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

async function main() {
  const dir = path.resolve(process.argv[2] ?? "backups");
  const tables = await listTables(db);
  const migrations = await listMigrations(db);
  // Tutarlı anlık görüntü: tüm tablolar tek bir (yinelenebilir okuma) işlem içinde okunur.
  const dump = await db.$transaction(async (tx) => {
    const out: Dump = { meta: { createdAt: new Date().toISOString(), app: "baun-gamejam", migrations, counts: {} }, tables: {} };
    for (const t of tables) {
      out.tables[t] = await readTable(tx as unknown as PrismaClient, t);
      out.meta.counts[t] = out.tables[t].length;
    }
    return out;
  }, { isolationLevel: "RepeatableRead", timeout: 120_000, maxWait: 20_000 });

  await mkdir(dir, { recursive: true });
  const stamp = dump.meta.createdAt.replace(/[:T]/g, "-").slice(0, 19);
  const file = path.join(dir, `yedek-${stamp}.json.gz`);
  const gz = gzipSync(Buffer.from(JSON.stringify(dump)), { level: 9 });
  await writeFile(file, gz, { flag: "wx", mode: 0o600 });
  const total = Object.values(dump.meta.counts).reduce((a, b) => a + b, 0);
  console.log(`Yedek yazıldı: ${file}`);
  console.log(`${tables.length} tablo, ${total} satır, ${(gz.length / 1024).toFixed(1)} KB · son migrasyon: ${dump.meta.migrations.at(-1) ?? "yok"}`);
  console.log(`İçerik özeti: ${tableHash(Object.entries(dump.meta.counts).map(([t, n]) => ({ t, n })))}`);
  console.log("Not: storage/ klasörü (transkript, medya, oyun derlemeleri) ayrıca yedeklenmelidir.");
}

main().catch((e) => {
  console.error("Yedekleme başarısız:", e instanceof Error ? e.message : e);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
