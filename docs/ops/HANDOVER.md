# Technical handover guide, knowledge base and clean-room report (D4 § 35–38) — R11-F, 01/12/2026

Deliverable categories `TECHNICAL_HANDOVER_GUIDE` and `CLEAN_ROOM_HANDOVER_TEST_REPORT`. A **rehearsal from a clean checkout is not a real handover**:
no independent team has accepted the project (§ 38).

## 1. Knowledge base map (§ 35) — what to read, in order

| Need | Document (owner of updates: technical operator) | Update trigger |
|---|---|---|
| Product scope and vision | `README.md`, `docs/vision/`, `docs/product/` | scope decision |
| Architecture, repository, API | `docs/ARCHITECTURE.md`, `docs/api-reference.md`, `docs/openapi.json`, `api/routes.js` | new route / service |
| Database and migrations | `docs/database.md`, `drizzle/`, `scripts/db-deploy-migrate.mjs` | new migration |
| Security, privacy | `docs/security.md`, `docs/rgpd.md`, `docs/secrets-rotation.md` | new processing / key |
| Testing | `docs/testing.md`, `scripts/unit-gate.mjs` | new suite |
| Deployment and release | `docs/deployment.md`, `scripts/release-production.sh`, `scripts/release-preflight.mjs` | release procedure change |
| Operations (entry point) | `docs/ops/OPS_READINESS.md` → every `docs/ops/*` page | any ops change |
| Known issues, troubleshooting | `docs/known-issues.md`, `docs/troubleshooting.md` | incident lesson |
| Decisions | `docs/adr/`, ADR files in `docs/` | architecture decision |

Essential knowledge must not live only in AI conversation history: the owner's decision records, release evidence and checkpoints are in the owner's CONTROL
folder (outside the public repository, see § 3); the operational rules they produced are copied into `docs/ops/`.

## 2. Handover package contents (§ 36)

Scope, architecture, repository and branch (`git log`), environment setup (§ 4), tooling (Node 22 `.nvmrc`, npm 10, PostgreSQL 17 locally, optional local
Ollama), dependency inventory (`docs/ops/DEPENDENCY_INVENTORY.md`), configuration requirements (`.env.example`: every variable documented, **no values**),
secret management (values only in provider consoles; rotation `docs/secrets-rotation.md`), LAB/database/migrations (§ 4), tests (`docs/testing.md`), CI/CD
(`.github/workflows/`), deployment and Production safeguards (`docs/deployment.md`, preflight), dashboards (`/admin/observabilite`, `/admin/alertes`),
monitoring (`docs/monitoring.md`, `docs/ops/EXTERNAL_WATCHDOG.md`), backup / DR (`docs/ops/BACKUP_AND_DR.md`), exit plans, security policies, known
limitations, owner decisions (`docs/ops/OPS_READINESS.md` § 4), feature status (capability register — CONTROL), responsibility register
(`docs/ops/GOVERNANCE_AND_DELEGATION.md` § 3), troubleshooting.

## 3. Files outside GitHub and how they are kept (§ 36)

| What | Where | Why not in GitHub | Access process |
|---|---|---|---|
| Environment values | Vercel, Scaleway Secret Manager, Scalingo consoles | secrets | owner grants console access; sealed kit for emergencies |
| K3 job definitions and provisioning | owner CONTROL folder (`v2/c7/provision`) | contain account ids | to move into a private repository when a second operator exists (owner) |
| Decision records, QA evidence, checkpoints, incident register | owner CONTROL folder | personal and account details; the repository is public | private storage chosen by the owner (OD-8) |
| Backup private key, signing key | owner offline | key material | sealed kit |

## 4. Reproducible development environment (§ 37) — the verified steps

1. `git clone …` ; Node 22 (`.nvmrc`) ; `npm ci`.
2. Local PostgreSQL 17 (`docker compose up -d` gives PostgreSQL + pgvector, or a local install); create a database; extensions `vector`, `unaccent`,
   `pg_trgm` are created by the migrations or beforehand.
3. `cp .env.example .env.local` and fill at least `DATABASE_URL` (local), `JWT_SECRET`, `ADA_ENCRYPTION_KEY` and `ADA_VAULT_KEY` (64 hex each, throwaway),
   `SESSION_SECRET`, `CRON_SECRET`; for `npm run doctor` also `POSTGRES_URL_NON_POOLING` (= `DATABASE_URL`). `.env.local` overrides the shell for
   drizzle — an empty line there wins.
4. `npm run db:migrate` ; `DATABASE_URL=… npm run db:seed` (49 records as drafts, local database only).
5. `npm run dev` + `npm run dev:api`; tests `npm run test:unit` (or `node scripts/unit-gate.mjs`); integration suites need a disposable database
   (`npm run test:integration`, `scripts/ci-integration.mjs`); `npm run typecheck`; `npm run lint`; `npm run build`.
No personal path or credential is required; the LAB conventions of the owner's Mac (ports 3000/5173, launchd) are optional.

## 5. Clean-room rehearsal (§ 38) — 01/12/2026

Fresh `git clone` of branch r11-ops-autonomy into an empty temporary directory, a new empty database `ada_r11f_cleanroom_test`, only the documented steps,
`env -i` (no inherited variables), synthetic data, then the database dropped.

| Step | Run 1 (docs as they were) | Fix | Run 2 (after the fix) |
|---|---|---|---|
| clone, versions (Node v22.23.2, npm 10.9.8) | OK | — | OK |
| `npm ci` | OK (warm npm cache: seconds) | — | OK |
| fill `.env.local` | values exported in the shell only | **doc**: drizzle reloads `.env.local` over the shell; keys must be 64 hex | values written into `.env.local` |
| `npm run db:migrate` | **FAIL** (`url: ''`: the empty `DATABASE_URL=` of the copied `.env.example` won) | CONTRIBUTING step 3 rewritten | OK (64 migrations) |
| `npm run db:seed` | **FAIL** — `scripts/seed.mjs` imported `runWs2R1Seed`, no longer exported (broken on every clone) | **code**: `scripts/seed.mjs` calls `runWs2ReviewSeed` (local-only, drafts) | OK — 49 inserted, 0 published |
| `npm run doctor` | **KO** (`POSTGRES_URL_NON_POOLING` missing; suggests `vercel env pull`) | **doc**: local value = `DATABASE_URL`; never pull Production env | OK |
| unit sample (job-watch + ops overview) | FAIL (base64 key refused: needs 64 hex) | doc (step 3) | OK (26 tests) |
| `npm run typecheck` | OK | — | OK |
| `npm run build` | OK | — | OK |
| diagnose a simulated failure | — | the interrupted-job scenario is simulated by `tests/integration/r11f-ops-overview-db.test.js` and diagnosed with RB-05 | rehearsed in tests |
| release preparation | not executed (needs the owner's Vercel login and Production env) | — | documented only (`docs/deployment.md`) |

Logs (step, exit code, seconds) are kept with the owner's evidence (CONTROL `OPS_AUTONOMY_2026-12-01/evidence/`).
