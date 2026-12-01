# ADR R11 — Migration 0066: data foundation for casework, allocation, waiting list, resources and organisation

Date: 01/12/2026. Owner programme of 01/12/2026 (directives 01, 02 and 03 in
`CONTROL/master/completion/DIRECTIVES_2026-12-01/`), phases B–D. Requirement ids are those of
`MASTER_REQUIREMENT_REGISTER_2026-12-01.csv`. Input: `PHASE_A_CODE_BASELINE_2026-12-01.md` § 9 (duplicate-risk register) and § 10 (build plan inputs).

Status: schema only. No handler reads or writes these tables yet. The only code that touches them is the A-14 personal-data export, behind
`caseworkSchemaInstalled` (`api/_utils/schema-features.js`). **This is not for Production until the owner runs it.**

Files: `drizzle/0066_r11_casework_allocation.sql`, `drizzle/rollback/0066_down.sql`, `drizzle/meta/0066_snapshot.json`
(journal idx 66, « when » 1795080000000), `src/db/schema.ts`. Tests: `tests/integration/r11-migration-0066-db.test.js`.

## Decision

Add one migration of 19 tables. Every table is a **child of an existing object**. The migration adds no second case engine, allocation engine,
referral family, task system, notification system or event system (register D1–D15):

| Parent (existing) | New children |
|---|---|
| `ProAppointment` | `AppointmentAllocation`, `AppointmentRequestAction`, `AppointmentResource` |
| `ProRdvService` | `ServiceWaitlistEntry` |
| `Structure` / `ProUser` | `OrgUnit`, `OrgUnitMember`, `ProUserFunction`, `ProWorkspacePreference`, `StructureResource` |
| `ProCase` | `ProCaseEpisode`, `ProCaseAppointmentLink`, `ProCaseGoal`, `ProTask`, `ProCaseContact`, `ProCaseDocument`, `ProCaseDocumentVersion`, `AcknowledgementRequest`, `AcknowledgementEvent`, `OutcomeObservation` |

Outside the new tables, the migration makes two changes:
- It adds 4 unique indexes on `(id, structureId)` to `ProCase`, `ProAppointment`, `ProUser` and `ProRdvService`. These indexes cannot fail because `id` is already unique there. They are the targets of the tenant-bound composite foreign keys.
- It **widens the `ProCaseEvent_kind_check` constraint** (see « Widening » below).

## Rules common to every table

- **Tenant key.** Every table has `structureId`, a foreign key to `Structure` with `ON DELETE CASCADE`. Parents are referenced through **composite keys**, for example `(caseId, structureId) → ProCase(id, structureId)`. As a result, the database refuses a row that points at a case, appointment, member, service, unit, resource or document of another structure. The code is not the only guard. (D1-§10-08, D1-§10-11, D3-§10-02)
- **No narrative in clear.** Free text is stored in one of two ways:
  - Short free text is **sealed** in the row. These are the `…Sealed` columns. Their values are the `v2:` envelopes of `api/lib/data-keys.js`, written through `api/_services/pro-protected-records.js`. A CHECK refuses any value that does not start with `v2:`.
  - Document bodies live in the **ProtectedStore** (`api/lib/protected-store/`, the HDS-ready boundary). Only the key and the SHA-256 are kept here.
  (D1-§4-23, D1-§4-31, D1-§7-16, D1-§10-04, D2-§4-04)
- **Codes, not sentences.** Reason, purpose, outcome, type and closure values are codes. A CHECK enforces the format `^[A-Z][A-Z0-9_]{1,63}$`. The lists and their wording stay in the code: the refusal reasons extend the single list of `rdv-requests.js` / `src/lib/refusalReasons.js` (D4), so the database holds no second list that could diverge.
- **Append-only ledgers.** `AppointmentAllocation`, `AppointmentRequestAction`, `ProCaseGoal`, `ProCaseContact`, `AcknowledgementEvent` and `OutcomeObservation` carry the `ada_append_only` trigger from 0022. A correction is a new row. Because the trigger refuses every UPDATE:
  - these tables have no `updatedAt`;
  - they have no `ON DELETE SET NULL` foreign key, because a SET NULL is an UPDATE. Staff ids are plain identifiers there, as in `ProCaseEvent.actorProUserId`.
  (D1-§9-09, D3-M12)
- **Foreign-key ON DELETE behaviour:**
  - CASCADE with the parent.
  - SET NULL for staff and optional pointers of mutable rows.
  - NO ACTION where a row must not vanish silently: optional `OrgUnit` / `StructureResource` / episode / previous-row references. Units and resources are deactivated, not deleted. Deleting a whole case or structure still removes everything in one statement (tested).
