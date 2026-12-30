CREATE TABLE "GatewayPolicy" (
  "id" INTEGER PRIMARY KEY,
  "version" INTEGER NOT NULL DEFAULT 1,
  "dokuEnabled" BOOLEAN NOT NULL DEFAULT true,
  "dokuFixed" INTEGER,
  "dokuBps" INTEGER NOT NULL DEFAULT 0,
  "mayarEnabled" BOOLEAN NOT NULL DEFAULT false,
  "mayarFixed" INTEGER NOT NULL DEFAULT 0,
  "mayarBps" INTEGER NOT NULL DEFAULT 0
);
INSERT INTO "GatewayPolicy" ("id") VALUES (1);
ALTER TABLE "Payment"
  ADD COLUMN "gateway" TEXT NOT NULL DEFAULT 'doku',
  ADD COLUMN "linkId" TEXT,
  ADD COLUMN "transactionId" TEXT,
  ADD COLUMN "estimatedFee" BIGINT,
  ADD COLUMN "dokuFee" BIGINT,
  ADD COLUMN "policyVersion" INTEGER;
CREATE UNIQUE INDEX "Payment_linkId_key" ON "Payment"("linkId");
CREATE UNIQUE INDEX "Payment_transactionId_key" ON "Payment"("transactionId");
ALTER TABLE "Receipt" ADD COLUMN "gateway" TEXT NOT NULL DEFAULT 'doku';
ALTER TABLE "PaymentAttempt" ADD COLUMN "createdAt" TIMESTAMP(3);
ALTER TABLE "PaymentAttempt" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "PaymentAttempt_orderId_createdAt_idx" ON "PaymentAttempt"("orderId", "createdAt");
