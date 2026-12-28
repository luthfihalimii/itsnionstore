ALTER TABLE "Promotion" ADD COLUMN "budget" BIGINT;
UPDATE "Promotion" SET "budget" = "quota"::bigint * "discount";
ALTER TABLE "Promotion" ALTER COLUMN "budget" SET NOT NULL;
ALTER TABLE "Order" ADD COLUMN "campaign" TEXT;
CREATE INDEX "Order_createdAt_campaign_idx" ON "Order"("createdAt", "campaign");
CREATE TABLE "Campaign" ("code" TEXT NOT NULL PRIMARY KEY);
CREATE TABLE "CampaignVisit" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "code" TEXT NOT NULL,
  "skuId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "CampaignVisit_createdAt_code_idx" ON "CampaignVisit"("createdAt", "code");
