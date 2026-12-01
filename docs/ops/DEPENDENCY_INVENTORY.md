# Dependency and provider register (D4 § 3, § 7) — R11-F, 01/12/2026

Deliverable category `DEPENDENCY_AND_PROVIDER_REGISTER`. The machine-readable register is `docs/ops/DEPENDENCY_INVENTORY.csv` (one row per dependency,
22 columns: purpose, surfaces, plan, responsible role, account owner, authentication, data categories, location, verified limits, monthly cost, failure
impact, fallback, recovery, export, exit path, renewal risk, founder dependence, single point of failure, environment variable **names**).

**Sources.** Code at the commit of this file (environment variable names are read from the code, never a value), `vercel.json`, `ops/cloud-backup/README.md`,
`docs/ops/Q13_OPERATIONS.md` (prices and quotas read on the official pages 30/11/2026), the owner's launchd jobs listed on the owner's Mac (names only).
**Not read:** any Production database, any environment value, any provider console. Where the register says « console check », only the owner can confirm.

## 1. Summary

| Group | Rows | Founder-dependent | Single point of failure |
|---|---|---|---|
| External providers in service (Vercel, Neon, Upstash, Mailjet, Cloudflare R2, Scaleway, Scalingo HDS, Healthchecks.io, Sentry, GitHub, GoDaddy, Outlook) | P01–P12 | **all** — one natural person holds every account, payment method and console MFA | Vercel, Neon, Upstash, Mailjet, Scaleway (backup executor), Scalingo (HDS features), domain |
| Public data sources | P13 | no | no (verified data kept with its date) |
| Optional integrations, closed (FranceConnect, video, SMS, calendar, OpenFisca, push) | P14–P15 | activation only | no |
| Keys and administrator accounts | I01–I02 | **yes** — only the owner holds the offline copies and the only administrator MFA | yes |
| Personal hardware | H01–H04 | see § 2 | releases and MFA |

## 2. Personal hardware and session dependencies (D4 § 7)

Inventory made on 01/12/2026 on the owner's Mac (`launchctl list`, `~/Library/LaunchAgents`, `crontab -l`):

| Process | Where it runs | Production impact if the Mac is off | Decision |
|---|---|---|---|
| LAB server autostart (`fr.accesdirectaide.lab`, :3000) | owner Mac, launchd | **none** (LAB only) | keep — local development must stay possible |
| Disk guard (`com.ada.diskguard`, daily 12:30) | owner Mac, launchd | **none** (archives LAB QA copies) | keep (LAB housekeeping) |
| No user crontab | — | — | — |
| Nightly database dump | **Scaleway Serverless Job** (K3, 02:17 and 14:17 UTC) since 9cfe8e54 « cloud-only backups » | none — already server-side | done (no Mac dependency) |
| Veille (official-source verification) | **Vercel cron** `37 0-5 * * *` | none — server-side | done |
| Health check, partner outbox, reminders, purge, observatory freeze, link check | **Vercel crons** (`vercel.json`, 12 entries) | none — server-side | done |
| External availability probe | **GitHub Actions** `.github/workflows/healthcheck.yml` (hourly) | none | done; R11-F adds TLS/DNS/heartbeat |
| Dependency / runtime maintenance check | **GitHub Actions** `.github/workflows/maintenance-weekly.yml` (R11-F) | none | done (new) |
| Neon usage watch (`CONTROL/v2/c7/neon_usage.sh`) | owner Mac, by hand, owner's `neonctl` login | egress / compute surprises are seen only by Neon's own e-mails | **gap** — server-side version needs a Neon API key in Vercel (owner decision OD-3) |
| Releases (`scripts/release-production.sh`), Production apply scripts, K3 key setup | owner Mac, by hand | no release, no Production change while the owner is away | **by design** — standing approval D-2026-12-01-03 still has the owner run the script; any machine with Node 22 + the owner's CLI logins can run it (`docs/ops/HANDOVER.md` § 4) |
| Backup private key, tombstone-copy key, provider MFA | owner password manager / keychain / phone | restore and console access impossible without the owner | **sealed emergency kit** (owner decision Y05) — `docs/ops/SECURITY_AND_CONTINUITY.md` § 5 |

Conclusion: **no recurring Production workload depends on the owner's Mac.** What remains founder-dependent is authority (accounts, consoles, MFA, offline
keys, release decisions), not hardware.

## 3. Single points of failure and what is done about them

| SPOF | Effect | Mitigation in place | Remaining decision |
|---|---|---|---|
| One account holder for every provider | nobody else can act on a console | sealed emergency kit design (Y05); console checklists in Q13 § 6 | OD-1: name a second person able to act (owner chose « no second admin » on 01/12 — documented consequence: RTO depends on the owner) |
| Vercel | whole site down | watchdog detects; status page is on the same host | provider exit plan; no paid second host (no paid infra) |
| Neon | all accounts and back-office down | K3 backups twice a day + monthly restore verify + Neon 7-day history | yearly Neon drill not yet run (owner) |
| Upstash Free | sign-in/admin fail closed; tombstones at risk | watchdog keep-alive; tombstone copy 2 (R2) designed, waits for owner key setup | OD-4: activate copy 2 (`CONTROL/v2/k3_tombstone_key_setup.sh`) |
| Mailjet Free 200/day | sign-ups and alerts compete | B6 counters + alerts at 150/day; alert webhook bypasses Mailjet | OD-5: plan before launch traffic (cost) |
| Domain | site + mail unreachable | — | OD-2: confirm auto-renew on GoDaddy |

## 4. DNS records (names only, to rebuild a zone)

`www.accesdirectaide.fr` → Vercel; apex `accesdirectaide.fr` → Vercel (redirect to www, `vercel.json`); mail records for the Outlook mailbox and the
Mailjet sender domain (SPF/DKIM); exact values live in the registrar console (owner). The watchdog checks that both names resolve and that the TLS certificate
has more than 14 days left (R11-F).

## 5. Maintenance of this register

Update trigger: a new provider, plan change, new environment variable name in `api/` or `src/`, a new launchd/cron job, or an owner decision on § 3.
Owner of the update: the technical operator; the owner validates account and cost columns.
