-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "approved" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "partnerCode" TEXT;

-- AlterTable
ALTER TABLE "CampaignVisit" ADD COLUMN     "expiresAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "inviteCode" TEXT NOT NULL DEFAULT gen_random_uuid()::text;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "benefit" TEXT,
ADD COLUMN     "cancelledCommissionAt" TIMESTAMP(3),
ADD COLUMN     "cashback" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "commission" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "commissionState" TEXT,
ADD COLUMN     "memberTier" TEXT,
ADD COLUMN     "paidCommissionAt" TIMESTAMP(3),
ADD COLUMN     "points" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "rewardDays" INTEGER,
ADD COLUMN     "verifyAt" TIMESTAMP(3),
ADD COLUMN     "verifyDays" INTEGER;

-- CreateTable
CREATE TABLE "Loyalty" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "period" INTEGER NOT NULL DEFAULT 30,
    "silver" INTEGER NOT NULL DEFAULT 3,
    "gold" INTEGER NOT NULL DEFAULT 10,
    "platinum" INTEGER NOT NULL DEFAULT 20,
    "pointsBps" INTEGER NOT NULL DEFAULT 0,
    "cashbackBps" INTEGER NOT NULL DEFAULT 0,
    "redeemCap" INTEGER NOT NULL DEFAULT 0,
    "rewardDays" INTEGER NOT NULL DEFAULT 30,
    "referralMinimum" INTEGER NOT NULL DEFAULT 0,
    "referralReward" INTEGER NOT NULL DEFAULT 0,
    "verificationDays" INTEGER NOT NULL DEFAULT 7,
    "partnerBps" INTEGER NOT NULL DEFAULT 0,
    "attributionDays" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "Loyalty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberPrice" (
    "skuId" TEXT NOT NULL,
    "member" INTEGER NOT NULL,
    "silver" INTEGER NOT NULL,
    "gold" INTEGER NOT NULL,
    "platinum" INTEGER NOT NULL,

    CONSTRAINT "MemberPrice_pkey" PRIMARY KEY ("skuId")
);

-- CreateTable
CREATE TABLE "TierChange" (
    "id" SERIAL NOT NULL,
    "customerId" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TierChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invitation" (
    "customerId" TEXT NOT NULL,
    "inviterId" TEXT NOT NULL,
    "orderId" TEXT,
    "minimum" INTEGER NOT NULL,
    "reward" INTEGER NOT NULL,
    "rewardDays" INTEGER NOT NULL,
    "verificationDays" INTEGER NOT NULL,
    "verifyAt" TIMESTAMP(3),
    "state" TEXT NOT NULL DEFAULT 'WAITING',

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("customerId")
);

-- CreateTable
CREATE TABLE "RewardLot" (
    "customerId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "balance" BIGINT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revoked" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "RewardLot_pkey" PRIMARY KEY ("source","kind")
);

-- CreateTable
CREATE TABLE "RewardEvent" (
    "id" SERIAL NOT NULL,
    "source" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RewardEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TierChange_customerId_id_idx" ON "TierChange"("customerId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_orderId_key" ON "Invitation"("orderId");

-- CreateIndex
CREATE INDEX "Invitation_state_verifyAt_idx" ON "Invitation"("state", "verifyAt");

-- CreateIndex
CREATE INDEX "Invitation_inviterId_idx" ON "Invitation"("inviterId");

-- CreateIndex
CREATE INDEX "RewardLot_customerId_expiresAt_idx" ON "RewardLot"("customerId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "RewardEvent_orderId_action_source_kind_key" ON "RewardEvent"("orderId", "action", "source", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "Campaign_partnerCode_key" ON "Campaign"("partnerCode");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_inviteCode_key" ON "Customer"("inviteCode");

-- CreateIndex
CREATE INDEX "Order_commissionState_verifyAt_idx" ON "Order"("commissionState", "verifyAt");

-- AddForeignKey
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_partnerCode_fkey" FOREIGN KEY ("partnerCode") REFERENCES "Customer"("inviteCode") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberPrice" ADD CONSTRAINT "MemberPrice_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "Sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TierChange" ADD CONSTRAINT "TierChange_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_inviterId_fkey" FOREIGN KEY ("inviterId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RewardLot" ADD CONSTRAINT "RewardLot_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RewardLot" ADD CONSTRAINT "RewardLot_source_fkey" FOREIGN KEY ("source") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RewardEvent" ADD CONSTRAINT "RewardEvent_source_kind_fkey" FOREIGN KEY ("source", "kind") REFERENCES "RewardLot"("source", "kind") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RewardEvent" ADD CONSTRAINT "RewardEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "Loyalty" DEFAULT VALUES;
