import { defineConfig } from "vitest/config";

/**
 * Uçtan uca testler: gerçek tarayıcı (bilgisayardaki Microsoft Edge ya da Chrome) çalışan uygulamaya karşı sürülür.
 * Önce uygulamayı başlatın (npm run build && npm run start ya da npm run dev) ve örnek veriyi yükleyin (npm run db:seed),
 * sonra: npm run test:e2e           (farklı adres için E2E_BASE_URL=http://localhost:3100)
 * Testler veritabanına doğrudan bağlanmaz; her şeyi kullanıcı gibi tarayıcıdan yapar.
 */
export default defineConfig({
  test: {
    include: ["tests/e2e/**/*.e2e.ts"],
    environment: "node",
    fileParallelism: false,
    testTimeout: 90_000,
    hookTimeout: 120_000,
    retry: 1,
  },
});
