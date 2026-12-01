# Founder absence: scenarios A–L and independence matrix (D4 § 42–44) — R11-F, 01/12/2026

Deliverable categories `FOUNDER_ABSENCE_SIMULATION_REPORT` and `FOUNDER_INDEPENDENCE_MATRIX`.

**What this is and is not.** A desk-and-test simulation at commit level: each scenario is checked against code paths and the tests that exercise them
(mocked, integration on real PostgreSQL, or LAB drill — said per row). It is **not** a 14-day live absence test; that procedure is § 3, for later
authorised execution. Assumptions of § 42: the owner's Mac is off, no Claude session, nobody reads the database, runs jobs, reviews ordinary alerts,
restarts services, updates sources or answers ordinary support.

## 1. Scenarios

| # | Scenario | Current behaviour (evidence) | Gap | Fix in R11-F / owner decision | Result |
|---|---|---|---|---|---|
| A | Official information changes | nightly veille (Vercel cron) detects, re-verifies, publishes only what passes every check, withdraws what fails, keeps provenance and dates; `veille.stale` after 48 h. Evidence: veille test suites (unit + integration), live since 12/11 | none for detection; publication of a NEW change class needs the approved rules | — | **PASS (automated)** — when the veille is opened in the environment |
| B | Temporary external API failure | per-source failures counted; records keep their last verified date; partner outbox retried hourly, abandoned after 6 runs; mail refusals counted (B6) | no circuit breaker across runs for public sources (each run retries once per source within its budget) | — | **PASS (bounded)** — unit/integration tests of veille, partner adapter, mail volume |
| C | Scheduled job fails or misses | per-job FAILED / LATE / MISSING alerts (RA-03); **R11-F**: runs killed mid-way closed `interrupted` + grouped alert; overlap / near-limit on the overview; missing health-check heartbeat → watchdog (`monitoring: stale`) | before R11-F an interrupted run stayed « running » for ever and the health check's own absence was invisible from outside | **done** (code + tests: `tests/integration/r11f-ops-overview-db.test.js`, `tests/integration/ra03-cron-run-records-db.test.js`) | **PASS (automated detection, human re-run)** |
| D | Database interruption | `db.down` alert; `/api/status` « indisponible »; sign-in and admin refuse; no false success; watchdog fails at the 2nd run | public pages that read the DB are unavailable too (no read cache) | restore / wait is an owner decision (RTO assumes the owner) | **DETECTED — needs human** |
| E | Notification failure | send outcome recorded; reminders `partial`, claim released, retried next run; `mail.send_failed` alert; no duplicate (claim); delivery status truthful (provider-accepted ≠ delivered) | e-mail alerts compete with citizen mail; webhook path independent | — | **PASS (bounded)** |
| F | Support demand | request stored with reference and acknowledgement on screen; visible on the overview with the oldest age; PRIVACY routed | **no staff**: nobody answers; no e-mail acknowledgement; no priority/queues | schema need (support § 4); appointing support staff = owner (OD-7) | **PARTIAL — stored, not handled** |
| G | Administrator unavailable | nothing needs an admin for routine operation (crons, veille, alerts run alone); admin-only actions wait | no second admin (owner decision Y05); recovery codes not built (B11-B, needs a migration) | sealed kit design (`docs/ops/SECURITY_AND_CONTINUITY.md` § 5); B11-B schema need reported | **DEPENDS ON FOUNDER (by decision)** |
| H | Resource limit approached | Mailjet: alerts at 150/day and 80 %/month, hard refusal not billing; Upstash: hard quota, fail closed; Vercel: 75 % e-mail; Neon/R2: no cap, no in-platform alert | Neon usage watch is manual on the owner Mac | server-side Neon usage check needs a Neon API key (OD-3) | **PARTIAL** |
| I | Backup fails | Healthchecks e-mails after ~15 h; older backups + Neon history remain; the overview says backups UNKNOWN (never green) | the platform cannot see backups; own verdict 36 h > RPO | set `BACKUP_MAX_AGE_HOURS=24` (OD-6) | **DETECTED — needs human** |
| J | Security incident | `security.*` alerts (sign-in/MFA bursts, exports), audit trail, kill switches, session revocation; no automatic notification to CNIL/persons | containment needs a person; 72 h clock runs | — | **DETECTED — needs human (legal decision)** |
| K | Provider discontinuation | exit plans per provider; PostgreSQL restore rehearsed in LAB; adapters for mail/KV/storage | HDS host and Vercel moves not rehearsed | contracts/costs = owner | **DOCUMENTED, partly rehearsed** |
| L | New technical operator | clean-room rehearsal from a fresh clone with only the docs (`docs/ops/HANDOVER.md` § 5) found 2 broken documented steps, fixed in R11-F | Production access cannot be handed over without the owner (accounts) | — | **PASS for development; Production access needs the owner** |

## 2. Founder independence matrix (§ 44)

| Responsibility | Classification |
|---|---|
| Official-source verification and publication | Fully automated and verified (when opened) |
| Health checks, job watch, alerting, interrupted-run closing | Automatically monitored with safe recovery |
| External availability, DNS, TLS, heartbeat | Automatically monitored (GitHub, best effort) |
| Backups (K3) and monthly restore verification | Fully automated (outside the platform); failure → requires human intervention |
| Retention purge | Automated within approved steps; new steps require owner authorisation |
| Reminders, referral timeouts, partner outbox | Automatically monitored with safe recovery (bounded) |
| Job failure follow-up / re-run | Automatically detected but requires human intervention |
| Database / provider outage recovery, restore | Automatically detected but requires human intervention; Requires external provider intervention for provider outages |
| Security incident containment and notification | Automatically detected; requires legal or owner authorisation |
| Support answering | Delegable to an authorised operational role — **no one appointed** |
| Moderation (community features) | Delegable — no one appointed (features closed) |
| Releases | Requires legal or owner authorisation (standing approval D-2026-12-01-03, owner runs the script) |
| Provider accounts, payments, renewals, console MFA | Still dependent on the founder |
| Offline keys (backup private key) | Still dependent on the founder (sealed kit = second copy) |
| Administrator account | Still dependent on the founder (owner decision: no second admin) |
| Quota watch for Neon / Upstash / Vercel | Still dependent on the founder (console) — partly avoidable (OD-3) |
| 14-day live absence | Not yet verified |

## 3. Live 14-day absence procedure (for later, authorised execution)

1. Owner decides the start date and confirms every console notification goes to an address someone can read.
2. Day 0: record the overview (overall state, jobs) and the watchdog history; the Mac stays off; no Claude session on Production.
3. Daily, the only allowed reading is the overview page and the owner's mailbox by a named substitute (if any) — no action unless an alert needs one.
4. Day 14: export the overview, the job history (`/admin/sync`), the alert log, Healthchecks history, watchdog history; compare with day 0; list every
   alert and whether it self-cleared.
5. Pass criteria: no job MISSING/LATE without an alert; heartbeat never stale without a watchdog failure; backups every 12 h; no lost submission.
