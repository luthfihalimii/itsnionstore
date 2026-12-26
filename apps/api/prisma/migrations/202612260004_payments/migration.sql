-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "expiredAt" TIMESTAMP(3),
ADD COLUMN     "refundStartedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Payment" (
    "orderId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "url" TEXT,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("orderId")
);

-- CreateTable
CREATE TABLE "PaymentAttempt" (
    "guestId" TEXT NOT NULL,
    "attempt" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,

    CONSTRAINT "PaymentAttempt_pkey" PRIMARY KEY ("guestId","attempt")
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL,
    "orderId" TEXT,
    "reference" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "primary" BOOLEAN NOT NULL,
    "eventId" TEXT NOT NULL,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Delivery" (
    "orderId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "started" TIMESTAMP(3) NOT NULL,
    "lastSent" TIMESTAMP(3) NOT NULL,
    "checks" INTEGER NOT NULL DEFAULT 0,
    "finished" TIMESTAMP(3),
    "actualCost" BIGINT,
    "serial" TEXT,
    "debitPending" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Delivery_pkey" PRIMARY KEY ("orderId")
);

-- CreateTable
CREATE TABLE "Review" (
    "id" TEXT NOT NULL,
    "identity" TEXT NOT NULL,
    "orderId" TEXT,
    "reason" TEXT NOT NULL,
    "receiptId" TEXT,
    "eventId" TEXT,
    "blocks" BOOLEAN NOT NULL,
    "opened" TIMESTAMP(3) NOT NULL,
    "resolved" TIMESTAMP(3),

    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "received" TIMESTAMP(3) NOT NULL,
    "processed" TIMESTAMP(3),

    CONSTRAINT "ProviderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Payment_requestId_key" ON "Payment"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_reference_key" ON "Receipt"("reference");

-- CreateIndex
CREATE INDEX "Receipt_orderId_idx" ON "Receipt"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "Delivery_ref_key" ON "Delivery"("ref");

-- CreateIndex
CREATE UNIQUE INDEX "Review_identity_key" ON "Review"("identity");

-- CreateIndex
CREATE INDEX "Review_orderId_resolved_idx" ON "Review"("orderId", "resolved");

-- CreateIndex
CREATE INDEX "Job_state_due_idx" ON "Job"("state", "due");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Payment"("orderId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "Receipt_primary" ON "Receipt"("orderId") WHERE "primary";
