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
  assert.equal(env.SUPPLIER, "digiflazz")
  for (const k of ["LIVE_TRANSACTIONS","DIGIFLAZZ_TESTING","DOKU_SANDBOX","MAYAR_SANDBOX","MAYAR_ENABLED"])
    assert.equal(env[k], "false")
  for (const k of ["STORE_PASSWORD","POSTGRES_PASSWORD"]) assert.ok(!(k in env))
'
