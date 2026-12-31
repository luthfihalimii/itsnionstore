ALTER TABLE "Sku" ADD COLUMN "routePriority" TEXT NOT NULL DEFAULT 'manual'
  CHECK ("routePriority" IN ('manual','cost','digiflazz','nusademo')),
  ADD COLUMN failover BOOLEAN NOT NULL DEFAULT FALSE,
  ADD CONSTRAINT "Sku_route_scope" CHECK (
    ("routePriority"='manual' AND NOT failover) OR
    ("routePriority"<>'manual' AND code='GAME170'));

CREATE TABLE "SupplierRoute" (
  "orderId" TEXT PRIMARY KEY REFERENCES "Order"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  priority TEXT NOT NULL CHECK (priority IN ('cost','digiflazz','nusademo')),
  failover BOOLEAN NOT NULL,
  initial TEXT NOT NULL CHECK (initial IN ('digiflazz','nusademo')),
  code TEXT NOT NULL,
  cost BIGINT NOT NULL CHECK (cost>0),
  decision JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "switchedAt" TIMESTAMP(3),
  reason TEXT,
  "rejectedRef" TEXT UNIQUE,
  CHECK ("rejectedRef" IS NULL OR (failover AND "switchedAt" IS NOT NULL))
);
CREATE INDEX "SupplierRoute_createdAt_idx" ON "SupplierRoute"("createdAt");
CREATE INDEX "SupplierRoute_switchedAt_idx" ON "SupplierRoute"("switchedAt");
