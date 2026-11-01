#!/usr/bin/env bash
# Builds a throwaway local Postgres database, applies every migration in order
# and runs the database tests. Nothing here touches Supabase.
#
#   ADMIN_URL   Postgres superuser connection WITHOUT a database name,
#               e.g. postgresql://postgres:postgres@localhost:5432
#   STAGE_ENUMS 1 to make matches.status/stage real enums (default 0)
#
# Run it with: npm run test:db
set -euo pipefail

cd "$(dirname "$0")/.."

ADMIN_URL="${ADMIN_URL:-postgresql://postgres@localhost:5432}"
DB="${TEST_DB_NAME:-group_stage_test}"
STAGE_ENUMS="${STAGE_ENUMS:-0}"
PSQL=(psql -v ON_ERROR_STOP=1 -q -X)

"${PSQL[@]}" "$ADMIN_URL/postgres" -c "drop database if exists $DB with (force)" -c "create database $DB"

URL="$ADMIN_URL/$DB"

run() { echo "-- $1"; "${PSQL[@]}" -v stage_enums="$STAGE_ENUMS" "$URL" -f "$1"; }

run tests/db/00_supabase_stub.sql
run tests/db/01_base_schema.sql
run supabase/policies.sql

PHASES=$(ls supabase/phase*.sql | sort -V)

for f in $PHASES; do
  run "$f"
done

# Running a migration twice must be harmless.
for f in $PHASES; do
  echo "-- re-run $f"
  "${PSQL[@]}" "$URL" -f "$f" >/dev/null
done

for t in tests/db/test_*.sql; do
  echo "== $t"
  status=0
  out=$("${PSQL[@]}" -o /dev/null "$URL" -f "$t" 2>&1) || status=$?
  echo "$out" | grep -E "PASS|FAIL|passed|ERROR" | sed 's/^psql:[^ ]* //; s/^NOTICE:  //' || true
  if [ "$status" -ne 0 ]; then
    echo "$out" | tail -15
    echo "Database tests FAILED ($t)."
    exit 1
  fi
done

# Upgrade path: a database that already holds data from phase 8 must keep
# everything public when phase 9 (drafts) is applied.
UP="${DB}_upgrade"
"${PSQL[@]}" "$ADMIN_URL/postgres" -c "drop database if exists $UP with (force)" -c "create database $UP"
UPURL="$ADMIN_URL/$UP"

echo "== upgrade path (phase 8 data, then phase 9)"
for f in tests/db/00_supabase_stub.sql tests/db/01_base_schema.sql supabase/policies.sql; do
  "${PSQL[@]}" -v stage_enums="$STAGE_ENUMS" "$UPURL" -f "$f" >/dev/null
done
for n in 1 2 3 4 5 6 7 8; do
  "${PSQL[@]}" "$UPURL" -f "supabase/phase$n.sql" >/dev/null
done
"${PSQL[@]}" "$UPURL" -f tests/db/upgrade_seed.sql >/dev/null
"${PSQL[@]}" "$UPURL" -f supabase/phase9.sql >/dev/null

status=0
out=$("${PSQL[@]}" -o /dev/null "$UPURL" -f tests/db/upgrade_check.sql 2>&1) || status=$?
echo "$out" | grep -E "PASS|FAIL|passed|ERROR" | sed 's/^psql:[^ ]* //; s/^NOTICE:  //' || true
if [ "$status" -ne 0 ]; then
  echo "$out" | tail -15
  echo "Upgrade check FAILED."
  exit 1
fi

echo "All database tests passed."
