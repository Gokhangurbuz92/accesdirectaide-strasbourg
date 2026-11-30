# Q13 — operating documents: run book, costs and quotas, monitoring, backup / restore, responsibilities (B16, 30/11/2026)

This page is the entry point; it supersedes the cost tables of `docs/operating-model-and-costs.md` (31/10) and `QUOTAS_AND_LIMITS.md` § 1 (18/11), which
predate the Neon Launch plan, Sentry, the HDS service and K3 backups. **Every provider price and quota below was read on the official page on
30/11/2026** (URL in the row; « page date » when the page shows one). « Expected use » is derived from the code, the schedules and earlier read-only
measurements — the provider consoles are the only source of real usage and bills. No console, secret or Production database was read for this page.

## 1. Responsibilities

| Role | Held by | Does | Does not |
|---|---|---|---|
| Publisher, owner, operator of every console | the project owner, **alone** (natural person) | provider accounts and payment, secrets, Production env and releases (`scripts/release-production.sh`), Production DB writes, restores, signatures (DPA, AIPD, CGU), answers to `contact@`, incident decisions (CNIL 72 h) | — |
| Technical operator (engineering) | the LAB on the owner's Mac + AI-assisted sessions | code, tests, native QA, release packages, owner command scripts, read-only checks | never touches Production DB, Production env, secrets, consoles; never load-tests www |
| Automatic verification (veille D-5 v2, news) | code (`api/_services/verification/*`) | publishes only what passes every check, withdraws what fails, records its reasons (« aucune relecture humaine ») | no human editorial review |
| Second operator / on-call | **none** | — | when the owner is unreachable every OWNER step waits; the RTO of one business day is then not met (`INCIDENT_RUNBOOKS.md`) |

## 2. Run book (where each procedure lives)

