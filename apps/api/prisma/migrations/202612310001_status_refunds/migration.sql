CREATE TABLE "ServiceNotice" (
  id SERIAL PRIMARY KEY,
  category TEXT NOT NULL,
  service TEXT NOT NULL CHECK (service IN ('payment','delivery')),
  state TEXT NOT NULL CHECK (state IN ('auto','degraded','maintenance','down')),
  at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ServiceNotice_category_service_id_idx" ON "ServiceNotice"(category,service,id);

CREATE TABLE "RefundPolicy" (
  channel TEXT PRIMARY KEY CHECK (channel='QRIS_DOKU'),
  version INTEGER NOT NULL DEFAULT 1,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  "perRefund" INTEGER NOT NULL CHECK ("perRefund" BETWEEN 1 AND 500000),
  daily INTEGER NOT NULL CHECK (daily BETWEEN "perRefund" AND 5000000)
);
INSERT INTO "RefundPolicy"(channel,"perRefund",daily) VALUES ('QRIS_DOKU',50000,200000);

ALTER TABLE "Refund" ADD COLUMN automatic BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX "Refund_automatic_requested_idx" ON "Refund"(automatic,requested);
CREATE TABLE "FixtureRefund" (
  "refundId" TEXT PRIMARY KEY REFERENCES "Refund"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "receiptRef" TEXT NOT NULL UNIQUE,
  amount BIGINT NOT NULL CHECK (amount > 0),
  returned TIMESTAMP(3) NOT NULL
);
