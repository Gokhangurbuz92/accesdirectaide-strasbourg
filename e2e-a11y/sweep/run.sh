#!/bin/bash
# R13 — RGAA-oriented accessibility sweep of every route × six languages (NOT an RGAA audit; see README). LAB only: builds the app with every surface opened
# by its switch (unless SWEEP_DIST points to a build), starts e2e-r47/admin/serve.mjs (built app + real API, synthetic sessions) on its own DISPOSABLE
# database and ports, runs the sweep, writes the JSON (SWEEP_OUT) and the Markdown report (SWEEP_MD), then stops its own server and drops its database.
# Never :3000, never Production, never `pkill` (only the PID it started).
#   npm run a11y:sweep                                     # everything (fr,en,tr,ar,de,uk)
#   SWEEP_LANGS=fr SWEEP_ONLY=/,/aides npm run a11y:sweep  # iteration
set -u
WT=$(cd "$(dirname "$0")/../.." && pwd); P=${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}; PGPORT_=${SWEEP_PGPORT:-55434}
PORT=${SWEEP_PORT:-5196}; CONTROL=${SWEEP_CONTROL_PORT:-5296}
[ "$PORT" = 3000 ] || [ "$CONTROL" = 3000 ] && { echo "port 3000 is the owner LAB"; exit 3; }
DB=${SWEEP_DB:-ada_r13_sweep_test}; case "$DB" in *_test) ;; *) echo "database name must end with _test"; exit 3;; esac
URL=postgres://ada_test@127.0.0.1:$PGPORT_/$DB
OUT=${SWEEP_OUT:-$WT/test-results/rgaa-sweep/sweep.json}; MD=${SWEEP_MD:-${OUT%.json}.md}; mkdir -p "$(dirname "$OUT")"
cd "$WT"
DIST=${SWEEP_DIST:-}
if [ -z "$DIST" ]; then DIST=dist-lab/sweep
  VITE_PUBLIC_BETA=true VITE_PUBLIC_BETA_OPEN_SURFACES=accounts,pro,institution,appointments,video,communications,documents,diagnostic,admin \
  VITE_PUBLIC_BETA_ACCOUNTS_SCOPE=full npx --no-install vite build --outDir "$DIST" --emptyOutDir >/dev/null || { echo "build failed"; exit 1; }
fi
CREDS=$(mktemp); chmod 600 "$CREDS"
q() { "$P/psql" -h 127.0.0.1 -p "$PGPORT_" -U postgres -d postgres -Atq -c "$1"; }
q "drop database if exists $DB" >/dev/null; q "create database $DB owner ada_test encoding 'UTF8' template template0 locale 'C'" || exit 1; q "alter database $DB set timezone to 'UTC'"
"$P/psql" -h 127.0.0.1 -p "$PGPORT_" -U ada_test -d "$DB" -Atq -c "create extension unaccent; create extension pg_trgm; create extension vector;"
DATABASE_URL=$URL node --input-type=module -e "
import pg from 'pg'; import { drizzle } from 'drizzle-orm/node-postgres'; import { migrate } from 'drizzle-orm/node-postgres/migrator';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); await migrate(drizzle(c), { migrationsFolder: process.cwd() + '/drizzle' }); await c.end();" || exit 1
env -i PATH="$PATH" HOME="$HOME" TZ=UTC DATABASE_URL=$URL ADA_ENCRYPTION_KEY=$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))') npx --no-install tsx scripts/geo-load.mjs --departements=67 >/dev/null 2>&1 || echo "geo-load failed"
env -i PATH="$PATH" HOME="$HOME" LANG=fr_FR.UTF-8 TZ=UTC DATABASE_URL=$URL R47_CREDS=$CREDS R47_PORT=$PORT R47_CONTROL_PORT=$CONTROL R47_DIST=$DIST \
  node --import tsx e2e-r47/admin/serve.mjs > "${SWEEP_LOG:-/dev/null}" 2>&1 & SRV=$!
trap 'kill $SRV 2>/dev/null; rm -f "$CREDS"; q "drop database if exists $DB" >/dev/null' EXIT
UP=0; for i in $(seq 1 90); do [ -s "$CREDS" ] && curl -s -o /dev/null "http://127.0.0.1:$CONTROL/hds" && { UP=1; break; }; sleep 1; done
[ "$UP" = 1 ] || { echo "LAB server did not start"; exit 1; }
# one verified synthetic aide and démarche (D-5 v2 fields) so that the record templates render
"$P/psql" -h 127.0.0.1 -p "$PGPORT_" -U ada_test -d "$DB" -Atq -c "
INSERT INTO \"Aide\" (id, slug, titre, cest_quoi, categorie, statut, launch_eligible, verification_status, verified_by, territory_verified, data_origin, date_verification, source_url, \"updatedAt\", published_at)
VALUES ('fa4-aide', 'aide-synthetique-fa4', 'Aide synthétique FA4 pour le loyer', 'Fiche de test synthétique : aide pour payer le loyer.', 'logement', 'publie', true, 'VERIFIED', 'verification-automatique', true, 'official_source', NOW() - interval '3 days', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F12006', NOW(), NOW() - interval '3 days') ON CONFLICT DO NOTHING;
INSERT INTO \"Demarche\" (id, slug, titre, description_courte, categorie, statut, launch_eligible, verification_status, verified_by, territory_verified, data_origin, date_verification, source_url, \"updatedAt\")
VALUES ('fa4-dem', 'demarche-synthetique-fa4', 'Démarche synthétique FA4 : demander un logement social', 'Fiche de test synthétique.', 'logement', 'publie', true, 'VERIFIED', 'verification-automatique', true, 'official_source', NOW() - interval '3 days', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F869', NOW()) ON CONFLICT DO NOTHING;" >/dev/null || echo "record seed failed (detail pages will show their not-found state)"
env -i PATH="$PATH" HOME="$HOME" R47_CREDS=$CREDS SWEEP_OUT="$OUT" SWEEP_LANGS="${SWEEP_LANGS:-}" SWEEP_FULL_LANGS="${SWEEP_FULL_LANGS:-}" SWEEP_ONLY="${SWEEP_ONLY:-}" \
  SWEEP_SHOTS="${SWEEP_SHOTS:-}" SWEEP_VERBOSE="${SWEEP_VERBOSE:-}" A11Y_CHANNEL="${A11Y_CHANNEL-chrome}" \
  npx --no-install playwright test -c e2e-a11y/sweep/playwright.config.mjs "$@"; RC=$?
[ -s "$OUT" ] && node e2e-a11y/sweep/report.mjs "$OUT" "$MD" && echo "report: $MD"
echo "sweep rc=$RC"; exit $RC
