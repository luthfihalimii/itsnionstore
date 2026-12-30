ALTER TABLE "SupplierOffer" ADD COLUMN bonus INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "SupplierPrice" (
  id SERIAL PRIMARY KEY,
  provider TEXT NOT NULL,
  code TEXT NOT NULL,
  cost BIGINT NOT NULL CHECK (cost > 0),
  at TIMESTAMP(3) NOT NULL
);
CREATE INDEX "SupplierPrice_provider_code_id_idx" ON "SupplierPrice"(provider, code, id);
