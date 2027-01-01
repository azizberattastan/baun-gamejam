import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * Entegrasyon testleri: servis katmanı gerçek PostgreSQL'e karşı çalışır.
 * Yerelde `npx prisma dev` tek bağlantı kabul ettiği için önce geliştirme sunucusunu durdurun.
 */
export default defineConfig({
  test: {
    include: ["tests/integration/**/*.test.ts"],
    environment: "node",
    setupFiles: ["tests/support/setup.ts"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
  resolve: {
    conditions: ["react-server"],
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // "server-only" yalnızca Next.js derlemesinde anlamlıdır; testte boş modül
      "server-only": path.resolve(import.meta.dirname, "tests/support/empty.ts"),
    },
  },
  ssr: { resolve: { conditions: ["react-server"] } },
});
