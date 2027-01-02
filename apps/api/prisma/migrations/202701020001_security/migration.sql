CREATE TABLE "CodeRequest" (
  recipient TEXT PRIMARY KEY,
  sent TIMESTAMP(3) NOT NULL
);
CREATE INDEX "CodeRequest_sent_idx" ON "CodeRequest"(sent);
CREATE INDEX "Guest_expires_idx" ON "Guest"(expires);
CREATE INDEX "Order_accessId_idx" ON "Order"("accessId");
CREATE INDEX "PaymentAttempt_createdAt_idx" ON "PaymentAttempt"("createdAt");
CREATE TABLE "VisitDay" (
  day TIMESTAMP(3) NOT NULL,
  code TEXT NOT NULL,
  visits INTEGER NOT NULL,
  selected INTEGER NOT NULL,
  PRIMARY KEY (day, code)
);
