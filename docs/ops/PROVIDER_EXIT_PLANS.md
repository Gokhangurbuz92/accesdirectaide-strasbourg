# Provider exit and migration plans (D4 § 30–32) — R11-F, 01/12/2026

Deliverable category `PROVIDER_EXIT_AND_MIGRATION_PLANS`. « Verified » means shown by our own code or a LAB rehearsal; anything about a provider's
contract, export tooling or pricing that was not read on its official page is marked « to verify » — no portability right is assumed. Any real migration of
live data is an owner decision and, for personal data, needs the legal approvals (AIPD, processor agreement; HDS for health data).

| Provider | What stops if it disappears | Data / export (format) | Config portability | Alternatives | Complexity | Rehearsed |
|---|---|---|---|---|---|---|
| **Vercel** (hosting, functions, crons) | whole site, API, the 12 crons | no data stored except env values and 1-day logs; code in Git | `vercel.json` (routes, crons, headers) is Vercel-specific; the API is one Node handler (`api/index.js`) behind a router (`api/routes.js`) — runs under `dev-server.js` locally | any Node 22 host with a scheduler (Scalingo, Scaleway Serverless Containers + Jobs, a VM); crons → host scheduler or GitHub Actions | medium (headers/redirects/crons to translate; env re-entry) | **partial**: the same handler runs locally (LAB :3000/:5173) and in CI |
| **Neon** (PostgreSQL) | everything stateful | `pg_dump` (custom format) — done twice a day by K3 | standard PostgreSQL 17/18 + `vector`, `unaccent`, `pg_trgm` extensions; migrations in `drizzle/` | Scalingo PostgreSQL, Scaleway Managed DB, self-hosted PG | low–medium | **yes**: K3 dump restored into a fresh PostgreSQL 17 in LAB (01/12/2026, `docs/ops/BACKUP_AND_DR.md` § 5) |
| **Upstash** (KV) | rate limiting (fail-closed sign-in/admin), alert cooldowns, tombstone copy 1 | tombstones only matter (40 days); rest rebuildable | REST API used through `api/_utils/kv.js` (one adapter; memory store in dev) | Upstash paid, another Redis with a REST shim, or a DB table | low–medium | memory adapter used in every test run |
| **Mailjet** (e-mail) | all e-mail | none to export (transient) | `MAILER_PROVIDER` adapters: mailjet, resend, msgraph, test, noop (`api/_utils/mailer.js`) | Resend, Microsoft Graph (adapters exist), any SMTP-API | low (DNS records for the sender domain) | adapters unit-tested |
| **Cloudflare R2** (backups, tombstone copy 2) | new backups; tombstone copy | objects downloadable (S3 API) | S3-compatible client in scripts (`BACKUP_S3_*`, `TOMBSTONE_COPY_S3_*`) | Scaleway Object Storage, any S3 store | low | fake S3 used in the LAB drill |
| **Scaleway** (backup jobs) | backup execution | job definitions + secrets (owner, `CONTROL/v2/c7/provision`) | container image + env; `ops/cloud-backup/Dockerfile` | any container scheduler; GitHub Actions only with a secret store (owner decision) | medium | job scripts run locally in the LAB drill |
| **Scalingo HDS** | health-category documents | Scalingo backups (HDS annex 2.5.0 § 5.2: at least weekly full + daily differential, replicated to a backup site; exact rotation per Scalingo's PSSI, not drilled by us); **must stay in an HDS perimeter** | `services/hds/` (own Node service + migrations) | another HDS-certified host (owner list in G12 HDS host options, CONTROL) | high (contract, certificate, data transfer under HDS rules) | no |
| **Healthchecks.io** | dead-man alerts for backups; alert webhook | none | ping URLs in job env | any dead-man service; `ALERT_EMAIL` path already exists | low | — |
| **Sentry** | error visibility | none required | DSN env | self-hosted Sentry / GlitchTip (Sentry-compatible, to verify) | low | — |
| **GitHub** | CI, watchdog, maintenance check | full Git history in every clone | workflows are GitHub-specific YAML | GitLab CI / Codeberg + external probe | low for code, medium for CI | every clone is a full copy |
| **GoDaddy** (domain, DNS) | site and mail reachability | zone records (console export, to verify) | standard DNS | any registrar (transfer with auth code; to verify lock periods) | low, but time-sensitive | — |
| **Outlook mailbox** | contact@ inbox | mailbox export (to verify) | MX records | any mailbox | low | — |
| **Cloudflare Workers AI** (citizen assistant, free plan) | the public assistant answers (other pages unaffected) | none stored by ADA (no conversation kept) | `api/lib/workers-ai.js` (one adapter; `AI_*` provider policy refuses external AI for PROFESSIONAL/ADMIN) | another OpenAI-compatible provider would need an adapter and its own AIPD/notice change (no free compliant provider found, research 09–10/12/2026) | low (code), legal review needed | — |
| **8x8 JaaS** (video) | video appointments (appointments themselves continue) | none stored by 8x8 for ADA (no recording) | `VIDEO_*` adapter, JWT | self-hosted Jitsi or another JaaS (to verify) | medium | — |
| **OpenFisca on Scaleway** (indicative calculation) | indicative calculation only | none (answers not stored) | standard OpenFisca France container | any container host | low | — |

Lock-in reduction (§ 31) already in the code, no new abstraction added here: one router for all API handlers; mail, storage, SMS, video, calendar,
payment and partner adapters selected by environment; standard SQL + Drizzle migrations; S3 API for storage and backups. Not done on purpose: a second
hosting provider or multi-cloud (cost without evidence of benefit — D4 § 31; owner decision « no paid infra »).

Migration rehearsal (§ 32): PostgreSQL export/restore (done, synthetic); provider-adapter replacement is exercised by every test run (memory KV, test
mailer, fake S3). Never with live protected data.
