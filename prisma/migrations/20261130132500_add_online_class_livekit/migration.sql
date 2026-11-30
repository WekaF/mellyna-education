-- CreateEnum
CREATE TYPE "DeliveryMode" AS ENUM ('OFFLINE', 'ONLINE');

-- AlterTable
ALTER TABLE "Class" ADD COLUMN "defaultDeliveryMode" "DeliveryMode" NOT NULL DEFAULT 'OFFLINE';

-- AlterTable
ALTER TABLE "Schedule"
ADD COLUMN "deliveryMode" "DeliveryMode" NOT NULL DEFAULT 'OFFLINE',
ADD COLUMN "liveEndedAt" TIMESTAMP(3),
ADD COLUMN "liveStartedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "LiveSessionLog" (
    "id" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "studentId" TEXT,
    "role" "Role" NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),
    "durationSec" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "LiveSessionLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LiveSessionLog_scheduleId_userId_idx" ON "LiveSessionLog"("scheduleId", "userId");

-- CreateIndex
CREATE INDEX "LiveSessionLog_scheduleId_studentId_idx" ON "LiveSessionLog"("scheduleId", "studentId");

-- AddForeignKey
ALTER TABLE "LiveSessionLog" ADD CONSTRAINT "LiveSessionLog_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "Schedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;
