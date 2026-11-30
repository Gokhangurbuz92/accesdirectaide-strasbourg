# Q05 — load test of the public journeys (B16, 30/11/2026) — **LAB RESULT, NOT PRODUCTION CAPACITY**

> Every number on this page comes from **one Node process on the owner's Mac** (10 cores, Node 22) serving the production build and the production API
> entry (`scripts/lab-server.mjs` → `api/index.js`) on a **local, disposable PostgreSQL 17** database. Production runs on Vercel (many short-lived
> instances, cold starts, region fra1) with Neon PostgreSQL 18 (network latency, pooler, compute size): its capacity is **not measured here** and may be
> higher (more instances) or lower (database latency, smaller compute). Nothing was sent to Production or www.accesdirectaide.fr. The rate limiter ran
> in memory (LAB), not on Upstash.

## Set-up (reproducible)

| Item | Value |
|---|---|
| Code | branch `b16-ops-acceptance` on `7ed844fb` (origin/main), `vite build` of that SHA |
| Database | `ada_b16_load_test` on the disposable test cluster 127.0.0.1:55434 (`scripts/lib/test-isolation.mjs` rules), UTF-8, restored from a `pg_dump` of the owner LAB database (production-like public catalogue: 1,645 structures, 69,892 territory relations; LAB holds 30 aides / 42 démarches), then every migration up to 66 |
| Server | `scripts/lab-server.mjs`, `LAB_PORT=5173`, `LAB_LOAD_FORWARDED=1`, `ADA_TEST_ISOLATION=1`, synthetic random secrets, `ADA_VEILLE=off`, pool `max: 5` (default) |
| Tools | `scripts/load-ramp.mjs` (new: closed-loop ramp, saturation detection, refuses any non-loopback base and port 3000) and `scripts/load-budget.mjs` (existing: browsing visitors with 2.5 s think time, per-journey budgets) |
| Journeys | pages `/`, `/aides`, `/login`, `/structures/{slug}` (server-rendered head from the DB); API `/api/health`, `/api/aides?limit=20`, `/api/aides?q=logement`, `/api/structures?limit=20`, `/api/structures?q=logement`, `/api/structures/{slug}` |
| Evidence | `STRASBOURG_FULL_PRODUCT_PLAN/CONTROL/master/completion/b16_evidence/q05-*.json` |

Each modelled visitor has its own client address (X-Forwarded-For), so per-address limits behave as for distinct people: **0 × 429 in every run**.

## Results

### Ramp (closed loop, 20 s per step) — before / after the fix

| Users | Before: req/s · p50 · p95 | After fix: req/s · p50 · p95 | After fix + `DB_POOL_MAX=15` (experiment) |
|---|---|---|---|
| 2 | 50.7 · 4 ms · 294 ms | 55.7 · 3 ms · 266 ms | 53.2 · 4 ms · 269 ms |
| 5 | 70.2 · 9 ms · 496 ms | 116.2 · 5 ms · 307 ms | 109.1 · 6 ms · 329 ms |
| 10 | 66.9 · 39 ms · 722 ms | 121.5 · 22 ms · 426 ms | 163.0 · 9 ms · 427 ms |
| 20 | 69.1 · 90 ms · 1,520 ms | 122.1 · 67 ms · 795 ms | 170.8 · 26 ms · 755 ms |
| 40 | 81.6 · 244 ms · 2,267 ms | 120.3 · 120 ms · 1,715 ms | 184.9 · 108 ms · 1,020 ms |
| 80 | 88.2 · 555 ms · 4,140 ms | 118.4 · 437 ms · 3,068 ms | 178.2 · 225 ms · 2,121 ms |
| 160 | 91.9 · 1,623 ms · 8,758 ms | 110.6 · 1,164 ms · 6,099 ms | 207.8 · 538 ms · 2,904 ms |
| **errors** | 0 | 0 | 0 |
| **first saturation** | **5–10 users, ≈ 70 req/s** | **10 users, ≈ 120 req/s** | **20 users, ≈ 170 req/s** |

Server CPU (Node process) stayed at 20–45 % throughout: the process was **waiting, not computing**.

### Browsing visitors with think time (`load-budget.mjs`, 60 s, default pool, after the fix)

| Visitors | Result |
|---|---|
| 150 (≈ 58 req/s offered) | 5 of 6 journeys within budget; **directory search p95 951 ms > budget 900 ms** (p50 344 ms); 0 errors |
| 400 (≈ 83 req/s offered) | every DB journey out of budget (p95 1.7–9.0 s); health 5 ms; 0 errors — queueing, no failure |

## First saturation point and its cause

1. **The directory word search** (`/api/structures?q=…`, `api/lib/search-query.js` `searchStructures`) costs ~130 ms of PostgreSQL CPU per scan on
   1,645 places (per-row `translate(lower(regexp_replace(…)))` over names, declared services and the data·inclusion services JSON). It ran the scan
   **three times** per request: the best-match probe (`bestMatchCondition`, `max(level)`), the page, and a separate `count(*)` with the same WHERE.
2. **The pool has 5 connections per process** (`src/db/index.ts`). With three ~130 ms scans per search, five searches fill the pool and every other
   journey (aides, structure pages, even simple lists) queues behind them: at 20 users the plain list `/api/aides?limit=20` went from 5 ms to 94 ms p50.
3. Static pages and `/api/health` never saturated (p50 2–3 ms at 160 users): the SPA shell is not the limit.

## Fixes

| Fix | Status | Effect (LAB) |
|---|---|---|
| Total computed with the page (`count(*) OVER ()`), separate count only for a page past the last result | **done** (`api/lib/search-query.js`), integration test `tests/integration/b16-structures-search-total.test.js` (totals on page 1, last page, past the end, no match) | plateau 70 → 120 req/s (+70 %), p95 at 20 users 1,520 → 795 ms |
| `DB_POOL_MAX` (1–20, default **5 unchanged**) | **done** (`src/db/pool-size.js`, test `tests/unit/b16-db-pool-size.test.js`) — a switch, not a change of Production behaviour | with 15: plateau ≈ 170–208 req/s. **Owner/hosting decision before use in Production:** on Vercel each instance has its own pool; instances × pool must stay under Neon's connection limit (use the pooled endpoint) |
| Remove the best-match probe scan (fold the level into the page query, or keep a normalised search text column with a trigram index) | **recommended, not done** (changes ranking SQL and needs a migration + search-quality re-evaluation `scripts/search-eval-live.mjs`) | would halve the search cost again |
| Measure on the real hosting | **needs owner action** | a staging deployment with Neon of the same size, distinct real clients (Vercel overwrites X-Forwarded-For); never against www without the owner's explicit approval |

## What this does NOT say

- It is not Production capacity, not a number of citizens the service can hold, and not an acceptance of Q05 in the real environment.
- The LAB rate limiter is in memory; Production uses Upstash (each limited request costs ≥ 1 command of the Free plan's 500K/month — see
  `docs/ops/Q13_OPERATIONS.md`): at the request rates above, Upstash's monthly quota, not the code, would be the first Production limit.
