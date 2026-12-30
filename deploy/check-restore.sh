#!/bin/sh
set -eu
# Only the dump enters this disposable server. No connection to the running stack.
docker run --rm -i --network none --user postgres docker.io/library/postgres:17.12-alpine sh -ec '
  export PGDATA=/tmp/restore
  initdb -D "$PGDATA" --auth-local=trust --auth-host=reject >/dev/null
  pg_ctl -D "$PGDATA" -o "-h \"\" -k /tmp" -l /tmp/restore.log -w start
  export PGHOST=/tmp
  pg_restore --exit-on-error --no-owner --no-privileges -d postgres
  psql -XAt -v ON_ERROR_STOP=1 -d postgres -c "SELECT count(*) FROM \"Account\" WHERE id = 1" | grep -qx 1
  pg_ctl -D "$PGDATA" -m fast -w stop
' < "${1:?Specify a trusted dump}"
