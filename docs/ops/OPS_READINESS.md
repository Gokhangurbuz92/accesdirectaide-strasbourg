# Operational readiness — entry point (D4 § 45–47, § 50, § 52) — R11-F, 01/12/2026

Deliverable category `OPERATIONAL_READINESS_REPORT` and the index of the D4 operational acceptance package. First slice (phase F): what is code, what is
documentation, what is an owner decision. Every claim points at code, a test or a recorded run; nothing was run against Production.

## 1. Deliverable index (§ 50)

| D4 deliverable | Where |
|---|---|
| OPERATIONAL_READINESS_REPORT | this page |
| FOUNDER_INDEPENDENCE_MATRIX, FOUNDER_ABSENCE_SIMULATION_REPORT | `docs/ops/FOUNDER_ABSENCE.md` |
| DEPENDENCY_AND_PROVIDER_REGISTER | `docs/ops/DEPENDENCY_INVENTORY.md` + `docs/ops/DEPENDENCY_INVENTORY.csv` |
| AUTOMATION_AND_SCHEDULED_JOBS_REGISTER | `docs/ops/SCHEDULED_JOBS_REGISTER.md` |
| MONITORING_AND_ALERTING_GUIDE | § 2 below + `docs/monitoring.md`, `docs/ops/EXTERNAL_WATCHDOG.md`, `docs/ops/Q13_OPERATIONS.md` § 4 |
| BACKUP_AND_RESTORATION_POLICY, BACKUP_RESTORATION_TEST_EVIDENCE, DISASTER_RECOVERY_PLAN | `docs/ops/BACKUP_AND_DR.md` (+ `docs/ops/RPO_RTO.md`) |
| BUSINESS_CONTINUITY_PLAN, SECURITY_INCIDENT_RESPONSE_RUNBOOK | `docs/ops/SECURITY_AND_CONTINUITY.md` (+ `docs/ops/INCIDENT_RUNBOOKS.md`) |
| ADMINISTRATIVE_DELEGATION_AND_RECOVERY_GUIDE | `docs/ops/GOVERNANCE_AND_DELEGATION.md` + `docs/ops/SECURITY_AND_CONTINUITY.md` § 5 |
| SUPPORT_OPERATING_MODEL | `docs/ops/SUPPORT_OPERATING_MODEL.md` |
| PROVIDER_EXIT_AND_MIGRATION_PLANS | `docs/ops/PROVIDER_EXIT_PLANS.md` |
| COST_QUOTA_AND_CAPACITY_REGISTER | `docs/ops/COST_QUOTA_CAPACITY.md` (+ `docs/ops/Q13_OPERATIONS.md` § 3) |
| TECHNICAL_HANDOVER_GUIDE, CLEAN_ROOM_HANDOVER_TEST_REPORT | `docs/ops/HANDOVER.md` |
| OPERATIONAL_RUNBOOK_INDEX | `docs/ops/RUNBOOK_INDEX.md` |

## 2. Monitoring and alerting (§ 8–10, § 45)

| Layer | What | Where it is seen |
|---|---|---|
| Unified overview (R11-F) | six states — en bon état, dégradé, indisponible, inconnu, désactivé, en attente de configuration; last measurement time; never green without fresh data; next actions with runbook links | `/admin/observabilite` top block ← `GET /api/admin/ops-overview` (MFA admin session, read-only) — `api/_services/ops-overview.js` |
| In-platform hourly check | 15 checks (DB, KV, KV data loss, tombstones, interrupted runs, jobs, veille, review queue, stale records, mail events/volume, security, alert channel) | `api/_handlers/cron/health-alert.js`; alerts on `/admin/alertes` |
| Alert delivery | Sentry, webhook (Healthchecks → owner e-mail), `ALERT_EMAIL`; grouped by name, at most once an hour (atomic cooldown) | `docs/runbooks.md` § 6 |
| External (independent of the platform) | GitHub hourly: public pages and API, `/api/status` components, **monitoring heartbeat**, **DNS**, **TLS expiry** (R11-F); alerts at the 2nd failure | `.github/workflows/healthcheck.yml` |
| Off-platform jobs | Healthchecks dead-man checks for backup producer and restore verifier | Healthchecks (owner) |
| Public status | `/status` (plain French, no internals) on the platform; the GitHub run history of the watchdog is public and independent of the platform | `src/pages/Status.jsx`, GitHub Actions |
| Weekly maintenance (R11-F) | dependency audit, Node support window | `.github/workflows/maintenance-weekly.yml` |

Limits said plainly: alerts reach one person; nobody is on call; runtime logs are kept 1 day; GitHub schedules are best effort; the platform cannot see
backups or provider quotas other than e-mail.

## 3. Operational reporting (§ 46)

On demand: the overview (all § 46 items that the platform records: availability of DB/KV, alerts 24 h/7 d, job execution, verification freshness, review
queue, support workload, mail consumption, founder-dependent items as « inconnu »). Daily/weekly: RB-01 / RB-02 (human reading). Monthly: the K3 restore
verifier evidence. **No scheduled external report delivery is activated** — it would send e-mail (quota and authorisation): owner decision OD-12.

## 4. Consolidated owner decisions (§ 52) — what remains, why, consequence