- **Nothing grants access.** Functions, unit roles, templates and preferences are never permissions. MFA, grants, `caseAccessSql`, capability gates and server-side authorisation stay authoritative. (D2-§1-11, D2-§1-12, D1-§6-11)
- **Timestamps.** All other tables have `createdAt` and `updatedAt`.

## Tables

### Allocation and request handling (phase D; extends `rdv-team.js`, `rdv-booking-config.js`, `rdv-requests.js`)

| Table | Purpose | Requirements |
|---|---|---|
| `AppointmentAllocation` | Explainable **internal** record of one allocation decision. It holds: the mode (AUTO, CHOSEN, PREVIOUS, MANUAL, REASSIGNED, EXCEPTION), the rule version (`rdv-team/2`), the candidates considered (internal ids + reason codes only), the eligible count, the chosen member (NULL only for EXCEPTION), reason codes, the continuity flag, and the capacity basis and window. A reassignment appends a new record (`supersedesAllocationId`). It is never shown publicly or to the person. Indexed per member and time for fairness-versus-capacity measurement. | D2-§3-01, D2-§3-02, D2-§3-03, D2-§3-06, D2-§3-07, D2-§3-08, D2-§6-02 |
| `AppointmentRequestAction` | One action on a request: ACCEPT, REASSIGN_INTERNAL, PROPOSE_TRANSFER, REQUEST_CLARIFICATION, PROPOSE_SLOT or REFUSE. CHECKs make a refusal carry a structured `reasonCode` **and** a `citizenExplanationCode`. `OTHER` additionally requires the sealed `citizenExtraSealed`. The internal note (`internalNoteSealed`) is a separate column. REASSIGN needs a target member, PROPOSE_SLOT a start time, and PROPOSE_TRANSFER a `Referral` or `SocialReferral` id: no third referral family, and consent stays in those engines. Clarification, reassignment and slot proposals are distinct kinds, never refusals. The table also records `requiresCitizenConfirmation`, the appointment status transition and an idempotency key (unique per appointment). | D2-§4-01 … D2-§4-08, D3-M09 |
| `AppointmentResource` | A resource reserved for an appointment (units reserved). It is checked under the existing booking advisory lock of `rdv.js`, so there is no second slot engine. | D3-§12-01, D3-M08 |
| `StructureResource` | Rooms, interpreters, equipment and vehicles of a structure (optionally of a unit), with capacity, language codes and step-free access. Labels are operational, never personal. | D3-§12-01, D3-M08, D1-§6-15 |
| `ServiceWaitlistEntry` | An explicit **opt-in** waiting-list entry: opt-in time, notice version, creation channel (online, or assisted by a professional as the non-digital alternative), and entry expiry. Offer fields: slot, offer time, offer expiry, offer count. States: OPEN, OFFERED, ACCEPTED, DECLINED, EXPIRED, CANCELLED, each end state dated. Concurrency safety comes from partial unique indexes: **one live entry per person and service**, and **one slot offered to one entry at a time** (concurrent acceptance is impossible). The order is creation time: no hidden ranking, and a slot is never promised unless it is reserved. | D3-M04, D1-§6-14, D2-§3-07 |

### Organisation and adaptive workspace (phase B/D; extends `Structure` + `ProUser`, no parallel tenant or identity)

| Table | Purpose | Requirements |
|---|---|---|
| `OrgUnit` | Hierarchy of ESTABLISHMENT, SITE, SERVICE and TEAM units under a `Structure`, with optional SIRET and FINESS ET. The parent must belong to the same structure (composite key). The tenant stays `Structure`. `InstitutionAccount` is not reused. | D3-§10-01, D3-§10-02, D1-§6-10 |
| `OrgUnitMember` | A member's place in a unit (MEMBER, COORDINATOR, MANAGER), with PERMANENT, TEMPORARY or REPLACEMENT assignments over a validity window. Temporary assignments and replacements need an end date. A replacement concerns availability and allocation only: **confidential case files are never transferred by it**. | D3-§10-01, D2-§5-03, D2-§5-04, D2-§5-05, D1-§6-12 |
| `ProUserFunction` | Occupational functions actually exercised. Several per member, optionally one primary, each with explicit confirmation and a validity window. Codes come from the code-versioned library (`libraryVersion`). **Never a permission, never inferred from a job title.** | D2-§1-01, D2-§1-04, D2-§1-05, D2-§1-11, D2-§1-12, D2-§1-13, D2-§5-02, D3-§6-03 |
| `ProWorkspacePreference` | Per-member saved views and widget layout, plus the template the member started from (key + version). The JSON is bounded in size. It holds only codes and filters: no dossier content, no names. | D2-§1-06, D2-§1-07, D1-§6-04, D1-§6-05 |

