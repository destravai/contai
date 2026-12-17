#!/usr/bin/env bash
# Recria um banco descartável, aplica o stub + migrações e roda os testes pgTAP.
# Uso: PGHOST=/tmp PGPORT=54329 PGUSER=postgres scripts/db/test-local.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=${TEST_DB:-contai_test}
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f scripts/db/supabase-stub.sql >/dev/null
for f in supabase/migrations/*.sql; do
  psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f" >/dev/null
done
pg_prove -d "$DB" supabase/tests/*.sql
