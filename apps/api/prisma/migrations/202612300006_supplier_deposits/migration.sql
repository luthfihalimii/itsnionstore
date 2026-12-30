ALTER TABLE "Account"
  ADD COLUMN supplier TEXT NOT NULL DEFAULT 'digiflazz',
  ADD COLUMN enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX "Account_supplier_key" ON "Account"(supplier);

ALTER TABLE "Reservation" ADD COLUMN supplier TEXT NOT NULL DEFAULT 'digiflazz';
UPDATE "Reservation" r SET supplier = o.supplier
FROM "Order" o WHERE o.id = r."orderId" AND o.supplier <> 'digiflazz';
CREATE INDEX "Reservation_supplier_releasedAt_idx" ON "Reservation"(supplier, "releasedAt");

-- Transfer outstanding demo debits once, leaving already settled amounts alone.
WITH pending AS (
  SELECT COALESCE(sum(d."actualCost"),0)::bigint AS amount
  FROM "Delivery" d JOIN "Order" o ON o.id=d."orderId"
  WHERE o.supplier='nusademo' AND d."debitPending"
)
INSERT INTO "Account"(id,supplier,source,debit)
SELECT 2,'nusademo','fixture',amount FROM pending;
UPDATE "Account" SET debit=debit-(SELECT debit FROM "Account" WHERE id=2) WHERE id=1;
