CREATE TABLE "StoreContent" (
  "id" INTEGER PRIMARY KEY CHECK ("id" = 1),
  "version" INTEGER NOT NULL DEFAULT 0,
  "data" JSONB
);
INSERT INTO "StoreContent" ("id") VALUES (1);
