-- CreateTable
CREATE TABLE "Guest" (
    "id" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "expires" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "Guest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "invoice" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "attempt" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "supplierCode" TEXT NOT NULL,
    "mapping" TEXT NOT NULL,
    "mappingVersion" INTEGER NOT NULL,
    "destination" TEXT NOT NULL,
    "destinationHash" TEXT NOT NULL,
    "destinationMasked" TEXT NOT NULL,
    "total" BIGINT NOT NULL,
    "cost" BIGINT NOT NULL,
    "fee" BIGINT NOT NULL,
    "markup" BIGINT NOT NULL,
    "mode" TEXT NOT NULL,
    "priceVersion" INTEGER NOT NULL,
    "maxCost" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "paymentStartedAt" TIMESTAMP(3),
    "paymentStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "fulfillmentStatus" TEXT NOT NULL DEFAULT 'WAITING_PAYMENT',
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Guest_hash_key" ON "Guest"("hash");

-- CreateIndex
CREATE UNIQUE INDEX "Order_invoice_key" ON "Order"("invoice");

-- CreateIndex
CREATE INDEX "Order_guestId_createdAt_idx" ON "Order"("guestId", "createdAt");

-- CreateIndex
CREATE INDEX "Order_destinationHash_paymentStatus_idx" ON "Order"("destinationHash", "paymentStatus");

-- CreateIndex
CREATE INDEX "Order_paymentStatus_expiresAt_idx" ON "Order"("paymentStatus", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Order_guestId_attempt_key" ON "Order"("guestId", "attempt");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_id_fkey" FOREIGN KEY ("id") REFERENCES "Reservation"("orderId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

