#!/bin/sh
set -eu
umask 077
target=${1:?Specify a new dump path outside the repository}
tmp=$(mktemp "${target}.XXXXXX")
trap 'rm -f "$tmp"' EXIT
docker compose exec -T db pg_dump -U store -d store -Fc > "$tmp"
test -s "$tmp"
ln -T "$tmp" "$target"
