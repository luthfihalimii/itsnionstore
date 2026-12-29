-- AlterTable
ALTER TABLE "Refund" ADD COLUMN     "amount" BIGINT;

-- CreateTable
CREATE TABLE "OrderLine" (
    "orderId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "ref" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "supplierCode" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "mapping" TEXT NOT NULL,
    "mappingVersion" INTEGER NOT NULL,
    "destination" TEXT NOT NULL,
    "destinationMasked" TEXT NOT NULL,
    "destinationHash" TEXT NOT NULL,
    "priceVersion" INTEGER NOT NULL,
    "cost" BIGINT NOT NULL,
    "fee" BIGINT NOT NULL,
    "maxCost" BIGINT NOT NULL,
    "total" BIGINT NOT NULL,
    "discount" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING_PAYMENT',
    "finished" TIMESTAMP(3),
    "actualCost" BIGINT,
    "debitPending" BOOLEAN NOT NULL DEFAULT false,
    "serial" TEXT,
    "refundId" TEXT,

    CONSTRAINT "OrderLine_pkey" PRIMARY KEY ("orderId","position")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrderLine_ref_key" ON "OrderLine"("ref");

-- CreateIndex
CREATE INDEX "OrderLine_destinationHash_idx" ON "OrderLine"("destinationHash");

-- CreateIndex
CREATE INDEX "OrderLine_finished_status_idx" ON "OrderLine"("finished", "status");

-- AddForeignKey
ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