| ID | Decision | Why it remains | Done already | If declined | Safe without it? |
|---|---|---|---|---|---|
| OD-1 | Recorded: **no second administrator** (Y05) | owner decision 01/12 | sealed-kit design | RTO and every console action depend on the owner's availability | yes, with that consequence |
| OD-2 | Confirm domain auto-renew (GoDaddy) and card validity | registrar account | DNS/TLS now watched hourly | an expiry takes the site and mail down | no |
| OD-3 | Neon usage watch server-side: create a **read-only Neon API key** in Vercel (free, existing provider) — or keep the manual `neon_usage.sh` | needs a new secret + a small check | manual script exists | usage surprises seen only through Neon e-mails | yes (as today) |
| OD-4 | Activate tombstone copy 2 (`CONTROL/v2/k3_tombstone_key_setup.sh`, notice v7+ approved) | owner key setup | code + health checks ready | a simultaneous Upstash + DB loss blocks lawful reopening | yes until such a double loss |
| OD-5 | Mailjet plan before launch traffic (Starter « $8.10/month ») or another adapter | cost | counters + alerts at 150/day | sign-ups blocked above 200/day | yes at current volume |
| OD-6 | Set `BACKUP_MAX_AGE_HOURS=24` on the K3 producer job | job configuration | Healthchecks covers a missed run at ~15 h | own verdict stays 36 h | yes |
| OD-7 | Appoint support staff (or accept « stored, not answered » during absence) | staffing | queue + overview | requests wait | yes, honestly stated |
| OD-8 | Private storage for CONTROL records (decision records, provisioning, evidence) | account ids/personal data | — | handover needs the owner's machine | yes |
| OD-9 | Approve B11 part B (admin recovery codes: migration on `AdminUser`) | schema change | design (B11), kit design | lost phone + lost console = lockout | partly (console path) |
| OD-10 | Approve the support ticket lifecycle (migration 0067: priority, thread, queues, complaint routing; capability `support.tickets`) + notice/AIPD line | legal text + opening | built, closed in Production (LAB runs it) | lifecycle stays 4-state | yes |
| OD-11 | Run the yearly Neon restore drill and a Scalingo HDS restore drill | consoles | K3 path tested in LAB | those two procedures stay theoretical | yes |
| OD-12 | Scheduled operational summary e-mail (daily/weekly) | external delivery + mail quota | overview on demand | reports stay on demand | yes |
| OD-13 | Independent copy of non-HDS `STORAGE_*` objects | storage cost | gap documented | object loss = no recovery | yes while unused/low |
| OD-14 | Release this branch (code without migration, no capability opened — inside standing approval D-2026-12-01-03 once native QA passes) and push the two workflows (token with `workflow` scope) | release authority | tests + gates | heartbeat/TLS/DNS/maintenance checks not live | yes |

Engineering follow-up (not an owner decision): move to Node 24 before ~30/01/2027 (the weekly check will start failing 90 days before Node 22's end of
life, 30/04/2027).

## 5. Operational test coverage (§ 47) — what exists, by kind

| Area | Tests (kind) |
|---|---|
| Job execution, run records, missed / late / failed jobs | `tests/unit/ra03-job-watch.test.js` (unit), `tests/integration/ra03-cron-run-records-db.test.js` (integration) |
| Interrupted runs, overview states, MFA gate, read-only overview (R11-F) | `tests/unit/r11f-ops-overview.test.js`, `tests/unit/r11f-ops-overview-ui.test.jsx`, `tests/integration/r11f-ops-overview-db.test.js` |
| Job concurrency / duplicate prevention | `tests/unit/cron-concurrency.test.js`, `tests/integration/r41-rdv-reminder-db.test.js`, `tests/integration/r41-parcours-reminder-db.test.js` |
| Bounded retries, external provider failure | `tests/integration/fa7-partner-adapter-db.test.js`, `tests/unit/fa7-partner-adapter-contract.test.js`, `tests/unit/circuit-breaker.test.js` |
| Alerting chain, deduplication | `tests/integration/alert-drill-db.test.js`, `tests/integration/c5-kv-data-loss-db.test.js` |
| Monitoring freshness, public status | `tests/unit/pkg10-p24-public-status.test.jsx`, `tests/unit/c1-external-watchdog.test.js`, R11-F unit tests |
| Resource limits | `tests/unit/b6-mail-volume.test.js`, `tests/integration/rateLimit.test.js`, `tests/unit/rate-limit-contract.test.js` |
| Security signals | `tests/integration/r46-security-signals-db.test.js` |
| Backup integrity and restore | `tests/integration/db-backup-restore-db.test.js`, `tests/integration/v2-cloud-backup-e2e.test.js`, `tests/unit/r45-restore-replay.test.js`, LAB drill (`docs/ops/BACKUP_AND_DR.md` § 5) |
| Erasure after restore | `tests/integration/v2-erasure-tombstone-interval.test.js`, `tests/unit/d5b-tombstone-copy-replay-cli.test.js` |
| Secret protection | `tests/unit/r15-bundle-secret-scan.test.js`, gitleaks (CI) |
| Administrative gates, sole administrator wording | `tests/unit/pkg5-admin-auth.test.js`, `tests/unit/g12-sole-admin.test.js` |
| Support workflow, objection routing | `tests/integration/a20-objection-request-db.test.js` |
| Documentation matches code | `tests/unit/ra09-ops-docs-match-code.test.js` |
| Handover reproducibility | clean-room rehearsal (`docs/ops/HANDOVER.md` § 5) — a rehearsal, not an automated test |

Kinds are kept apart: unit (mocked), integration (real PostgreSQL), LAB drill (synthetic restore), external verification (none run in this slice).
Not covered yet: permission expiry of delegated roles (the feature does not exist), confidential support tickets (no thread model), a live 14-day absence.
