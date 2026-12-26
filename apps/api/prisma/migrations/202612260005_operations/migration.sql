-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "manual" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "accessId" TEXT,
ADD COLUMN     "lastCheck" TIMESTAMP(3),
ADD COLUMN     "recoveryExpires" TIMESTAMP(3),
ADD COLUMN     "recoveryHash" TEXT;

-- AlterTable
ALTER TABLE "Review" ADD COLUMN     "assignee" TEXT,
ADD COLUMN     "editor" TEXT,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "proof" TEXT,
ADD COLUMN     "summary" TEXT,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "ProviderEvent" ADD COLUMN     "duplicates" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "orderId" TEXT;

-- CreateTable
CREATE TABLE "Settlement" (
    "id" SERIAL NOT NULL,
    "receiptId" TEXT NOT NULL,
    "fee" BIGINT NOT NULL,
    "settledAt" TIMESTAMP(3) NOT NULL,
    "proof" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Settlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Refund" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "requested" TIMESTAMP(3) NOT NULL,
    "started" TIMESTAMP(3),
    "confirmed" TIMESTAMP(3),
    "returned" TIMESTAMP(3),
    "proof" TEXT,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefundAttempt" (
    "key" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "refundId" TEXT NOT NULL,
    "status" TEXT NOT NULL,

    CONSTRAINT "RefundAttempt_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "Settlement_receiptId_id_idx" ON "Settlement"("receiptId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_receiptId_key" ON "Refund"("receiptId");

-- CreateIndex
CREATE UNIQUE INDEX "Order_recoveryHash_key" ON "Order"("recoveryHash");

-- CreateIndex
CREATE INDEX "ProviderEvent_orderId_idx" ON "ProviderEvent"("orderId");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_accessId_fkey" FOREIGN KEY ("accessId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Receipt"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Receipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Receipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundAttempt" ADD CONSTRAINT "RefundAttempt_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

