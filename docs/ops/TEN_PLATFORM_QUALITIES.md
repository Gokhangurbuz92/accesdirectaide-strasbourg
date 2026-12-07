# Ten platform qualities (D4 § 1-03) — verification matrix, 07/12/2026 (R12 live, R12.1 in LAB)

Each quality is judged against evidence that exists today. **Met** = evidence in code/tests/LAB drills; **Partly** = mechanism exists, a named gap
remains; **Not met** = depends on a decision or resource not available. Real-world acceptance (14-day founder-absence run, a real Neon restore drill,
real incidents) is not claimed by any row.

| # | Quality | Verdict | Evidence | Gap / dependency |
|---|---|---|---|---|
| 1 | Operationally autonomous | **Partly** | 12 Vercel crons, K3 backups + monthly restore verify on Scaleway, GitHub watchdog and weekly maintenance — no recurring job on the owner's Mac (`DEPENDENCY_INVENTORY.md` § 2, `SCHEDULED_JOBS_REGISTER.md`) | releases, Production applies and provider consoles need the owner; Neon usage watch is manual (H03) |
| 2 | Observable | **Met** (LAB + live) | hourly health-alert (8 checks incl. support deadlines), public `/api/status` monitoring « fresh », Sentry with scrubbing, Healthchecks dead-man, watchdog TLS/DNS (`OPS_READINESS.md`, `EXTERNAL_WATCHDOG.md`) | alert channel = the owner's mailbox only |
| 3 | Secure by default | **Met** (code) | capabilities closed by default and refused before auth/DB (`capabilities.js`); fail-closed rate limits for auth; invitation-bound MFA enrolment; release guard + gitleaks; bounded outbound calls (R12.1, `INTEGRATIONS_AUDIT_R121.md`) | TLS certificate verification to Neon is opt-in (`DATABASE_SSL_VERIFY`) |
| 4 | Maintainable | **Met** | unit ≈ 7 900 tests, integration ≈ 2 000 on PostgreSQL 17, strict typecheck 0, strict lint baseline, CI on every main commit, SHA-pinned native QA before each release | 187 strict-lint issues carried as baseline |
| 5 | Recoverable | **Partly** | RPO 24 h / RTO 1 business day (owner D7); K3 backups 12 h; monthly automated restore verify; LAB restore drill 4.8 s / 141 tables; Vercel rollback command printed by each release | yearly real Neon restore drill not yet run (owner); tombstone copy 2 waits for owner key setup |
| 6 | Documented | **Met** | `docs/ops/*` (runbooks, incident runbooks, provider exits, handover, governance), legal register `LEGAL_FR/06`, AIPDs, threat model (`docs/security/THREAT_MODEL_CASEWORK.md`) | FALC/plain-language versions only for public pages |
| 7 | Transferable | **Partly** | clean-room handover 9/9 steps (`HANDOVER.md`); public repository; env variable names inventoried | no second person named (Y05 « no »); sealed emergency kit is a design until the owner assembles it |
| 8 | Financially sustainable | **Partly** | free / low tiers, measured consumption, pre-exhaustion alerts (`COST_QUOTA_CAPACITY.md`) | no revenue or grant; Neon compute billed; Mailjet 200/day is the first ceiling under traffic |
| 9 | Provider-failure resilient | **Partly** | fail-closed / fail-open policy per action, independent backups off Neon, alert webhook independent of Mailjet, exit plans per provider (`PROVIDER_EXIT_PLANS.md`) | single provider per function; no rehearsed failover (no paid second host, owner decision) |
| 10 | Independent of individual knowledge / hardware | **Partly** | no Production workload on personal hardware; knowledge base and runbooks | authority (accounts, MFA, offline keys, release decisions) is held by one natural person |

Summary: 4 met, 6 partly met, 0 not met. Every « partly » gap is an owner decision or resource (second person, paid redundancy, drill), not
undone engineering — except H03 (server-side Neon usage watch), which is engineering and stays on the backlog.