| Situation | Procedure |
|---|---|
| Release / rollback | `scripts/release-production.sh <sha40>` with the native-QA `SUMMARY.json` of that SHA (gate, deploy, smoke, automatic rollback); `vercel rollback` by hand otherwise |
| Six incident scenarios (Neon loss, Upstash loss, Mailjet quota/outage, Vercel outage, secret leak, bad release) | `docs/ops/INCIDENT_RUNBOOKS.md` (R1–R6, OWNER steps marked) |
| Maintenance mode, logs, incident register | `docs/runbooks.md` §§ 1, 12 |
| Restore + erasure replay | `docs/ops/RPO_RTO.md` § 2, `scripts/db-backup.mjs --verify`, `scripts/db-erasure-replay.mjs` (§ 5 below) |
| Secret rotation | `docs/secrets-rotation.md` |
| External probe | `docs/ops/EXTERNAL_WATCHDOG.md` (`.github/workflows/healthcheck.yml`) |
| Upstash Free keep-alive and archive risk | `docs/ops/UPSTASH_FREE.md` |
| Neon egress watch | `CONTROL/v2/c7/neon_usage.sh` (read-only, owner's `neonctl` login) |
| Load capacity (LAB only) | `docs/ops/Q05_LOAD_TEST_LAB.md` |
| Licences | `docs/ops/Q09_LICENCES.md`, `NOTICE.md` |

**Scheduled work** (`vercel.json`, UTC): health-alert hourly at :07 · partner-outbox hourly at :41 · veille 00:37–05:37 hourly · actualites every 6 h ·
gdpr-purge and ingest-aids 03:00 · parcours-reminder 07:00 · referral-timeouts 07:30 · rdv-reminder 08:00 · observatory-freeze 06:17 · link-check Monday
04:23 · ingest-structures Sunday 02:00 — 12 entries; each runs only if opened by name (`ADA_BETA_OPEN_JOBS` / `ADA_JOBS_APPROVED`). Off-platform: K3
backup job 02:17 and 14:17 UTC (Scaleway), GitHub watchdog hourly at :12 (best effort).

## 3. Costs and quotas per provider (official pages read 30/11/2026)

| Provider — plan in use | Price / quota (verbatim figures) | Source | Expected use → monthly cost |
|---|---|---|---|
| **Vercel — Pro** (since 21/01/2026) | « $20/month » platform fee incl. 1 deploying seat; « $20 in monthly credit »; Fast Data Transfer « 1TB / month included; then starting at $0.15 per GB »; Function invocations « $0.60 per 1M »; Active CPU « Starting at $0.128 per hour »; Provisioned memory « $0.0106 per GB-hr »; default on-demand budget « $200 »; notifications at 75 % of the credit; cron « 100 cron jobs » per project, per-minute; runtime logs « 1 day ». USD, excl. VAT. **Conflict:** the Pro-plan doc says « 1 million CDN requests », the pricing page « 10M / month included » | https://vercel.com/pricing · https://vercel.com/docs/plans/pro-plan (page date 2026-09-15) · https://vercel.com/docs/cron-jobs/usage-and-pricing (2026-07-15) · https://vercel.com/docs/logs/runtime (2026-08-28) | 12 crons ≈ 1,900 invocations/month + traffic; last measured usage 0.27 $ (31/10) → **$20/month** while usage stays inside the credit |
| **Neon — Launch** (since 24/11/2026, after the Free egress cap stopped Production) | « $0.106/CU-hour »; storage « $0.35/GB-month »; egress « 500 GB per project included, then $0.10/GB »; instant restore « $0.20/GB-month », history « Up to 7 days »; « no monthly minimum »; autoscaling « Up to 16 CU »; 10 branches included, extra « $1.50/branch-month » | https://neon.com/pricing (page date 2026-11-04) · https://neon.com/docs/introduction/plans (2026-11-29) | measured 26/11 (consumption API, read-only): ≈ 5 CU-h/day, ≈ 11 GB egress/month (veille ≈ 200 MB/day + nightly dump ≈ 150 MB) → compute ≈ 150 CU-h × 0.106 ≈ **$16/month** + storage and history (a few cents to ~$1) — **estimate, not a bill**; 9 recovery branches kept (inside the 10) |
| **Upstash Redis — Free** | « Monthly Commands 500K », « Data Size 250 MB », « Monthly Bandwidth 10 GB »; **behaviour when the Free command limit is exceeded is not stated**; pay-as-you-go « $0.20 per 100K commands » | https://upstash.com/pricing/redis (no date) | ≥ 1 command per rate-limited request + keep-alive ≈ 1,500/month ⇒ ≈ 170K–500K public requests/month fit → **0 €**. **First Production limit** at real traffic (Production fails closed for sign-in/admin when Upstash refuses) |
| **Mailjet — Free** | « 6,000 emails/month », « 200 emails per day », « 1,000 contacts »; cheapest paid « Starter » « $8.10/month » billed annually, 8,000/month, « No daily sending limit »; prices excl. VAT | https://www.mailjet.com/pricing/ (no date) | sign-up verification, password reset, DSR, booking, alerts; B6 counters warn at **150/day** and **80 % of the month** → **0 €**; 200/day is the binding limit (fewer than 200 sign-ups a day) |
| **Sentry — Developer (free)**, EU region, errors only | « One user », « 5k errors » per month, « 30-day lookback »; over quota: events « will not be accepted » / dropped; Team « $29/mo monthly, $26/mo annual » | https://sentry.io/pricing/ · https://docs.sentry.io/pricing/quotas/ | browser + API errors (network noise filtered) → **0 €**; a bad release can exhaust 5k errors and blind monitoring for the rest of the month |
| **Cloudflare R2** (paid plan, free tier; K3 backups + tombstone copy) | free tier « Storage 10 GB-month », « Class A 1 million », « Class B 10 million », « Egress Free »; beyond: « $0.015 / GB-month », Class A « $4.50 / million », Class B « $0.36 / million » | https://developers.cloudflare.com/r2/pricing/ (page date 2026-10-30) | 2 dumps/day × 35 days × ≈ 27 MB ≈ 1.9 GB → **0 €** |
| **Scaleway** — Serverless Jobs (K3 backup + restore verifier), Container Registry (public image), Secret Manager | Jobs: « €0.000002 / GB-s » after « 400 000 GB-s » and « €0.00001 / vCPU-s » after « 200 000 vCPU-s » free tier per account and month (Paris); Registry: public images « Free up to 75GB »; Object Storage (not used for K3) Standard Multi-AZ « €0.01606/GB /MONTH », egress « 75GB free every month then €0.01/GB » | https://www.scaleway.com/en/pricing/serverless/ · https://www.scaleway.com/en/pricing/containers/ · https://www.scaleway.com/en/pricing/storage/ (no date; read in a browser, automated fetch refused) | 2 job runs/day of a few minutes ≪ free tier → **≈ 0 €**; Secret Manager price **not read today** (owner: Scaleway billing page) |
| **Scalingo — HDS** (`ada-hds-strasbourg`, osc-fr1, deployed since R4 24/11/2026: 2 × S containers + PostgreSQL Business 512M per `services/hds/scalingo.json`) | containers S (256 Mo) « 7,20 € », M « 14,40 € »; PostgreSQL « business HDS 512M » « 20,00 € » (Région Standard; « Estimation HT calculée sur une base de 30 jours »); « Scalingo ne facture aucun frais supplémentaire lié à la certification HDS »; HDS requires Business/Enterprise and « au moins deux conteneurs »; storage over quota « 0.0007€/Gigabyte-hour » on osc-fr1; TCP Gateway « Gratuit » | https://scalingo.com/fr/pricing (read in a browser 30/11/2026) | 2 × 7,20 + 20,00 = **34,40 € HT / 30 days** (≈ 41,28 € TTC at 20 % VAT) if the formation is as configured — **owner: confirm in the Scalingo console** (containers and size actually running) |
| **Healthchecks.io — Hobbyist** | « Monitor 20 jobs », « 100 log entries per job »; « Supporter » « $5 / month » (same limits); « Business » « $20 / month » | https://healthchecks.io/pricing/ (no date) | 3 checks (backup producer, restore verifier, ada-ops-alerts) → **0 €** |
| **GitHub** — public repository | Actions free for public repositories; schedules best effort (`EXTERNAL_WATCHDOG.md`, read 18/11) | — (not re-read today) | CI + watchdog → **0 €** |
| Domains (GoDaddy) and mailbox (Outlook) | owner invoices: 33,77 €/year + 27,22 €/year (owner, 13/11/2026) | owner | **≈ 5,08 €/month** |

**Monthly total (estimate, 30/11/2026):** Vercel $20 + Neon ≈ $16 + Scalingo HDS ≈ 34,40 € HT + domains/mail ≈ 5 € ⇒ **≈ $36 + ≈ 39,50 € HT a month**,
the rest inside free tiers. Fixed part: Vercel and Scalingo; variable part: Neon (compute hours never scale to zero today), then any overage.
**Spending caps:** none of these providers stops spending by itself except Vercel's optional pause at 100 % of the budget and Upstash Free's hard quota.

## 4. Monitoring and alerts

**In-platform check — `api/_handlers/cron/health-alert.js`, hourly at :07.** Fourteen checks, each logged with its result; a check that cannot run is
logged as such and the run is recorded « partial » (`CronRun`):

| Check | Alerts on |
|---|---|
| `db`, `kv` | database `SELECT 1` fails; KV unreachable (KV call bounded to 3 s) |
| `kvData` | the KV sentinel key (no TTL) disappeared ⇒ the store lost its data (archive / eviction) |
| `jobs`, `ingestionFreshness` | each scheduled job: last run failed, late or missing (`api/_services/job-watch.js`); ingestion older than 48 h |
| `veille`, `reviewQueue`, `staleEntities` | no finished veille for 48 h (`ALERT_VEILLE_STALE_HOURS`); more than 100 open P1 review items; `staleEntities` only COUNTS published aides not re-verified for 30 days (no alert) |
| `mailEvents`, `mailVolume` | ≥ 10 bounces + suppressions per hour; ≥ 150 accepted e-mails a day, 80 % of the month, any refused send (B6) |
| `security` | failed sign-in / MFA bursts, unusual exports (`security-signals.js`) |
| `tombstoneCopy`, `tombstoneRetention` | erasure tombstone copy failed / legal gate off; pruning of tombstones older than 40 days failed |
| `alertChannel` | reports which channels are ready (e-mail, webhook, Sentry); not ok when neither e-mail nor webhook can deliver |

Delivery: Sentry (EU), webhook `ALERT_WEBHOOK_URL` (Healthchecks check `ada-ops-alerts`, which e-mails the owner), e-mail `ALERT_EMAIL` through Mailjet
(competes with citizen mail under the 200/day limit), alert log in KV for the admin page. Same alert type at most once an hour (KV cooldown).

**Outside the platform:** GitHub watchdog (public pages and health endpoints, hourly at :12, fails at the 2nd consecutive failure or the 1st after a
2-hour gap; GitHub e-mails the owner); Healthchecks checks of the backup producer and the restore verifier (12 h period + 3 h grace); provider status
pages and their e-mails (Vercel spend notifications at 75 %, Upstash/Neon usage e-mails).

**Known blind spots:** runtime logs are kept 1 day (Vercel Pro); alerts reach one person; Sentry stops accepting errors after 5k in a month; the
watchdog is best effort.

## 5. Backup and restore

| Layer | What | Retention | Restore |
|---|---|---|---|
| Neon history (Launch) | instant restore to a point in time / branch | « Up to 7 days » on Launch, billed « $0.20/GB-month »; **the window actually configured on the project is not read here** — owner: Neon console → Settings → Instant restore. `RPO_RTO.md` still describes the Free plan's 6 h | Neon console → restore into a new branch (OWNER) |
| K3 independent backup | Scaleway Job `pg_dump` twice a day (02:17, 14:17 UTC), ADAB2 (RSA-OAEP-wrapped AES-256-GCM, the job cannot read its own backups), signed, R2 EU bucket `ada-db-backups` | 35 days, Bucket Lock 30 days (`scripts/db-backup.mjs` rotation = retention policy approved 09/11) | `scripts/db-backup.mjs --verify` (SHA-256, GCM tag, `pg_restore --list`), `cloud-restore-verify.mjs --keep-restored` (signatures) — private key offline with the owner |
| Erasures after a backup | ledger exported with each backup + erasure tombstones (Upstash, 40 days; second copy in R2 when D5 b is on) | 40 days | `scripts/db-erasure-replay.mjs` dry run, then `--execute`; refuses when the copies disagree; then re-run the retention purge |

Objectives (owner D7, 17/11): **RPO 24 h, RTO 1 business day, one Neon restore drill a year** — objectives, not guarantees. Measured in the LAB: restore
+ replay 2.8 s at Production size; real K3 restore of 12/11 in 25 s. **Not yet done:** the yearly Neon restore drill on Production; the producer's own
freshness verdict is 36 h (`BACKUP_MAX_AGE_HOURS`), above the 24 h RPO (Healthchecks announces a missed run after ~15 h).

## 6. Owner actions (each read-only unless stated)

1. Scalingo console: confirm the running formation (2 × S?) and the PostgreSQL plan, i.e. the 34,40 € HT/30 days of § 3.
2. Neon console: instant-restore window configured; Usage (CU-hours, egress) — then decide whether compute may scale to zero (a cost decision).
3. Upstash console: commands this month against 500K; decide before launch traffic between Free and pay-as-you-go (« $0.20 per 100K »).
4. Vercel → Usage / Billing: CDN requests vs the included amount (the two official pages disagree: 1M vs 10M) and the on-demand budget ($200 default).
5. Set `BACKUP_MAX_AGE_HOURS=24` on the K3 producer job (a configuration change — owner).
6. Name a second person able to act on the consoles, or accept in writing that the RTO depends on the owner's availability.
