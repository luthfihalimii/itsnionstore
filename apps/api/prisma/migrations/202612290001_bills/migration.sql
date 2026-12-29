ALTER TABLE "Order"
  ADD COLUMN "billId" TEXT,
  ADD COLUMN "billPeriod" TEXT,
  ADD COLUMN "billPenalty" BIGINT,
  ADD COLUMN "billExpiresAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Order_open_bill" ON "Order" ("billId")
  WHERE "billId" IS NOT NULL AND "paymentStatus" <> 'EXPIRED' AND "fulfillmentStatus" <> 'FAILED';
