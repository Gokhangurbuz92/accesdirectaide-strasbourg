# Security incidents, maintenance and business continuity (D4 § 19–21, § 28) — R11-F, 01/12/2026

Deliverable categories `SECURITY_INCIDENT_RESPONSE_RUNBOOK`, `BUSINESS_CONTINUITY_PLAN`, and the emergency-access part of
`ADMINISTRATIVE_DELEGATION_AND_RECOVERY_GUIDE`. Reuses `docs/ops/INCIDENT_RUNBOOKS.md` (R1–R6), `docs/runbooks.md` §§ 1, 5, 12, `docs/secrets-rotation.md`,
`docs/security.md`. No secret appears here.

## 1. Who decides

One natural person (the owner) is publisher, controller and the only administrator. Automatic mechanisms **contain and record**; they never notify the CNIL
or affected persons, never make an external legal statement, never weaken a control to keep a service up (D4 § 19, § 20). The owner decides notification
within **72 h** of becoming aware (`docs/runbooks.md` § 12, register validated by `scripts/incident-register-validate.mjs`, kept outside this repository).

## 2. Incident procedures (§ 19)

Every procedure: **contain → preserve evidence (counts, ids, times — never citizen content) → assess → recover → record**. Containment tools that exist today:

| Tool | What it does | Where |
|---|---|---|
| Kill switches | force a feature OFF (support form, public feedback, open-data export…) — can only close | `/admin/operations`, `api/_services/feature-flags.js` |
| Capability / surface closing | remove a name from `ADA_CAPABILITIES_OPEN` / `ADA_BETA_OPEN_SURFACES` + redeploy | Vercel env (owner) |
| Session revocation | end administrator sessions; registry-strict admin sessions | `api/_handlers/admin/sessions.js` |
| Elevation / break-glass | 15-min elevation or 30-min break-glass, reviewed afterwards by another administrator (none today → review by the owner after the fact, recorded) | `api/_handlers/admin/elevation.js` |
| Mail suppression | stop sending to an address | `/admin` mail suppressions |
| Maintenance mode | whole site read-only notice | `docs/runbooks.md` § 1 |
| Secret rotation | key ring with previous key | `docs/secrets-rotation.md`, `docs/runbooks.md` § 5 |
| Audit trail search/export | who did what (export is elevated and itself audited) | `/admin/operations` |

| Incident | Detection | Containment | Recovery | Record |
|---|---|---|---|---|
| Suspected account compromise (admin) | `security.*` alerts (failed sign-in / MFA bursts, unusual exports) | revoke sessions, rotate the admin password, re-enrol MFA | review audit trail for the window | register + § 12 |
| Credential leakage (key/token seen) | gitleaks (CI), provider notices, alert | INCIDENT_RUNBOOKS R5: rotate at the provider, redeploy | verify old key refused | register |
| Unauthorised access / cross-tenant exposure | audit trail, tests | close the surface/capability; revoke sessions | fix + release through QA | register, 72 h assessment |
| Protected data leakage | report, audit | close the capability; preserve audit rows (ids only) | owner decides notification | register |
| Malicious file upload | upload checks; HDS gateway refusals | close documents capability | — | register |
| Service abuse / DoS | rate-limit refusals, Upstash quota, Vercel usage | per-action rate limits exist; no edge firewall (gap, product decision) | — | — |
| Suspicious automation | job alerts, interrupted runs (R11-F) | close the job (`ADA_BETA_OPEN_JOBS`) | — | — |
| Provider / supply-chain compromise | provider notice; weekly `npm audit` (R11-F) | pin/rollback dependency via the release procedure | — | register when personal data is involved |
| Loss of administrative access | sign-in impossible | § 5 sealed kit | — | audit row of the recovery |
| Incorrect public social information with serious consequences | report from the public (`/api/reports`), veille contradiction | withdraw the record (veille / admin), keep the correction trail | re-verify against the official source | content ledger |

## 3. Dependency and security maintenance cadence (§ 20)

