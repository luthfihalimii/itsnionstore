#!/bin/sh
set -eu
umask 077
set -C
{
  for name in POSTGRES_PASSWORD STORE_PASSWORD API_DB_PASSWORD MFA_KEY DESTINATION_KEY PROVIDER_DATA_KEY; do
    value=$(openssl rand -hex 32)
    printf '%s=%s\n' "$name" "$value"
  done
} > "${1:-.env.docker}"
