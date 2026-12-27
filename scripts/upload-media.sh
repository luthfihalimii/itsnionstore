#!/bin/sh
set -eu
: "${R2_BUCKET:?Isi nama bucket gambar publik di R2_BUCKET}"
cd "$(dirname "$0")/../apps/web/public"
for file in media/*.webp; do
  test -f "$file"
  bunx wrangler@4 r2 object put "$R2_BUCKET/$file" --remote --file "$file" --content-type image/webp
done
