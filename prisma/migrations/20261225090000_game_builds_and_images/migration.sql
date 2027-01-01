-- CreateEnum
CREATE TYPE "GameImageKind" AS ENUM ('COVER', 'SCREENSHOT');

-- AlterTable
ALTER TABLE "GameSubmission" ADD COLUMN     "buildBytes" INTEGER,
ADD COLUMN     "buildFiles" INTEGER,
ADD COLUMN     "playToken" TEXT;

-- CreateTable
CREATE TABLE "GameImage" (
    "id" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "kind" "GameImageKind" NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GameImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GameImage_fileId_key" ON "GameImage"("fileId");

-- CreateIndex
CREATE INDEX "GameImage_gameId_kind_idx" ON "GameImage"("gameId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "GameSubmission_playToken_key" ON "GameSubmission"("playToken");

-- AddForeignKey
ALTER TABLE "GameImage" ADD CONSTRAINT "GameImage_gameId_fkey" FOREIGN KEY ("gameId") REFERENCES "Game"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameImage" ADD CONSTRAINT "GameImage_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

