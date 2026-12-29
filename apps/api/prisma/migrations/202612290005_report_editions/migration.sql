CREATE TABLE "ReportEdition" (
  "id" SERIAL PRIMARY KEY,
  "startDay" TEXT NOT NULL,
  "endDay" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "summary" JSONB NOT NULL
);
CREATE UNIQUE INDEX "ReportEdition_startDay_endDay_revision_key"
  ON "ReportEdition" ("startDay", "endDay", "revision");
