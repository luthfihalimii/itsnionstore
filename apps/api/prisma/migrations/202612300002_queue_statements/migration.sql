ALTER TABLE "Job" ADD COLUMN "provider" TEXT;
UPDATE "Job" j SET provider = p.gateway FROM "Payment" p WHERE j.kind = 'pay:' || p."orderId";
UPDATE "Job" SET provider = 'digiflazz' WHERE kind LIKE 'send:%';
UPDATE "Job" SET provider = 'mailketing' WHERE kind LIKE 'mail:%';
UPDATE "Job" SET provider = split_part(substr(kind,7),'-',1) WHERE kind LIKE 'event:%';

CREATE TABLE "StatementEntry" (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  amount BIGINT NOT NULL,
  local BIGINT,
  actor TEXT NOT NULL,
  at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewId" TEXT UNIQUE REFERENCES "Review"(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
