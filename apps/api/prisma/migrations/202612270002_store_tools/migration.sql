ALTER TABLE "Account" ADD COLUMN "maintenance" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Order" ADD COLUMN "promoCode" TEXT, ADD COLUMN "discount" BIGINT NOT NULL DEFAULT 0;
CREATE INDEX "Order_promoCode_paymentStatus_idx" ON "Order" ("promoCode","paymentStatus");
CREATE TABLE "Promotion" (
  "code" TEXT PRIMARY KEY, "skuId" TEXT NOT NULL, "flash" BOOLEAN NOT NULL,
  "discount" INTEGER NOT NULL, "minimum" INTEGER NOT NULL, "quota" INTEGER NOT NULL,
  "perGuest" INTEGER NOT NULL, "starts" TIMESTAMP(3) NOT NULL, "ends" TIMESTAMP(3) NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true
);
CREATE INDEX "Promotion_skuId_active_idx" ON "Promotion" ("skuId","active");
CREATE TABLE "Collection" (
 "name" TEXT PRIMARY KEY, "slugs" TEXT[] NOT NULL, "sort" INTEGER NOT NULL, "published" BOOLEAN NOT NULL
);