**Templates registry: code-versioned JSON, not tables.** The occupational profile library and the organisation and workspace templates are library content: versioned, reviewed, translated and identical for every structure. They belong in `data/reference/` as versioned JSON, like `social-domains.v1.json`, so that they:
- ship with the code that interprets them;
- are covered by the unit gate;
- can be updated without a data migration (D2-§1-10: « versioned templates … non-destructive updates »).

The database stores only **per-structure and per-member choices**: `ProUserFunction.libraryVersion` and `ProWorkspacePreference.templateKey` / `templateVersion`. A structure's chosen organisation template is a key of `Structure.settings_json`, like `rdvBooking`, so it needs no table. The same rule applies to case and document templates (D1-§5-01, D1-§5-06, D1-§5-08): `ProCaseDocumentVersion` keeps the exact `templateKey` and `templateVersion`.

### Casework: children of `ProCase` (phases B/C; the single case engine is kept)

| Table | Purpose | Requirements |
|---|---|---|
| `ProCaseEpisode` | Accompaniment episodes of a case: TRIAGE, ONE_OFF, FOLLOW_UP, ONGOING. They carry: status (PROPOSED, ACTIVE, PAUSED, CLOSED), the first-meeting next-step code, the person's decision on the proposal (NOT_ASKED, ACCEPTED, DECLINED or UNKNOWN, kept apart from eligibility), the source appointment, and the closure reason code (required with `closedAt`). Other rules: per-case `sequence`; an idempotency key; one live episode per kind. `ProCase_dossier_structure_key` (one case per dossier × structure) is **unchanged**. A reopening is a **new episode** that points at the previous one, so closure history is never erased. This fixes behaviour conflict 5 of Phase A once the code uses it. Outcome per dimension = `OutcomeObservation.episodeId`, so it is not duplicated on the episode row. | D1-§3-01, D1-§3-03, D1-§3-04, D1-§3-07, D1-§3-08, D1-§3-11, D1-§3-12, D1-§3-13, D1-§4-27, D1-§4-28 |
| `ProCaseAppointmentLink` | Links an agenda appointment to a case and, optionally, an episode (INTAKE, FOLLOW_UP, REVIEW). The agenda is linked, not re-entered. No column is added to `ProAppointment`. | D1-§4-15, D1-§4-16, D3-§8-01 |
| `ProCaseGoal` | **Versioned** plan goals: every revision is a new `(goalKey, version)` row (append-only). The goal wording is sealed. States: PROPOSED, ACTIVE, PAUSED, MET, PARTIALLY_MET, NOT_MET, ABANDONED, **UNKNOWN**, each with a reason code. The person's agreement (incl. DISAGREED and UNKNOWN) and their sealed comment are kept. A taxonomy subdomain code is optional. There is no score. | D1-§4-12, D1-§4-13, D1-§4-14, D3-M06 |
| `ProTask` | The **one** task table. A task can concern a case, an episode, a goal, an appointment, a `Referral` or a `SocialReferral`. Assignee: PROFESSIONAL, TEAM (`OrgUnit`), CITIZEN (the person of the case, mirrored through their own `ParcoursItem`, never copied: D9) or PARTNER (tracking only, grants nothing). Fields: human priority, due date, snooze, ISO recurrence (P1D / P2W / P1M), dependency, completion and completion-evidence reference, idempotency key. | D1-§6-07, D1-§4-18, D3-M06, D3-M10, D3-§7.2-01 |
| `ProCaseContact` | The intervention log: channel, purpose code, attendance (HELD, NO_SHOW, cancelled by either side), time, an **optional** duration (never covert time tracking), visibility class, and a sealed factual summary. Corrections are **addenda** (`correctionOfContactId` + reason code), and the table is append-only. A booking is not a contact. | D1-§4-15, D1-§4-16, D1-§4-24, D3-M12 |
| `ProCaseDocument` | An individual accompaniment document (report, plan, letter), kept separate from the aggregate `ImpactReports`. It holds the type code and the document state (ACTIVE, WITHDRAWN, ARCHIVED). Withdrawal is dated and coded and is distinct from deletion. | D1-§1-14, D1-§7-01, D1-§7-02, D1-§7-05, D1-§7-15 |
| `ProCaseDocumentVersion` | One version of a document. Lifecycle: DRAFT, IN_REVIEW, FINALISED, SHARED, SUPERSEDED. It records the template key and version, and `prefillProvenance` (field → source references, **never values**). **Body = `bodyStorageKey` into the ProtectedStore + `contentSha256`** (+ size and type). Uniqueness: one current final per document, one open draft per document. A trigger (`ada_document_version_freeze`) **freezes the content identity once finalised**, so an amendment is a new version. | D1-§4-26, D1-§5-08, D1-§7-04, D1-§7-06, D1-§7-07, D1-§7-11, D1-§7-15, D1-§7-16 |
| `AcknowledgementRequest` | A request for **acknowledgement** of one exact document version. It stores: the SHA-256 copied at request time; the intent (ACKNOWLEDGE_RECEIPT, CONFIRM_READ or AGREE_CONTENT); one row per signer (CITIZEN, REPRESENTATIVE, PROFESSIONAL or PARTNER, with signer order); required and achieved assurance (SESSION, SESSION_MFA or ASSISTED_IN_PERSON); the text version and language; and the **hash** of a one-time token (unique, single use, expiry). States: PENDING, ACKNOWLEDGED, DECLINED, EXPIRED, CANCELLED, each dated. The `evidenceLevel` CHECK admits only `NATIVE_ACKNOWLEDGEMENT` and `PAPER_RECORDED`, so **this is never recorded as a qualified or advanced electronic signature**, which would need a provider adapter and a separate decision (D1-§8-17). | D1-§8-01, D1-§8-04, D1-§8-05, D1-§8-07, D1-§8-08, D1-§8-11, D1-§8-12, D1-§8-13, D1-§8-14 |
| `AcknowledgementEvent` | Append-only lifecycle evidence: CREATED, VIEWED, DOWNLOADED, ACKNOWLEDGED, DECLINED, EXPIRED, CANCELLED, REMINDED. It records server UTC time, actor kind, the hash presented and the assurance. There is **no IP, no user agent, no device fingerprint**. | D1-§8-08, D1-§8-12 |
| `OutcomeObservation` | An append-only observation of one outcome dimension:<br>• Dimensions: NEED_GOAL, REFERRAL, SERVICE_DELIVERED, APPLICATION, OFFICIAL_RESPONSE, CITIZEN_REPORTED_RECEIPT, GOAL_ACHIEVEMENT, CLOSURE_REASON, CITIZEN_FEEDBACK.<br>• Value codes include `UNKNOWN` and `PREFER_NOT_TO_SAY`.<br>• Source: CITIZEN, PROFESSIONAL, OFFICIAL, PARTNER or SYSTEM, with an optional `sourceRef`.<br>• It also records the observation time and the definition version.<br>• Conflicting sources stay distinct rows, and a correction is a new row.<br>• It is kept apart from `ObservatoryQuarterSnapshot` and `DemandSignal*` (no aggregate and no publication path).<br>• A closed case, an appointment or silence is never written here as a resolved need. | D1-§9-01, D1-§9-03, D1-§9-05, D1-§9-06, D1-§9-08, D1-§9-09, D1-§9-11, D2-§6-03 |

