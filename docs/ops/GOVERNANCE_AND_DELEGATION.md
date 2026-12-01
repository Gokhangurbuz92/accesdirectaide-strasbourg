# Governance, delegation and responsibility register (D4 § 26–29) — R11-F, 01/12/2026

Deliverable categories `ADMINISTRATIVE_DELEGATION_AND_RECOVERY_GUIDE` (with `docs/ops/SECURITY_AND_CONTINUITY.md` § 5) and the operational
responsibility register. **Proposed roles are not appointed people**: today every role below is held by the owner alone, and a software setting does not
transfer legal responsibility (§ 29).

## 1. Responsibilities kept separate (§ 26)

| Responsibility | Mechanism that exists | Held by today |
|---|---|---|
| Platform ownership, financial commitments, provider accounts | provider consoles | owner |
| Platform administration | named admin session (`ADMIN` / `SUPERADMIN`), MFA for every write (`api/_utils/admin-gate.js`) | owner (only administrator — Y05 « no second admin ») |
| Platform operations (kill switches, audit export) | elevation 15 min / break-glass 30 min with MFA + reason, reviewed afterwards | owner |
| Security administration | session revocation, rotation (`docs/secrets-rotation.md`) | owner |
| Content governance | automatic veille (publishes only what passes every check); admin review queues | code + owner |
| Organisation verification | admin organisation / institution workflows | owner |
| Moderation (community features, when open) | named `MODERATOR` / `ENTRAIDE_SAFETY_OFFICER` roles; Entraide needs two named moderators; « another moderator required » for appeals (`api/_services/moderation-dsa.js`) | **nobody appointed** — features stay closed |
| User support | `/admin/support` (MFA, audited reads) | owner |
| Data protection | privacy console, DSR flows, register | owner as controller |
| Release authorisation | `scripts/release-production.sh` with the exact-SHA QA summary; standing approval D-2026-12-01-03 for qualifying releases | owner runs it |

Administrator authority never opens a dossier: elevation and break-glass do not grant citizen-file access; support never links to a dossier.

## 2. Delegation (§ 27)

Supported now: MFA, step-up (fresh MFA code for elevation), expiring elevation, audit of every admin write, session revocation, break-glass review by another
administrator. **Not available:** delegated scoped admin roles below `ADMIN` (e.g. support-only), temporary delegation with an end date for a named person,
periodic access review screen. Dual approval exists only where real people exist (moderation needs two named moderators; break-glass review needs « another
administrator »): with one administrator these controls cannot be satisfied and the features that require them stay closed — **no fictitious second
approver is created** (§ 27). Staffing dependency recorded as an owner decision (`docs/ops/OPS_READINESS.md` § 4).

## 3. Responsibility register (§ 29)

| Process | Responsible role | Authorised operator today | Substitute | Decision authority | Escalation | Documentation | Expected response | When nobody is available |
|---|---|---|---|---|---|---|---|---|
| Daily operational review | operator | owner | none | owner | — | `docs/ops/RUNBOOK_INDEX.md` RB-01 | daily, best effort | automatic checks continue; alerts wait in the log and the owner's mailbox |
| Scheduled-job failure | operator | owner | none | owner (re-run in Production) | alert e-mail | `docs/runbooks.md` § 13 | next business day | next scheduled run retries; interrupted runs closed automatically |
| Backup failure | operator | owner | none | owner | Healthchecks e-mail | `docs/ops/BACKUP_AND_DR.md` | within RPO (24 h) | older backups + Neon history remain |
| Restore | owner | owner | none | owner | — | `docs/ops/RPO_RTO.md` § 2 | RTO 1 business day | **RTO not met** |
| Security incident | security admin | owner | none | owner (CNIL 72 h) | security alerts | `docs/ops/SECURITY_AND_CONTINUITY.md` | same day | containment by kill switch only when someone acts |
| Release | release authority | owner | none | owner | — | `docs/deployment.md` | — | no release |
| Support | support | owner | none | owner | — | `docs/ops/SUPPORT_OPERATING_MODEL.md` | no promised delay | requests stored and wait |
| Content correction | content governance | veille + owner | — | code rules / owner | report queue | `docs/pkg12-veille-automatique.md` | automatic nightly | veille continues; reports wait |
| Provider accounts and payment | owner | owner | none | owner | provider e-mails | `docs/ops/DEPENDENCY_INVENTORY.md` | — | renewal failure = outage (domain, cards) |

## 4. Emergency access and account recovery (§ 28)

| Situation | Procedure |
|---|---|
| Lost MFA device (admin) | today: provider-console path (owner) — B11 part B recovery codes when built (schema need, `docs/ops/SECURITY_AND_CONTINUITY.md` § 5) |
| Lost access to the admin account | same; the owner bootstraps a new admin with the existing admin bootstrap pattern on their own machine against Production, after a Neon backup branch |
| Compromised admin account | revoke sessions, rotate password and MFA, review audit window, register |
| Founder absence | sealed kit (Y05); nothing is opened automatically |
| Departure of a technical operator | no operator holds Production access today; revoke GitHub/console invitations if any are ever given (RB-20) |
| Provider-account recovery | each provider's own recovery (kit item 2) |
| Restoration of legitimate access | recorded in the audit trail and the incident register |

No hidden account, undocumented password, permanent bypass or public recovery secret exists or is created. Emergency administrative accounts are never
activated without the owner's explicit authorisation.
