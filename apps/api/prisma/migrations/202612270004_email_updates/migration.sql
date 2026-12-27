ALTER TABLE "Customer"
  ADD COLUMN "emailSubscription" TEXT,
  ADD COLUMN "emailFailed" BOOLEAN NOT NULL DEFAULT false;
