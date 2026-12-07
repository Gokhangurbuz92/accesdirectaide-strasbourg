# Threat model — ADA Pro casework workspace (D1 § 10-02) — 07/12/2026

**Timing note (honest):** D1 § 10 asked for this model *before* the casework fields and endpoints were built. They were built in R11 phase B behind the
closed capability `pro.case_management` (`requiresHds: true`), which has never been opened. This model is written retroactively at R12.1 and is a
precondition of any opening; it does not open anything. Method: STRIDE per trust boundary, controls cited by file, residual risk stated.

## 1. Assets and actors
- **Assets:** case existence (the fact that a person is followed by a structure), episodes and closure reasons, goals and outcomes, tasks, contacts,
  narrative text (notes, free-text reasons — special-category data likely), linked documents, the audit trail.
- **Actors:** the person (citizen, Mon Espace); structure member (professional); structure admin; ADA operator (support / platform admin); a partner
  structure receiving a referral; an attacker with a stolen pro session; a malicious or curious insider of a structure; the hosting providers.

## 2. Trust boundaries
B1 browser ↔ API (Vercel) · B2 API ↔ Neon (case rows, codes only outside the LAB) · B3 API ↔ HDS service (Scalingo, narrative text, signed tickets) ·
B4 structure A ↔ structure B (referrals, grants) · B5 citizen ↔ structure (consent to FOLLOW_UP / ONGOING episodes) · B6 ADA operator ↔ structure data.

## 3. STRIDE

| # | Threat | Boundary | Control in code | Residual |
|---|---|---|---|---|
| S1 | Spoofed professional (stolen session) reads caseloads | B1 | pro session; second factor enrolled only through a verified institutional invitation (`pro-mfa-enrolment.js`, R42-A08) and sessions marked `mfa` after the factor (`auth.js`) — whether every casework route requires an `mfa` session must be checked before opening; `requireProStructureContext`; capability closed (`withCapability('pro.case_management', …)` refuses before auth and DB) | session theft on an unlocked shared device → session lifetime and logout-everywhere matter (D4 § 19-02 containment) |
| S2 | Forged HDS ticket to read narrative text | B3 | signed tickets (`api/lib/hds-ticket.js`, HDS verifies public keys `HDS_TICKET_PUBLIC_KEYS`), 10 s timeout | key rotation is manual (owner) |
| T1 | Tampering with closure/outcomes to inflate results | B2 | closure keeps reason + per-dimension outcomes; UNKNOWN explicit, never default success; reopening = new episode (AUD-007); `correctObservation` keeps history | an author can still record a false outcome — only review/supervision detects it |
| T2 | Episode forced on a person without consent | B5 | FOLLOW_UP/ONGOING are PROPOSALS until the person accepts in Mon Espace (`casework-citizen.js citizenDecide`); refusal closes the proposal only | a person under pressure may accept; no technical control |
| R1 | Professional denies an access or change | B2 | `ProAuditLog` (codes and identifiers only), journals 365 d | log integrity relies on the database (no external append-only copy) |
| I1 | Cross-structure read of a case | B4 | every read/write via `caseRecordAccessSql` (grant OR organisation case anchor, + `restrictedDossierSql`, `activeMemberSql`, `caseAccessSql`) evaluated **in SQL**; lapsed referral grants refused | correctness depends on every new query using the predicate → guard tests per endpoint (existing R11 suites) |
| I2 | Intra-structure over-access (member reads colleagues' cases) | B2 | `caseAccessSql`: assigned cases restricted to assignee; **structure admins see every case of their structure** | admin = full access is a design choice: see D4 § 27-02 (admin authority ≠ protected-data access) — candidate change before opening |
| I3 | Narrative text leaks into Neon / logs | B2 | `casework-narrative.js`: outside the LAB text goes to HDS (sentinel `NARRATIVE_AT_HDS`) or is refused (`PROTECTED_STORE_REFUSED`); logger closed field set; Sentry scrubs request data | free-text fields added later must use `narrativeColumn` — review rule |
| I4 | Identifiers or wording in URLs (logs, referrers) | B1 | handler contract: identifiers in query/body only, « no name, note or wording ever rides in an address »; `Cache-Control: no-store` | browser history keeps page paths (ids only) |
| I5 | ADA operator reads dossiers through support | B6 | support has no automatic dossier access (to be proven by D4 § 23-03 test); ADA is processor (art. 28) on documented instructions | operator holds DB credentials (single founder) — organisational control only |
| D1 | Bulk queries exhaust the database | B2 | paginated caseload/tasks, tenant read/write quotas and per-member budgets (`pro-rate-limit.js`, `PRO_EXPORT`), bounded KV/DB timeouts (R12.1) | free-tier quotas (Neon, Upstash) |
| D2 | HDS outage blocks follow-up | B3 | codes-only rows stay usable; narrative refused with an honest message | follow-up text unavailable during outage |
| E1 | Member escalates to admin actions | B2 | role checks in `pro-account-admin.js`; admin-only exports; invitation-bound MFA enrolment | no second administrator (Y05 « no ») → owner is the recovery path |
| E2 | Citizen endpoints used to read the professional view | B5 | citizen side reads only its own accompaniments (`citizenAccompaniments(userId)`), shared items chosen at intake (`SHARED_ITEMS`) | — |

## 4. Conditions before opening `pro.case_management`
1. HDS path in service for narrative text (requiresHds) and the structure's HDS category decided (`hdsDependsOnStructure`).
2. Decision on I2 (admin access to all cases) — with D4 § 27-02.
3. D4 § 23-03 test (support → no dossier access) green.
4. Session containment tooling (D4 § 19-02) available to the operator.
5. AIPD P9 completed and signed; the signed R12 dossier excludes case management.
