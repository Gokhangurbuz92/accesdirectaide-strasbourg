# Operational runbook index (D4 § 34) — R11-F, 01/12/2026

Deliverable category `OPERATIONAL_RUNBOOK_INDEX`. Existing runbooks are reused; the ones the directive asks for that did not exist are written here in the
§ 34 template. **[PROD]** marks a step that changes Production — owner only (Claude never writes Production). Commands never contain a secret value.

Template of every runbook: trigger · symptoms · permissions · safe diagnostics · permitted automatic actions · human decisions · recovery · verification ·
stop conditions · escalation.

| ID | Runbook (§ 34) | Where |
|---|---|---|
| RB-01 | Routine daily operational review | below |
| RB-02 | Weekly maintenance review | below |
| RB-03 | Source-verification failure | `docs/runbooks.md` § 8; `docs/pkg12-veille-automatique.md`; alert `veille.stale` |
| RB-04 | Stale content | below (<a id="rb-content"></a>) |
| RB-05 | Scheduled-job failure (<a id="rb-job"></a>) | `docs/runbooks.md` § 13 + R11-F `job.interrupted` (below) |
| RB-06 | Notification failure (<a id="rb-mail"></a>) | `docs/ops/INCIDENT_RUNBOOKS.md` R3; alerts `mail.*` |
| RB-07 | Database connectivity failure (<a id="rb-db"></a>) | `docs/runbooks.md` § 2; INCIDENT_RUNBOOKS R1 |
| RB-08 | Storage failure | below |
| RB-09 | Appointment-system failure | below |
| RB-10 | Account-access failure | below; KV down: `docs/runbooks.md` § 3 (<a id="rb-kv"></a>), INCIDENT_RUNBOOKS R2 |
| RB-11 | Support escalation | `docs/ops/SUPPORT_OPERATING_MODEL.md` § 5 + below |
| RB-12 | Security incident | `docs/ops/SECURITY_AND_CONTINUITY.md` § 2; `docs/runbooks.md` § 12 |
| RB-13 | Credential rotation | `docs/secrets-rotation.md`; `docs/runbooks.md` § 5; INCIDENT_RUNBOOKS R5 |
| RB-14 | Backup failure | `docs/ops/BACKUP_AND_DR.md`; `ops/cloud-backup/README.md` |
| RB-15 | Restoration | `docs/ops/RPO_RTO.md` § 2; `docs/runbooks.md` §§ 4, 9 |
| RB-16 | Provider outage | `docs/runbooks.md` § 8; INCIDENT_RUNBOOKS R3, R4; `docs/ops/PROVIDER_EXIT_PLANS.md` |
| RB-17 | Deployment failure | `docs/deployment.md`; INCIDENT_RUNBOOKS R6 |
| RB-18 | Rollback | `docs/runbooks.md` § 10 |
| RB-19 | Staff departure | below |
| RB-20 | Administrative delegation | `docs/ops/GOVERNANCE_AND_DELEGATION.md` § 2 + below |
| RB-21 | Founder absence | `docs/ops/FOUNDER_ABSENCE.md` |
| RB-22 | A health check raised (<a id="rb-check"></a>) | `docs/runbooks.md` § 6 (alert list) + the check's own runbook above |

## RB-01 Daily operational review (10 minutes)
Trigger: daily. Permissions: MFA administrator session. Diagnostics (read-only): `/admin/observabilite` → « Vue d'ensemble des opérations » — overall state,
heartbeat age, every job, alerts 24 h, mail quota, support, P1 queue, next actions; then the owner's mailbox for GitHub watchdog / Healthchecks e-mails.
Automatic actions: none from this page (read-only). Human decisions: follow each next action's runbook. Verification: the overview re-read shows the item
healthy or explained. Stop: an UNAVAILABLE database/KV → RB-07/RB-10 first. Escalation: owner.

## RB-02 Weekly maintenance review (30 minutes)
Trigger: Monday after `.github/workflows/maintenance-weekly.yml`. Diagnostics: that run (audit, Node window, outdated list); watchdog history; Q13 § 6
console checks (Neon usage, Upstash commands, Vercel usage, Mailjet); support requests older than 7 days; open P1 review items. Automatic actions: none.
Human decisions: dependency updates go through a normal commit + native QA + release. Verification: next weekly run green. Escalation: owner.

## RB-04 Stale content
Trigger: overview check `staleEntities` count rising, `veille.stale`, a public report. Diagnostics: `/admin/veille` digest; record's verification date.
Automatic actions: the veille re-verifies nightly, withdraws what fails, never invents data; records keep their date and the public « vérifiez auprès de
l'organisme » notice. Human decisions: re-open the veille if closed [PROD]; correct a record by hand only through the audited admin edit. Stop: source
contradiction → keep the record withdrawn. Escalation: owner.

## RB-05 addition — interrupted runs (R11-F)
Trigger: alert `job.interrupted` (one grouped alert). Meaning: one or more runs were still « running » after 30 min and were closed as `interrupted`;
nothing was re-run. Diagnostics: `/admin/alertes` and `/admin/sync` (status « interrompue »), function logs at that hour (time limit 300 s, crash,
redeploy). Human decision: if the same job repeats, reduce its batch/budget variable or investigate the dependency before re-running by hand
(`docs/runbooks.md` § 13 step 5) [PROD].

## RB-08 Storage failure
Trigger: health deep `storage` failing; document errors. Automatic: documents features refuse (HDS fail closed). Human: close the documents capability
[PROD]; contact the provider; there is no independent copy of `STORAGE_*` objects (`docs/ops/BACKUP_AND_DR.md` § 6). Verification: deep check green.

## RB-09 Appointment-system failure
Trigger: booking errors, `rdv-reminder` failed/partial, external calendar refusal. Automatic: reminders claim-before-send (no duplicate), released on
failure for the next run; unverified external availability is never offered. Human: close `appointments` surface [PROD] if bookings cannot be honoured;
the places' own contact stays shown. Verification: a test booking in LAB, then the next reminder run `success`.

## RB-10 Account-access failure
Trigger: sign-in failures for everyone (Upstash/KV down → fail closed), MFA lockouts, `security.failed_login_burst`. Diagnostics: overview KV state, security
signals. Automatic: rate limiting, lockouts. Human: restore KV (RB-10/R2); a person locked out → assisted recovery (B11-A, 72 h hold). Never disable rate
limiting to restore access.

## RB-11 Support escalation
Trigger: a request older than 7 days (overview DEGRADED), a PRIVACY request, a security report. Human: privacy → privacy console (deadlines of the GDPR);
security → RB-12. No promise of response time is made.

## RB-19 Staff departure
Trigger: a person with any access leaves. Steps [PROD]: end their admin sessions (`/admin` sessions), remove their named roles (moderation), revoke GitHub and
provider console invitations, rotate any secret they could read (RB-13), record in the audit trail. Today no second person holds access.

## RB-20 Administrative delegation
Only what exists: a named admin account with MFA, elevation with reason, break-glass reviewed afterwards. Creating a new administrator is an owner action
[PROD] recorded in the audit trail; no shared accounts.