## Boundaries: what is NOT stored here

- No note, goal, summary, explanation, report body, PDF or evidence file in clear. Short texts are `v2:` sealed in the row, on the same driver and the same Production lock as `ProCaseNote`: production is refused without the HDS attestation and `ADA_PROTECTED_RECORDS=main-db-certified`. Bodies and files go to the ProtectedStore (`lab`, `certified` or `certified-s3`; fail-closed in production). **Seal convention for the writers:**
  - case children: purpose `case-note`, context `case:<caseId>`;
  - request actions: purpose `case-note`, context `rdv-request:<appointmentId>`.
  The first writer must add these columns to `api/_services/key-rotation.js` (TEXT_COLUMNS, behind `caseworkSchemaInstalled`) in the same change.
- No public projection. `AppointmentAllocation` and member identities are never exposed publicly (D2-§2-06, D3-§7.9-01).
- No templates or libraries as rows (see above), and no risk score, productivity score or ranking column anywhere (D1-§4-07, D1-§9-15).
- No consent or legal-basis decision is inferred from an acknowledgement (D1-§8-04). No transfer of data by a referral selection: the transfer itself stays in `Referral` / `SocialReferral`.
- No IP addresses or device data in acknowledgement evidence.

## Widening (« widening, non-destructive »)

`ProCaseEvent_kind_check` (0022) is **dropped and re-added as a strict superset**. It keeps the 11 kinds and adds 10:
EPISODE_OPENED, EPISODE_STATUS, EPISODE_CLOSED, APPOINTMENT_LINKED, GOAL_VERSIONED, TASK, CONTACT_RECORDED, DOCUMENT_VERSION, ACKNOWLEDGEMENT and OUTCOME_OBSERVED.
Every existing row satisfies the new CHECK and no row is rewritten. `scripts/db-migrate-guard.mjs` `CHECK_MARKERS` now records it (token `'EPISODE_OPENED'`), so a schema-drift check sees the change.

