# ADR R11 — Migration 0067: administrator MFA recovery, support tickets, append-only re-keying, notice-ledger kinds

Date: 01/12/2026. Closes schema gaps reported by the R11 agents. Inputs: B11 design § B (`CONTROL/master/completion/B11_KURTARMA_TASARIMI_2026-11-30.md`),
owner decision Y05 (`OWNER_DECISIONS_2026-12-01.md`: sealed emergency kit, no second administrator), `docs/ops/SUPPORT_OPERATING_MODEL.md` (D4 § 22–25),
directive 03 § 3.7 (complaint about the current professional), `api/_services/key-rotation.js` (append-only rows counted as failed), the
`AppointmentNotice` skip-and-count workaround, `docs/adr/R11-0066-casework-allocation-schema.md` (retention and privacy coverage conventions).

Status: built and tested in the LAB. **Not for Production until the owner applies 0067** (new `qa_migrate`, owner apply, then the steps below).

Files: `drizzle/0067_r11_recovery_support_rekey.sql`, `drizzle/rollback/0067_down.sql`, `drizzle/meta/0067_snapshot.json` (journal idx 67,
« when » 1795090000000), `src/db/schema.ts`, `scripts/db-migrate-guard.mjs` (3 CHECK markers).

## Decision

One additive migration, four parts. No row is rewritten; every widened CHECK is a strict superset; nothing is dropped except two triggers that are
re-created at once.

### 1. B11 part B — the sole administrator loses the MFA device

| Object | Content |
|---|---|
| `AdminUser.mfaRecoveryCodes` `text[]` | hashes only: `r1$` + HMAC-SHA256 keyed per administrator (`ada.admin-mfa-recovery.v1|<adminId>`) over the normalised code. NULL = never issued |
| `AdminUser.mfaRecoveryCodesIssuedAt` | when the current set was issued |

Code: `api/_services/admin-mfa-recovery.js`, `api/_handlers/admin/mfa-verify.js` (`{ recoveryCode }`), `api/_handlers/admin/mfa-setup.js`,
`api/_handlers/admin/mfa-recovery-codes.js` (new route), `api/_utils/auth.js`, UI `src/pages/AdminLogin.jsx` + `src/pages/admin/RecoveryCodes.jsx`.

- Codes: 10 × 16 Crockford base-32 characters (80 bits). An 80-bit code makes an offline guess from a stolen hash impractical without a server secret,
  so a rotation of the session secret never voids the sealed kit.
- Issue: at first enrolment, at every re-enrolment, or on demand (MFA session **and** a fresh 6-digit code; same failure counter and lock as every code).
  Shown once; a new set replaces the whole old set.
- Use: spent by an atomic compare-and-set (`array_remove … WHERE hash = ANY`), so a code works once even under concurrent use; per-administrator keying
  means another administrator's code never matches. Wrong codes share the administrator's failure counter (5 → 15 min lock) plus a per-address limit
  (`ADMIN_MFA_RECOVERY`, 5 / 15 min).
- Recovery session: a spent code gives a token with `mfa_recovery_until` (10 min), never `mfa_verified`. `resolveAuthContext` refuses it on every route
  except `/api/admin/mfa-setup` and `/api/admin/mfa-verify`, and once expired.
- Re-enrolment: `mfa-setup` replaces an **active** secret only for a recovery session (`mfaEnabled` stays true, so a password alone never reaches the
  first-enrolment path); the first code of the new secret ends every session (`sessionsValidAfter`), issues a new set and is audited
  (`ADMIN_MFA_RECOVERY_CODE_USED`, `ADMIN_MFA_RECOVERY_SETUP`, `ADMIN_MFA_REENROLLED`, `ADMIN_MFA_RECOVERY_CODES_ISSUED` — never a code).
- Never weakened: no route resets or disables MFA (route-inventory test), no administrator or role is created (0058 single-administrator rule untouched).
- Not built: the last-resort operator script of the design (device and codes both lost). Until it exists the provider consoles are the documented last
  resort (`docs/ops/SECURITY_AND_CONTINUITY.md` § 5.3). No e-mail notice is sent on recovery (no administrator mail path exists); the audit rows and the
  session history in Paramètres carry it.