| Check | Cadence | Mechanism | Result goes to |
|---|---|---|---|
| Vulnerable production dependencies (high/critical) | every push + **weekly** (R11-F) | `npm audit --omit=dev --audit-level=high` in `.github/workflows/ci.yml` and `.github/workflows/maintenance-weekly.yml` | failed run → GitHub e-mail |
| Runtime support (Node.js) | weekly | `.github/workflows/maintenance-weekly.yml` fails 90 days before end of life. **Node 22 ends 30/04/2027 → the check will start failing about 30/01/2027: plan the Node 24 move before.** | GitHub e-mail |
| Secrets in the public repository | every push | gitleaks (CI job « Secret scan ») + `npm run security:secrets` | failed run |
| TLS certificate expiry, DNS | hourly | `.github/workflows/healthcheck.yml` (R11-F: < 14 days fails) | GitHub e-mail |
| Licences | at dependency change | `docs/ops/Q09_LICENCES.md` | review |
| Permissions / admin surfaces | every release | route-inventory and admin-gate tests, native QA | release gate |
| Obsolete operational documentation | every push | `tests/unit/ra09-ops-docs-match-code.test.js` (cited paths must exist, contradicted statements gone) | CI |
| Expiring provider credentials | not observable from the platform | owner calendar (R2 tokens, Scaleway keys, HDS certificate, domain) | owner |

Corrections are prepared as normal commits and go through native QA + the release procedure. Nothing auto-merges or auto-deploys.

## 4. Business continuity (§ 21)

| Service | When a dependency fails | Truthful behaviour (verified in code/tests) | Verified alternative shown |
|---|---|---|---|
| Public information | DB down: pages that read the DB fail; prerendered pages and `/status` explain | `/api/status` says « indisponible »; no false success | official sources linked on every record |
| Information freshness | veille stops | records keep their last verification date; alert at 48 h | « vérifiez auprès de l'organisme » |
| Appointments | e-mail down | booking recorded, reminder `partial`, claim released for the next run | the place's own contact |
| Citizen accounts | Upstash down | sign-in refused (fail closed, 503) — never open without rate limiting | contact form + phone of the places |
| Professional access | same | same | — |
| Protected documents | HDS unavailable | features refuse (`HDS_UNAVAILABLE`), no fallback storage | — |
| Referrals | partner down | events retried hourly, abandoned after 6 failed runs (audited), state stays pending | — |
| Support | no staff | requests stored and visible in the admin queue; no response time promised (`docs/ops/SUPPORT_OPERATING_MODEL.md`) | public services' own channels |
| Incident status | — | `/status` (same host) + GitHub watchdog run history (independent, public) | — |

ADA is **not** an emergency service: no page states or implies medical, safeguarding or crisis response. The emergency numbers of the existing help component
(`src/components/help/EmergencyNumbers.jsx`) remain the referral for emergencies.

## 5. Sealed emergency kit (owner decision Y05, 01/12/2026) — design only

Decision: **no second administrator**; instead an offline, sealed kit held by the owner (and, at the owner's choice, a trusted custodian who cannot open
it alone). **No secret is generated or stored in this repository by this design.**

Contents (paper, sealed envelope + encrypted USB copy; inventory list kept separately without values):
1. Administrator MFA recovery codes — **requires B11 part B** (recovery codes stored hashed; migration `AdminUser.mfaRecoveryCodes`; new endpoint; script
   `admin-mfa-recovery.mjs`). Not in this branch: **schema need reported** (no migration allowed here). Until then the kit holds the provider-console path
   (Vercel + Neon access) as the documented last resort.
2. Provider console recovery: for each account in `docs/ops/DEPENDENCY_INVENTORY.csv` (P01–P12) — login e-mail, where the password lives (password-manager
   entry name, not the password), the provider's own recovery codes for its MFA.
3. Backup private key + passphrase and signing private key (K3) — already kept offline by the owner; the kit is the second offline copy.
4. Tombstone-copy key (when activated).
5. Password-manager emergency access (the manager's own emergency-access feature, if used) or its recovery kit.
6. This procedure, printed: `docs/ops/GOVERNANCE_AND_DELEGATION.md` § 4 and `docs/ops/BACKUP_AND_DR.md` § 4.

Rules: opened only on the owner's written instruction or the agreed absence condition; every opening recorded (date, who, why) and followed by rotation of
everything that was exposed; reviewed every 6 months (codes still valid, keys still decrypt a test backup in LAB); no hidden accounts, no bypass routes —
the B11 part B tests must assert that no HTTP path resets MFA (route inventory).

Owner steps (none done by the engineering session): print/seal, choose custodian (optional), record the review date.
