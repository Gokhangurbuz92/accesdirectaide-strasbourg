# Integrations audit (D3 § 29-01) — R12.1, 07/12/2026

Scope: every external integration the code calls, read at `r12-integration` (R12 `44d720ad` + R12.1 commits). Dimensions asked by D3 § 29: configuration,
authentication, timeouts, errors, retries, duplicates, downtime, missing configuration, invalid credentials, disabled state, data protection, cost,
monitoring, recovery, exit — and the evidence level of each row. Provider facts (plans, limits, prices, exit paths) are in
`docs/ops/DEPENDENCY_INVENTORY.csv` / `.md` and `PROVIDER_EXIT_PLANS.md`; this file adds the **code behaviour**. Nothing here was read from Production
consoles or environment values.

Evidence levels: **S** simulated only (unit test with a fake) · **L** LAB-verified (real component or real local network behaviour) · **A** authorised
in Production by the owner (env / capability) · **O** operationally accepted (owner, in real use). No row is **O**: real-use acceptance is the owner's.

## 1. Findings fixed by this audit (R12.1, test-first)

| # | Integration | Defect | Fix | Test |
|---|---|---|---|---|
| F1 | Neon (pg Pool) | No `'error'` listener: an idle connection closed by the database became an uncaughtException (Sentry ACCESDIRECTAIDE-WEB-3, 07/12 04:16Z, health-alert) | `src/db/pool-errors.js` on the runtime pool; same on the HDS pool via its logger | `r12-pool-idle-error.test.js` |
| F2 | Cloudflare R2 (S3 SDK) | No request time limit — the SDK only **warns** past `requestTimeout` unless `throwOnRequestTimeout` | connection 5 s, request 20 s, throw on timeout, 3 attempts | `r121-storage-timeouts.test.js` (+ SDK config read back) |
| F3 | Upstash KV | No per-request limit on any of the six Upstash clients (KV, rate limit, search cache, log store, OpenFisca quota, admin dashboard) | `api/_utils/kv-options.js` for all six: `signal: () => AbortSignal.timeout(5000)` — a **factory**: with a shared signal the client turns an abort into a silent `null` | `r121-kv-timeout.test.js` (incl. a guard: no unbounded client in `api/`); LAB proof: stalled local server → `TimeoutError` after 304 ms |
| F4 | Outlook OAuth token, pipeline alert webhook, Google TTS | `fetch` without a signal | 10 s / 5 s / 20 s | `r121-outbound-timeouts.test.js` — guard over **all** of `api/` (2 reviewed wrapper exceptions) |

## 2. Matrix (code behaviour)

| Integration | State | Config missing | Auth / invalid credentials | Timeout | Retries / duplicates | Downtime behaviour | Data protection | Monitoring | Level |
|---|---|---|---|---|---|---|---|---|---|
| Neon PostgreSQL | in service | boot refuses without `DATABASE_URL` (except mock mode) | TLS (`DATABASE_SSL_VERIFY` opt-in verification) | connect 10 s, idle 10 s, pool `DB_POOL_MAX` ≤ 20 | none at app level; transactions; idle errors absorbed (F1) | API 5xx; `/api/status` reports; K3 backups 12 h | EU (fra1 compute region per inventory); sealed columns need `ADA_ENCRYPTION_KEY` (writes refuse without it) | Sentry, health-alert, Neon e-mails | L/A |
| Upstash KV | in service | memory store in dev; Production fail-closed for auth | REST token | **5 s (F3)** | client retries network errors (not aborts) | public reads fail **open**, auth/sensitive/unknown fail **closed** (`rateLimit.js`); health-alert `kv.data_lost` check | rate-limit keys are short-lived (window TTL); key fragments in logs are SHA-256 prefixes | health-alert, GitHub watchdog keep-alive | L/A |
| Cloudflare R2 | in service | Production 503 on use, delete skipped with a warning | access key pair | **5 s / 20 s (F2)** | SDK 3 attempts | Coffre / attachments unavailable → errors to the user, no local fallback in Production | object keys random; encrypted backups | Sentry | L/A |
| Mailjet (via `mailer.js`) | in service | `MAILER_PROVIDER` unset → safe **no-op** reported as not deliverable | API key; 401 → permanent | 10 s | idempotent sends retried on 5xx/429 with `Retry-After`, max 3; quota 429s not retried | sign-up/notification mail delayed; alert channel independent (webhook) | EU provider; no message body in logs | B6 counters, alert at 150/day | L/A |
| Healthchecks.io / alert webhook | in service | check skipped | URL secret | 5 s | none (next hourly run) | alert lost for one run | refs/dates only | itself (dead-man) | A |
| Sentry | in service | SDK disabled | DSN | SDK | SDK queue | events dropped | request data scrubbed (`message removed`) | — | A |
| Scaleway Jobs (K3 backups) | in service | job refuses (profile pin) | API key in Secret Manager | job-level | retry `technical_error` once (runbook) | backup missed → verifier alerts | encrypted dumps on R2 | k3 verifier, daily | A |
| Scalingo HDS (`hds-internal.js`) | deployed, capabilities closed | 503 / capability closed | signed tickets | 10 s | none | HDS-dependent features stay closed | HDS perimeter | health route | L |
| Telegram | open (`citizen.telegram`) | feature unavailable | bot token | 10 s, `redirect: 'error'` | 403/400 end the link; other failures retryable | message not delivered, in-app copy remains | codes only, no dossier content | Sentry | L/A |
| FranceConnect / ProConnect | **closed** | 503 | OIDC client secret | 8 s | none | login falls back to e-mail/password | not in Production | — | S/L |
| Twilio SMS | closed | 503 | account SID/token | 10 s | none | no SMS | — | — | S |
| Outlook calendar | closed | 503 | OAuth | **10 s (F4)** | token refresh once | busy times ignored | tokens sealed | — | S |
| OpenFisca, Gemini, TTS | blocked by policy in Production | refused | — | 15–20 s (F4) | circuit breaker (Gemini) | AI answers disabled | no personal data sent (policy) | — | S |
| Official sources (Service-Public, Aides-territoires, FINESS, Annuaire 67, SIRENE, RSS) | in service (veille, ingestion) | connector skipped with a warning | API keys where needed | 15 s typical | per-host spacing, budget limits (`link-check`) | last verified data kept with its date | public data | pipeline monitor (webhook now bounded, F4) | L/A |

## 3. Remaining gaps (not fixed here)

- **Idempotency keys**: outbound e-mail relies on the mailer's own idempotent flag; no provider-side idempotency key is sent. Duplicate risk = one extra
  e-mail on a network error after acceptance. Accepted risk (low impact); revisit if a paid provider with idempotency keys is chosen.
- **Single provider per function** (Vercel, Neon, Upstash, Mailjet, R2): exit paths exist on paper (`PROVIDER_EXIT_PLANS.md`); no rehearsed failover
  (no paid second host by owner decision).
- **Neon usage watch** still runs on the owner's Mac (`DEPENDENCY_INVENTORY.md` § 2, H03).
- **Cost** stays on free/low tiers; quotas in `QUOTAS_AND_LIMITS.md`. A traffic jump hits Mailjet 200/day first.
