#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 -U postgres -d store <<'SQL'
\getenv password STORE_PASSWORD
CREATE ROLE store LOGIN PASSWORD :'password';
ALTER DATABASE store OWNER TO store;
\getenv runtime API_DB_PASSWORD
CREATE ROLE store_api LOGIN PASSWORD :'runtime';
SQL
