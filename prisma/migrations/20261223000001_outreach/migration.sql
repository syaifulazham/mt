-- Outreach records (Events → Outreach / Overview). New enums, table and indexes only.
-- CreateEnum
CREATE TYPE "OutreachMode" AS ENUM ('PHYSICAL', 'ONLINE', 'HYBRID');

-- CreateEnum
CREATE TYPE "OutreachStatus" AS ENUM ('IN_DISCUSSION', 'CONFIRMED', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "outreaches" (
    "id" TEXT NOT NULL,
    "importKey" TEXT,
    "sheetNo" INTEGER,
    "dateText" TEXT,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "programName" TEXT NOT NULL,
    "location" TEXT,
    "outreachType" TEXT,
    "mode" "OutreachMode",
    "targetGroups" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "vip" TEXT,
    "organizedBy" TEXT,
    "status" "OutreachStatus",
    "activities" TEXT,
    "participantCount" INTEGER,
    "teacherCount" INTEGER,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "postcode" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "outreaches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "outreaches_importKey_key" ON "outreaches"("importKey");

-- CreateIndex
CREATE INDEX "outreaches_startDate_idx" ON "outreaches"("startDate");

-- CreateIndex
CREATE INDEX "outreaches_state_idx" ON "outreaches"("state");

