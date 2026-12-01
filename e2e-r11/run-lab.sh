#!/usr/bin/env bash
# R11 UX / accessibility review — the whole re-runnable chain on a DISPOSABLE synthetic LAB (never port 3000, never Production, loopback *_test only):
#   1. a fresh database ada_hux_<run>_test on the test cluster 127.0.0.1:55434 (unaccent, pg_trgm, vector), every migration of drizzle/
#   2. the build of this tree (vite build into a temporary directory)
#   3. fresh random secrets (never printed), the fictional CDGG pilot (scripts/lab/seed-cdgg-conseil.mjs), the synthetic catalogue (e2e-r47/quality/seed.mjs),
#      the rotation members (e2e-r47/quality/load-accounts.mjs), the LAB server (e2e-r47/journeys/serve.mjs, capability enforcement OFF), the R11 layer
#      (scripts/lab/r11-ux-seed.mjs, through the real API), the role sessions (e2e-r47/quality/mint.mjs)
#   4. Playwright e2e-r11/r11-surfaces.spec.mjs (extra arguments are passed to it); R11UX_SHOTS=<dir> also captures the D3 §37.3 screenshots
#   5. stops the server it started (its own PID only) and drops the database unless R11UX_KEEP_DB=1.
#   R11UX_PORT (default 4175), R11UX_CHANNEL=chrome to use the installed Chrome instead of the bundled Chromium, R11UX_REPORT_ONLY=1 to record without failing.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
PORT="${R11UX_PORT:-4175}"; [ "$PORT" = 3000 ] && { echo 'port 3000 is the owner LAB'; exit 3; }
RUN="$(date +%s)"; DB="ada_hux_${RUN}_test"; PGARGS=(-h 127.0.0.1 -p 55434 -U "${PGUSER:-ada_test}")
WORK="$(mktemp -d "${TMPDIR:-/tmp}/r11ux.XXXXXX")"; chmod 700 "$WORK"
node -e "require('net').createServer().once('error',()=>{console.error('port $PORT busy');process.exit(3)}).listen($PORT,'127.0.0.1',function(){this.close()})"
psql "${PGARGS[@]}" -d postgres -qc "CREATE DATABASE $DB"
psql "${PGARGS[@]}" -d "$DB" -qc 'CREATE EXTENSION IF NOT EXISTS unaccent; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS vector;'
h() { openssl rand -hex 32; }
export DATABASE_URL="postgres://${PGUSER:-ada_test}@127.0.0.1:55434/$DB" NODE_ENV=development VERCEL_ENV=development TZ=UTC LANG=fr_FR.UTF-8
export WS2_REQUIRE_LOCAL_DB=1 ADA_PUBLIC_CONTENT_MODE=lab MAILER_PROVIDER=test OLLAMA_BASE_URL=http://127.0.0.1:9 ADA_VEILLE=off ADA_VERIFICATION_NETWORK=off
export ADA_LOCAL_STORAGE_DIR="$WORK/storage" JWT_SECRET="$(h)" AUTH_SECRET="$(h)" ADA_ENCRYPTION_KEY="$(h)" CRON_SECRET="$(h)" BYPASS_SECRET="$(h)" ADA_VAULT_KEY="$(h)" ADMIN_TOKEN="$(h)" SESSION_SECRET="$(h)"
unset OPENAI_API_KEY ADA_CAPABILITY_ENFORCEMENT
SERVER=""
cleanup() { [ -n "$SERVER" ] && kill "$SERVER" 2>/dev/null || true; [ "${R11UX_KEEP_DB:-0}" = 1 ] || psql "${PGARGS[@]}" -d postgres -qc "DROP DATABASE IF EXISTS $DB" || true; rm -rf "$WORK"; }
trap cleanup EXIT
node --input-type=module -e "import pg from 'pg'; const {drizzle}=await import('drizzle-orm/node-postgres'); const {migrate}=await import('drizzle-orm/node-postgres/migrator');
  const c=new pg.Client({connectionString:process.env.DATABASE_URL}); await c.connect(); await migrate(drizzle(c),{migrationsFolder:'drizzle'}); await c.end();"
npx vite build --outDir "$WORK/dist" --logLevel warn
node --import tsx scripts/lab/seed-cdgg-conseil.mjs seed --credentials "$WORK/creds.json" | grep '^SEEDED'
node --import tsx e2e-r47/quality/seed.mjs --out "$WORK/catalogue.json"
node --import tsx e2e-r47/quality/load-accounts.mjs --out "$WORK/load.json"
R47_PORT="$PORT" R47_DIST="$WORK/dist" node --import tsx e2e-r47/journeys/serve.mjs > "$WORK/server.log" 2>&1 & SERVER=$!
for _ in $(seq 1 60); do curl -sf "http://127.0.0.1:$PORT/__lab/health" >/dev/null && break; sleep 1; done
R11UX_BASE="http://127.0.0.1:$PORT" node --import tsx scripts/lab/r11-ux-seed.mjs --out "$WORK/r11seed.json" | grep -E '^(FAIL|R11)' || true
node --import tsx e2e-r47/quality/mint.mjs --out "$WORK/tokens.json"
R11UX_BASE="http://127.0.0.1:$PORT" R11UX_TOKENS="$WORK/tokens.json" R11UX_SEED="$WORK/r11seed.json" R11UX_OUT="${R11UX_OUT:-$ROOT/test-results/r11-ux}" \
  npx playwright test -c e2e-r11/playwright.config.mjs "$@"
