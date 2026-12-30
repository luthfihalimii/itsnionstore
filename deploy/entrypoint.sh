#!/bin/sh
set -eu
if [ -n "${STORE_PASSWORD:-}" ]; then
  DATABASE_URL=$(node -e '
    const password = encodeURIComponent(process.env.STORE_PASSWORD)
    process.stdout.write("postgresql://store:" + password + "@db:5432/store")
  ')
  export DATABASE_URL
  unset STORE_PASSWORD
fi
exec "$@"
