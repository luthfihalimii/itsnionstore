#!/bin/sh
set -eu
if [ -n "${API_DB_PASSWORD:-}" ] || [ -n "${STORE_PASSWORD:-}" ]; then
  DATABASE_URL=$(node -e '
    const runtime = process.env.API_DB_PASSWORD
    const user = runtime ? "store_api" : "store"
    const password = encodeURIComponent(runtime || process.env.STORE_PASSWORD)
    process.stdout.write("postgresql://" + user + ":" + password + "@db:5432/store")
  ')
  export DATABASE_URL
  unset STORE_PASSWORD API_DB_PASSWORD
fi
if [ "${2:-}" = migrate ] && [ "${3:-}" = deploy ]; then
  "$@"
  exec node - <<'JS'
const client = new (require('pg').Client)({connectionString: process.env.DATABASE_URL})
async function grant() {
  await client.connect()
  try {
    await client.query(`
      REVOKE CREATE ON SCHEMA public FROM PUBLIC;
      GRANT USAGE ON SCHEMA public TO store_api;
      GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO store_api;
      REVOKE ALL ON "_prisma_migrations" FROM store_api;
      REVOKE UPDATE, DELETE ON "Audit" FROM store_api;
      GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO store_api;
      GRANT DELETE ON "Session", "CustomerSession", "CustomerCode", "CodeRequest",
        "Favorite", "SavedTarget", "Collection", "Guest", "PaymentAttempt", "CampaignVisit" TO store_api;
    `)
  } finally {
    await client.end()
  }
}
grant().catch(() => { console.error('Gagal menetapkan hak akses store_api'); process.exitCode = 1 })
JS
fi
exec "$@"
