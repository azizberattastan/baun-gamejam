-- Sentetik demo hesaplar işaretlenir; gerçek SMTP açıkken bu hesaplara e-posta gönderilmez.
-- AlterEnum
ALTER TYPE "EmailStatus" ADD VALUE 'SKIPPED';

-- AlterTable
ALTER TABLE "User" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