### 2. Support tickets (D4 § 22–25, D3 § 3.7)

| Object | Content |
|---|---|
| `SupportRequest.priority` | LOW / NORMAL / HIGH / URGENT, default NORMAL (CHECK) — never a promised delay |
| `SupportRequest.reference` | « S-XXXXXXXXXX » (CHECK + unique); NULL for earlier requests (their reference stays the first 8 characters of the id) |
| `SupportRequest.assigneeRole` | SUPPORT / PRIVACY / SECURITY / ACCESSIBILITY / CONTENT (CHECK) — a queue, never a permission |
| `SupportRequest.independentRouting` | boolean, default false: a COMPLAINT about the person's current professional is handled by the platform only |
| `SupportRequest.followUpAt`, `reopenedAt` | internal reminder (no SLA), dated reopening |
| `SupportRequest_category_check` (widened) | + COMPLAINT, CORRECTION, SECURITY, TECHNICAL |
| `SupportRequest_status_check` (widened) | + AWAITING_REQUESTER, ESCALATED (CLOSED still needs `closedAt`) |
| `SupportMessage` | thread: `authorKind` ADMIN / REQUESTER / SYSTEM (ADMIN names its author), `visibility` INTERNAL / REPLY, `bodySealed` (`v2:` only), FK to the request ON DELETE CASCADE, append-only |

Gate: capability `support.tickets` (`api/_utils/capabilities.js`; outside the AIPD, owner item OD-10) **and** 0067 present
(`supportTicketSchemaInstalled`). Closed (Production without OD-10, or no 0067): the 0026 queue is served unchanged and every ticket field answers 503
`CAPABILITY_NOT_OPEN`. Open (LAB): service `api/_services/support.js`, admin queue `src/pages/admin/k5/Support.jsx`. No requester view: no new public
exposure; the public form keeps its six categories (the API accepts the new ones only where the capability is open). Sealing: purpose `support-request`,
context `support:<id>` / `support-contact:<id>` / `support-message:<requestId>`. Reading a thread is journaled (`SUPPORT_THREAD_READ`, ids and counts).
Behaviour fix in both modes: a request taken out of CLOSED loses its `closedAt`, so the E9b purge (counted from `closedAt`) never deletes a reopened request.

### 3. Re-keying the append-only sealed columns

`ada_append_only_sealed_rewrap(<sealed columns>)` replaces `ada_append_only` on `AppointmentRequestAction` (citizenExtraSealed, internalNoteSealed),
`ProCaseGoal` (labelSealed, citizenCommentSealed), `ProCaseContact` (summarySealed) and the new `SupportMessage` (bodySealed). It refuses every UPDATE
exactly as before **except** when (a) the transaction set `ada.key_rotation = 'on'` (transaction-local `set_config`), (b) only the named sealed columns
change, and (c) each changed one goes from a sealed value to a `v2:` value (never NULL, never from NULL). The plaintext cannot be read by the database:
`rewrapAppendOnlySealed` (`api/_services/key-rotation.js`) opens both envelopes and refuses unless they are equal, then runs the compare-and-set UPDATE in
that transaction. `rewrapAll` uses it for these columns; on a database without 0067 the old trigger refuses and the row is counted as `failed` (fail
closed, as before). The other append-only ledgers (`ProCaseEvent`, `ReferralEvent`, `AppointmentAllocation`, `AcknowledgementEvent`,
`OutcomeObservation`, consent ledgers…) keep `ada_append_only`: they hold no sealed column.

### 4. Notice-ledger kinds

`AppointmentNotice_kind_check` is re-added as the CURRENT kinds (read from `pg_constraint`, so 0043/0045 variants are kept) plus REQUEST_UPDATE,
WAITLIST_OFFER, WAITLIST_UPDATE. `recordNotice` records them (they were skipped as `UNKNOWN_KIND`); where 0067 is absent it skips and counts them as
`MIGRATION_0067_NOT_APPLIED` like the 0045 kinds. A structure-level notice without an appointment (new waiting-list entry) is `NO_APPOINTMENT` (the
ledger is per appointment).

