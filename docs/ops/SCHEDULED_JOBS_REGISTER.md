# Automation and scheduled-jobs register (D4 § 13, § 11) — R11-F, 01/12/2026

Deliverable category `AUTOMATION_AND_SCHEDULED_JOBS_REGISTER`. Source of truth: `vercel.json` (schedules), `api/_utils/public-beta.js` (`SCHEDULED_JOBS`
categories and opening rules), `api/_services/job-watch.js` (`WATCHED_JOBS`: maximum tolerated delay = twice the longest gap of the schedule + 1 h, pinned
against `vercel.json` by `tests/unit/ra03-job-watch.test.js`), the job handlers in `api/_handlers/cron/`.

## 1. Common semantics (every Vercel cron)

| Aspect | Rule | Where |
|---|---|---|
| Authorisation | `CRON_SECRET` (or Vercel's cron user agent); during the beta a job runs only when named in `ADA_BETA_OPEN_JOBS`, and a category C job (it acts on people's data) also needs `ADA_JOBS_APPROVED`. Production activation and changes stay owner decisions (D4 § 13). | `api/_utils/cronAuth.js`, `api/_utils/public-beta.js` |
| Run record | one `CronRun` row per run: running → success / partial / failed / skipped (+ reason), duration, counts-only metrics, error NAME only | `api/_utils/cron-run.js` |
| Time limit | 300 s per function (`vercel.json` `maxDuration`) | — |
| Interrupted run | **R11-F:** a row still « running » after 30 min is closed as `interrupted` by the hourly health check (bounded 100 per pass, idempotent, the scheduler's own rows only, no re-run) and one grouped alert `job.interrupted` names the jobs; the per-job verdict then reads it as a failed run. The veille closes its own rows (heartbeat). | `api/_services/job-watch.js` `closeInterruptedRuns`, `api/_handlers/cron/health-alert.js` check 2d |
| Missed / late / failed | per job: FAILED (newest finished run failed or interrupted) → `job.failed.<job>`; LATE / MISSING (no good run within the tolerated delay) → `job.stale.<job>` | `api/_services/job-watch.js` |
| Overlap / near the limit | shown on the operations overview (two runs « running » at once; a run ≥ 240 s) — reported, not alerted | `api/_services/ops-overview.js` |
| Duplicates | each job is idempotent by design: KV locks (ingestion), advisory lock (veille), claim-before-send (reminders), per-event audit markers (partner outbox), approved-step records (purge) | handlers |
| Retry | **no automatic re-run** of a failed job (the next scheduled run is the retry). Inside a run, retries are bounded per job (below). | — |
| Escalation | alert → Sentry + webhook (Healthchecks `ada-ops-alerts` e-mails the owner) and/or `ALERT_EMAIL`; same alert at most once an hour (KV cooldown, atomic SET NX) | `api/_handlers/cron/health-alert.js` |
| Heartbeat of the health check itself | it cannot report its own absence: `/api/status` exposes `monitoring: fresh/stale/unknown` and the GitHub watchdog fails on `stale` (R11-F) | `api/_handlers/public-status.js`, `.github/workflows/healthcheck.yml` |

## 2. Register

| Job | Purpose | Env. | Schedule (UTC) | Cat. | Tolerated delay | In-run retry / bound | Concurrency guard | Evidence | Failure behaviour | Data / retention |
|---|---|---|---|---|---|---|---|---|---|---|
| health-alert | 15 checks (+ R12 S2 request-deadline digest, from 06:00 UTC, once per item and threshold), alert delivery, interrupted-run closing | Vercel | `7 * * * *` | B | heartbeat 135 min (watchdog) | KV calls bounded 3 s; webhook 5 s; undelivered alert re-sent next hour | KV cooldown NX | CronRun (newest success kept), alert log (50) | run `partial` when a check cannot run | none beyond counts |
| veille | official-source verification, publication / withdrawal | Vercel | `37 0-5 * * *` | A | 48 h (`ALERT_VEILLE_STALE_HOURS`) | source fetch budget per run (`ADA_VEILLE_MAX_MINUTES`); resumes where it stopped | advisory lock + heartbeat; stale rows closed `interrupted` | CronRun, ledger | records keep their last verification date | public information |
| actualites | official news ingestion | Vercel | `0 */6 * * *` | A | 13 h | per-feed failures counted | KV lock (`reset-lock` for a stuck lock, TTL otherwise) | CronRun | `partial` / `failed` | public |
| ingest-aids | Aides-territoires ingestion | Vercel | `0 3 * * *` | B | 49 h | item cap `INGESTION_MAX_ITEMS_PER_RUN` | pipeline lock (TTL) | CronRun, ImportLog | `failed` + alert | public |
| ingest-structures | structures ingestion | Vercel | `0 2 * * 0` | B | 337 h | idem | pipeline lock | CronRun | idem | public |
| parcours-reminder | Mon Parcours reminders | Vercel | `0 7 * * *` | C | 49 h | per-person send outcome; no resend loop | claim per item | CronRun | `partial` | reminder flags |
| referral-timeouts | referral deadlines; R11-H: due-task reminders + acknowledgement expiry while pro.case_management is open | Vercel | `30 7 * * *` | C | 49 h | — | row-level state transitions | CronRun | `failed` + alert | referral states |
| rdv-reminder | appointment reminders | Vercel | `0 8 * * *` | C | 49 h | claim released when a send fails; next run retries | claim-before-send (UPDATE … RETURNING) | CronRun | `partial` | reminder timestamp |
| gdpr-purge | retention purge | Vercel | `0 3 * * *` | C | 49 h | dry run unless `GDPR_PURGE_ENABLED` + policy version + approved steps | approved-steps record | CronRun (counts) | refuses to delete without approval | deletes per approved policy only |
| link-check | weekly official-link check | Vercel | `23 4 * * 1` | A | 337 h | `LINK_CHECK_MAX_REQUESTS`, `LINK_CHECK_BUDGET_SECONDS` | — | CronRun, link-check report | `partial` when the budget stops it | public |
| observatory-freeze | freeze closed observatory quarters | Vercel | `17 6 * * *` | A | 49 h | — | idempotent freeze | CronRun | `skipped` without migration 0052 | aggregates |
| partner-outbox | signed referral events to partners | Vercel | `41 * * * *` | C | 3 h | per event: abandoned after `OUTBOX_MAX_FAILED_RUNS` = 6 failed runs (audited) | audit markers per event | CronRun, AuditLog | `partial`; `skipped` without partner | referral ids/states |
| K3 backup producer | encrypted signed `pg_dump` of Production | Scaleway Job | `17 2,14 * * *` | — | Healthchecks 12 h + 3 h grace; own verdict `BACKUP_MAX_AGE_HOURS` (36 h; owner to set 24) | none automatic; on a Scaleway `technical_error` the operator re-runs it once | one job definition | R2 objects + Healthchecks ping | Healthchecks e-mails the owner | 35 days, bucket lock 30 days |
| K3 restore verifier | monthly restore of the newest backup into a disposable DB | Scaleway Job | monthly (3rd) | — | Healthchecks | — | — | evidence bucket + Healthchecks | Healthchecks e-mail | evidence (counts) |
| External watchdog | public availability, DNS, TLS, monitoring heartbeat | GitHub Actions | `12 * * * *` (best effort) | — | 2 consecutive failures, or 1 after a > 2 h gap | 2 attempts per probe | concurrency group | Actions run history (public) | GitHub e-mail to the owner | none |
| Weekly maintenance (R11-F) | npm audit (high), Node.js support window, outdated report | GitHub Actions | `30 5 * * 1` | — | weekly | — | concurrency group | Actions run | GitHub e-mail | none |

Legacy jobs (category D, closed): `ingest-demarches`, `ingest-annuaire`, `review-queue/scan` — not scheduled; shown as « Désactivé » on the overview.

## 3. What is NOT automated (by rule, D4 § 11)

No job deploys code, applies a migration, restores a database, changes permissions, disables a security control, changes publication rules, buys anything,
sends unrestricted external messages, or lets AI modify case information. A failed job is never re-run in a loop; the operator re-runs it by hand
(`docs/runbooks.md` § 13) after reading why it failed.
