import "server-only";
import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  APP_URL: z.string().url().default("http://localhost:3000"),
  ALLOWED_EMAIL_DOMAINS: z.string().default("ogr.balikesir.edu.tr,balikesir.edu.tr"),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default("BAÜN Game Jam <noreply@example.com>"),
  /** Dış zamanlayıcının /api/cron/tick adresini çağırırken kullandığı gizli anahtar (isteğe bağlı). */
  CRON_SECRET: z.string().min(24).optional(),
  /** Uygulamanın önündeki güvenilir vekil sayısı: istemci IP'si X-Forwarded-For başlığının sağdan kaçıncı değerinden okunur (0 = başlığa güvenme). */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

// Eksik/hatalı ortam değişkeninde uygulama açılışta anlaşılır bir hatayla durur.
export const env = schema.parse(process.env);

export const allowedEmailDomains = env.ALLOWED_EMAIL_DOMAINS.split(",")
  .map((d) => d.trim().toLowerCase())
  .filter(Boolean);

export const isProd = env.NODE_ENV === "production";