## Retention and privacy coverage

| Mechanism | Coverage |
|---|---|
| Retention (`api/_services/retention-policy.js`) | **No duration invented.** Three lines « à approuver » with `days: null` (policyDays throws, `stepApprovalProblem` = DURATION_PENDING_APPROVAL, no step can run): `WAITLIST_ENTRY_ENDED_DAYS`, `APPOINTMENT_ALLOCATION_RECORD_DAYS`, `SUPPORT_TICKET_THREAD_DAYS`. The retention report (`api/_services/retention.js`) counts them. Meanwhile: waiting-list and allocation rows go with their appointment / service / structure / account; a ticket and its thread go with the request under the decided E9b line (`SUPPORT_REQUEST_DAYS`, unchanged). |
| Art. 15 export | No new account-keyed table: support requests are not linked to an account (by design, A19), administrator codes are not citizen data. |
| Erasure / restriction | Same: nothing keyed on `CitizenUser`. A support request is deleted by the E9b step with its thread (CASCADE). |
| Legal hold | The existing hold on a `SupportRequest` id protects its thread (deleted only through it). |
| Key rotation | `SupportMessage.bodySealed` added (behind `supportTicketSchemaInstalled`); append-only columns now re-keyable (part 3). |

## Rollback

`drizzle/rollback/0067_down.sql` (run before `0066_down.sql`), idempotent. **Refused** while a `SupportMessage` row exists, while a request uses a 0067
category / state / column value, or while an administrator holds recovery codes (dropping them would void the sealed kit). Deletes the
`AppointmentNotice` rows of the three kinds (outcome records only, as 0045_down does), restores the 0026 CHECKs, the 0066 triggers and the notice CHECK
minus the three kinds, drops the columns / table / function, forgets journal row 1795090000000.

## Tests

- `tests/integration/r11-migration-0067-db.test.js` — fresh (objects, supersets, triggers, constraints, trigger semantics with and without the GUC,
  application re-wrap with synthetic keys incl. plaintext-mismatch refusal) and upgrade (0066 + synthetic rows → 0067 → refusals → down ×2 → 0067; rows
  identical, no drift).
- `tests/integration/r11-admin-mfa-recovery-db.test.js` — issue, regeneration, reuse, concurrency, another administrator's code, brute force, recovery
  session confinement and expiry, re-enrolment, audit without codes.
- `tests/integration/r11-support-tickets-notices-db.test.js` — closed vs open capability, complaint routing, updates, reopening, sealed thread, ledger kinds.
- `tests/unit/r11-0067-recovery-support-rekey.test.js` — code format and keyed hashing, recovery routes, route inventory (no MFA reset path), capability,
  retention lines, guard markers, rollback content.
- Updated for the new journal tail: r43-booking-units, r44-migrate-guard, c12, g14-migrations, x01–x05, r11-migration-0066 (its upgrade scenario now
  uses a journal cut at 0066), r45-capability-gates (registry-only switch), v2-legal-review-v5 (lines without a figure).

## Native QA / Production

`qa_migrate` **v34** must cover 0066 **and** 0067: journal **68** entries (idx 0–67), rollback files `drizzle/rollback/0067_down.sql` then
`drizzle/rollback/0066_down.sql`, live checks: `AdminUser.mfaRecoveryCodes` present, `SupportMessage` present, trigger
`ProCaseContact_append_only` → `ada_append_only_sealed_rewrap`, `AppointmentNotice_kind_check` contains `'WAITLIST_OFFER'`,
`SupportRequest_category_check` contains `'COMPLAINT'`, `SupportRequest_status_check` contains `'AWAITING_REQUESTER'`.

Owner steps after the apply: issue the recovery codes and seal them (`docs/ops/SECURITY_AND_CONTINUITY.md` § 5.1); keep `support.tickets` out of
`ADA_CAPABILITIES_OPEN` until OD-10 is approved; decide the three retention lines when convenient.
