-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ApplicationStatus" ADD VALUE 'CONFIRMED';
ALTER TYPE "ApplicationStatus" ADD VALUE 'DECLINED';
ALTER TYPE "ApplicationStatus" ADD VALUE 'EXPIRED';

-- AlterTable
ALTER TABLE "Application" ADD COLUMN     "confirmDeadline" TIMESTAMP(3),
ADD COLUMN     "decidedAt" TIMESTAMP(3),
ADD COLUMN     "decidedById" TEXT,
ADD COLUMN     "decisionReason" TEXT,
ADD COLUMN     "manualOverride" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "respondedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "confirmDays" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "priorityClassBonus" DECIMAL(5,2) NOT NULL DEFAULT 5,
ADD COLUMN     "priorityRejectedBonus" DECIMAL(5,2) NOT NULL DEFAULT 5;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

