ALTER TABLE "StatementEntry"
  ADD COLUMN "importId" INTEGER REFERENCES "Audit"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "rowNumber" INTEGER;
CREATE INDEX "StatementEntry_importId_idx" ON "StatementEntry"("importId");

-- Existing overdue receipts require a deliberate historical reconciliation.
ALTER TABLE "Receipt" ADD COLUMN "monitorSettlement" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Receipt" SET "monitorSettlement" = true
WHERE "paidAt" > timezone('UTC', statement_timestamp()) - interval '48 hours';
ALTER TABLE "Receipt" ALTER COLUMN "monitorSettlement" SET DEFAULT true;
CREATE INDEX "Receipt_monitorSettlement_paidAt_id_idx" ON "Receipt"("monitorSettlement","paidAt",id);
