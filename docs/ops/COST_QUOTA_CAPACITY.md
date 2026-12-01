# Cost, quota and capacity register (D4 § 39–41) — R11-F, 01/12/2026

Deliverable category `COST_QUOTA_AND_CAPACITY_REGISTER`. **Prices and plan limits are those of `docs/ops/Q13_OPERATIONS.md` § 3 (official pages read on
30/11/2026)** — not repeated here to avoid two sources. This page adds what § 39–41 ask: actual vs limit vs estimate, the alerts that exist before a limit,
spending safeguards, capacity scenarios.

## 1. Actual / limit / estimate (§ 39)

| Provider | Actual consumption (source) | Verified limit | Pre-exhaustion alert | Estimated monthly cost |
|---|---|---|---|---|
| Mailjet Free | **measured by the platform**: B6 counters (accepted today / month, refused) — shown on the operations overview | 200/day, 6,000/month | **yes**: `mail.daily_volume` at 150/day, `mail.monthly_volume` at 4,800, `mail.send_failed` on any refusal (hourly) | 0 € |
| Neon Launch | measured 26/11/2026 by the owner (consumption API): ≈ 5 CU-h/day, ≈ 11 GB egress/month | egress 500 GB included; compute billed | **no in-platform alert** — Neon e-mails; `neon_usage.sh` by hand (owner Mac) | ≈ $16 (estimate) |
| Upstash Free | **unknown** (console only) | 500K commands/month | **no** — when refused, sign-in/admin fail closed (visible as `kv.down`) | 0 € |
| Vercel Pro | unknown (console) | $20 credit; on-demand budget $200 default | Vercel's own e-mail at 75 % of the credit | $20 |
| Sentry Developer | unknown (console) | 5k errors/month | none | 0 € |
| Cloudflare R2 | estimate ≈ 1.9 GB stored | 10 GB-month free | none (R2 has no spending cap) | 0 € (estimate) |
| Scaleway Jobs | estimate ≪ free tier | 400 000 GB-s / 200 000 vCPU-s | none | ≈ 0 € |
| Scalingo HDS | configured formation (owner confirms) | per contract | none | ≈ 34,40 € HT |
| Healthchecks.io | 3 checks | 20 | — | 0 € |
| GitHub Actions | public repository | free; schedules best effort | — | 0 € |
| Domains + mailbox | owner invoices | — | renewal reminders by the registrar (owner) | ≈ 5,08 € |

Total estimate (Q13): ≈ $36 + ≈ 39,50 € HT a month. **Estimates are not bills.** The overview shows « Inconnu » for every console-only quota.

## 2. Spending safeguards in the code (§ 40)

| Risk | Safeguard that exists |
|---|---|
| Infinite retries | no job re-runs itself; partner events abandoned after 6 failed runs; reminders re-claimed only by the next scheduled run; R11-F interrupted runs closed, never re-run |
| Excessive AI requests | no cloud AI provider in Production (policy: local loopback only); assistant rate-limited 10–15/min |
| Unbounded background jobs | 300 s function limit; per-job budgets (`LINK_CHECK_MAX_REQUESTS`, `LINK_CHECK_BUDGET_SECONDS`, `INGESTION_MAX_ITEMS_PER_RUN`, `ADA_VEILLE_MAX_MINUTES`) |
| Duplicate notifications | claim-before-send, alert cooldown (SET NX, 1 h) |
| Abuse of public endpoints | per-action rate limits (`docs/ops/QUOTAS_AND_LIMITS.md` § 2); no edge firewall (product decision) |
| Uncontrolled storage growth | retention purge (approved steps), alert log capped at 50, health-alert keeps one success row, backup retention 35 days |
| Repeated source scanning | veille schedule 6 slots/night with a per-night cap; link check weekly with a budget |
| Provider overage | Mailjet hard limit (refusal, not billing); Upstash Free hard quota; Vercel on-demand budget (owner setting); **Neon and R2 have no cap** |

Nothing upgrades, renews or buys automatically. Free-tier pressure never justifies cutting backups, security or legal obligations (§ 40).

## 3. Capacity scenarios (§ 41)

Evidence: Q05 LAB load test (`docs/ops/Q05_LOAD_TEST_LAB.md`), performance budgets (`docs/performance-budgets.md`), measured Neon usage, B6 counters.

| Scenario | First limit reached | Threshold (evidence) | Action when approached |
|---|---|---|---|
| Today (Strasbourg beta) | none | — | — |
| More citizen activity (sign-ups) | **Mailjet 200 e-mails/day** | fewer than 200 sign-ups a day (one verification e-mail each) | owner decision: Mailjet Starter (« $8.10/month », Q13) or another adapter — OD-5 |
| More public traffic | **Upstash 500K commands/month** | ≈ 170K–500K rate-limited public requests a month (`QUOTAS_AND_LIMITS.md` § 1) | Upstash pay-as-you-go decision before launch traffic |
| More professionals / organisations / appointments | Neon compute (CU-hours) | linear with active hours; LAB load test sustained the tested load (Q05) | watch Neon usage weekly (RB-02) |
| Larger catalogue / more source verification | Neon egress (veille reads full rows ≈ 200 MB/night) | 500 GB included on Launch — far | narrow the veille select (≈ 150 MB/day saved, code change) |
| More documents | HDS PostgreSQL storage (Business 512M; ≤ 10 GB included per `services/hds/DESIGN.md`) | ~200 full vaults | Scalingo storage over quota is billed per GB-hour |
| More notifications | Mailjet (above) | — | — |

No national-scale infrastructure is built in advance (§ 41). The architecture scales by plan, not by redesign: stateless functions, one PostgreSQL, adapters.
