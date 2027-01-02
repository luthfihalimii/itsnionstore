#!/bin/sh
# Hanya memakai nilai uji. Tidak memulai layanan atau melakukan migrasi.
set -eu
umask 077
file=$(mktemp)
trap 'rm -f "$file"' EXIT
compose() {
  env -i PATH="$PATH" HOME="$HOME" docker compose --env-file "$file" -f compose.production.yaml "$@"
}
cp .env.production.example "$file"
if compose config --quiet 2>/dev/null; then
  echo 'Template kosong harus ditolak' >&2
  exit 1
fi
sed -e 's/^API_TAG=$/API_TAG=local/' \
    -e 's|^WEB_ORIGIN=$|WEB_ORIGIN=https://shop.example.test|' \
    -e 's|^DATABASE_URL=$|DATABASE_URL=postgresql://store_api@db.invalid/store|' \
    -e 's/^TRUSTED_PROXY_IP=$/TRUSTED_PROXY_IP=192.0.2.1/' \
    -e 's/^TURNSTILE_SECRET_KEY=$/TURNSTILE_SECRET_KEY=test-secret/' \
    -e 's/^CLOUDFLARE_ACCOUNT_ID=$/CLOUDFLARE_ACCOUNT_ID=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/' \
    -e 's/^R2_BUCKET=$/R2_BUCKET=test-media/' \
    -e 's/^CLOUDFLARE_R2_TOKEN=$/CLOUDFLARE_R2_TOKEN=test-token/' \
    -e '/^WORKER_VISITOR_KEY=/!s/=$/=1/' .env.production.example > "$file"
compose config --format json | node -e '
  const assert = require("node:assert/strict")
  const { services } = JSON.parse(require("node:fs").readFileSync(0))
  assert.deepEqual(Object.keys(services), ["api"])
  const { environment: env, ports, read_only } = services.api
  assert.equal(read_only, true)
  assert.equal(ports.length, 1)
  assert.equal(ports[0].host_ip, "127.0.0.1")
  for (const k of ["NODE_ENV","APP_ENV"]) assert.equal(env[k], "production")
  for (const k of ["CHECKOUT_PAUSED","DELIVERY_PAUSED"]) assert.equal(env[k], "true")
  assert.equal(env.UNPAID_CAP_RP, "0")
  assert.equal(env.TURNSTILE_SECRET_KEY, "test-secret")
  assert.equal(env.CLOUDFLARE_ACCOUNT_ID, "a".repeat(32))
  assert.equal(env.R2_BUCKET, "test-media")
  assert.equal(env.CLOUDFLARE_R2_TOKEN, "test-token")
  for (const k of ["NUXT_PUBLIC_TURNSTILE_SITE_KEY","NUXT_PUBLIC_R2_URL"]) {
    assert.ok(!(k in env))
    for (const file of [".env.production.example", "apps/web/.env.example"])
      assert.ok(require("node:fs").readFileSync(file, "utf8").split("\n").includes(k + "="))
  }
  assert.equal(env.SUPPLIER, "digiflazz")
  for (const k of ["LIVE_TRANSACTIONS","DIGIFLAZZ_TESTING","DOKU_SANDBOX","MAYAR_SANDBOX","MAYAR_ENABLED"])
    assert.equal(env[k], "false")
  for (const k of ["STORE_PASSWORD","POSTGRES_PASSWORD"]) assert.ok(!(k in env))
'
# R2 opsional. Turnstile tetap wajib sekalipun semua variabel lain sudah diisi.
sed -i -e '/^CLOUDFLARE_ACCOUNT_ID=/d' -e '/^R2_BUCKET=/d' -e '/^CLOUDFLARE_R2_TOKEN=/d' "$file"
compose config --quiet
sed -i '/^TURNSTILE_SECRET_KEY=/d' "$file"
if compose config --quiet 2>/dev/null; then
  echo 'Produksi tanpa secret Turnstile harus ditolak' >&2
  exit 1
fi