`ProCase_status_check` and `ProCase_outcome_check` are deliberately **not** changed: the new lifecycle is on `ProCaseEpisode`. `ProAppointment.status` has no CHECK (free text), so new request states such as `clarification_requested` need no constraint change.

## Coverage in the existing privacy mechanisms (D1-§10-12)

| Mechanism | Coverage |
|---|---|
| Art. 15 export (A-14 contract, `tests/unit/a14-export-covers-account-tables.test.js`) | The two account-keyed tables have sections in `api/_services/export-account-sections.js`, behind `caseworkSchemaInstalled`:<br>• `serviceWaitlistEntries`: `ServiceWaitlistEntry.citizenUserId`.<br>• `acknowledgementRequests`: `AcknowledgementRequest.signerCitizenUserId`. This section never includes the token hash or staff ids.<br>The case children follow the existing `caseFollowUps` export and the human-review path of `ProCaseNote` (`dsr-review.js`). |
| Erasure / account deletion (`USER_PERSONAL_DATA_LINEAGE`) | `ServiceWaitlistEntry` is deleted with the account (CASCADE) and is listed in the lineage. `AcknowledgementRequest.signerCitizenUserId` is SET NULL: the evidence stays with the organisation's case without the account link, as with `ModerationDecision.subjectUserId`. |
| Retention / purge (`gdpr-purge`, `retention-policy.js`) | **Parent cascade.** Case children go with their `ProCase`: deleted with its dossier when the purge removes it, and kept while E11 keeps a followed copy. Appointment children go with their `ProAppointment`, and structure configuration with its `Structure`. **No independent duration is invented here.** A table-specific retention, for example closed waiting-list entries or old allocation records, needs an owner decision before a purge step is added (D1-§10-12: « no invented retention or purge without approved policy »). |
| Legal hold | A hold on a `ProCase` (privacy-console `HOLD_CATEGORIES`) protects its children, because they are only deleted through it. |
| Restricted processing (art. 18) | Case children are reached only through the case access predicate (`caseAccessSql` / `restrictedDossierSql`), so a restricted dossier hides them. The waiting-list writer must check `isRestricted(userId)` like `citizen-account.js` does. |
| Organisation closure (`org-closure.js`) | **Not yet covered, and a blocking task for the first writer.** The closure procedure keeps the `Structure` row (`is_pro_enabled = false`), so nothing cascades. In the same transaction it must also:<br>• erase the INTERNAL sealed texts of the new tables (as it does for `ProCaseNote`). `ProCaseContact` and `AppointmentRequestAction` are append-only, so this means a DELETE of the row and not an UPDATE; the code that decides between erasing the row and keeping it without text belongs to that writer.<br>• close live episodes and open tasks.<br>• cancel OPEN / OFFERED waiting-list entries.<br>• end `OrgUnitMember` assignments.<br>Until a writer exists, these tables stay empty, so a closure leaves nothing behind. |

## Consequences

- Existing code is unaffected. Production code never reads these tables, and the `(id, structureId)` unique indexes only add a short lock while they build on small tables.
- The rollback (`drizzle/rollback/0066_down.sql`) is idempotent. It **refuses while any row exists in a 0066 table, or while a `ProCaseEvent` uses a 0066 kind**, because those are records owed to persons and organisations. Otherwise it drops the 19 tables, the trigger function and the 4 indexes, restores the 11-kind CHECK and forgets its journal row.
- Writers still to build (phases B–D) extend the existing services: `rdv-team.js` / `rdv.js` (allocation record and resources under the lock), `rdv-requests.js` (actions), `pro-cases.js` (episodes instead of erasing reopen), `pro-notifications.js` (task and acknowledgement notices), `org-stats.js` / `observatory-metrics.js` (DEFINED_NOT_PUBLISHED indicators). The behaviour conflicts 1–7 of Phase A are fixed in that code, not in this schema.
- Native QA: a release carrying 0066 needs qa_migrate v34 (journal 67 entries, rollback `0066_down.sql`). Since 0067 (`docs/adr/R11-0067-recovery-support-rekey.md`), v34 covers both: journal 68 entries, rollbacks `0067_down.sql` then `0066_down.sql`.
