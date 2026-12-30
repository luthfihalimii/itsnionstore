ALTER TABLE "Sku" ADD COLUMN "supplier" TEXT NOT NULL DEFAULT 'digiflazz';
ALTER TABLE "Order" ADD COLUMN "supplier" TEXT NOT NULL DEFAULT 'digiflazz',
  ADD COLUMN "offerCode" TEXT;
CREATE TABLE "SupplierOffer" (
  "skuId" TEXT NOT NULL REFERENCES "Sku"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "provider" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "nominal" INTEGER NOT NULL,
  "region" TEXT NOT NULL,
  "mapping" TEXT NOT NULL,
  "cost" BIGINT NOT NULL CHECK ("cost" > 0),
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  PRIMARY KEY ("skuId", "provider")
);
CREATE UNIQUE INDEX "SupplierOffer_provider_code_key" ON "SupplierOffer"("provider", "code");
