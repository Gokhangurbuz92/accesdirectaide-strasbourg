# ADR R11 — Phase B: case work core (intake, episodes, caseload, dossier, tasks, citizen side)

Date: 01/12/2026. Owner programme of 01/12/2026, directive 01 §3 (PRO-01), §4 (PRO-02), §6 (PRO-04), §10 (PRO-08); directive 03 §6, §7.1–7.2, §7.4,
§7.6, §8, M06, M10, M11, M12, M14. Audit rows fixed: AUD-006, AUD-007, AUD-009. Builds on `docs/adr/R11-0066-casework-allocation-schema.md` (no
schema change to the main database; migration 0066 untouched).

Status: built and tested in the LAB. `pro.case_management` stays **closed in Production** (capability unchanged: out of the AIPD, HDS required).

## 1. One case engine, one identity rule

- The case stays `ProCase` (one per dossier × organisation). Nothing parallel: `Cases.jsx` keeps the list and the case page; the new sections are added to them.
- **Case anchor.** An appointment with an authenticated person can now start a case even when the person has not shared a dossier. The intake creates, at
  most once per person × organisation (person-level advisory lock), a **content-free** `SharedDiagnostic` row with `subjectType = 'CASE_ANCHOR'`
  (empty `situation` / `results`, owned by the person's account, 400-day expiry like the HDS pointer rows of referrals). It carries the organisation's own
  case record and nothing of the person's data. Rules:
  - it is **never a grant**: `activeGrantExists` (dossier, files, consent, uploads, downloads) still refuses it; only the case record rule
    `caseRecordAccessSql` (share-access.js) admits it — grant OR anchor of that organisation, then the same restriction (art. 18), membership and
    assignment checks;
  - another organisation never sees it (each organisation gets its own anchor; no cross-structure identity, no merge by name or e-mail);
  - it follows the person: erasure (cascade), export (the case follows `caseFollowUps`), restriction; it is hidden from « Mes dossiers partagés »
    (`listOwnedShares`, Mon Espace count) and shown in « Mes accompagnements »;
  - an appointment without an account (account-free booking) **cannot** start a case (409 `NO_CITIZEN_ACCOUNT`): the person would have nothing to accept.
  - A booking alone creates nothing; only a professional's explicit intake does.
- When the organisation already has cases for that person (shared dossiers), one is reused; several → the professional chooses explicitly
  (`CASE_CHOICE_REQUIRED`). A case held by a colleague is not written into (`CASE_FOLLOWED_BY_COLLEAGUE`).

Alternative rejected: a new `grantedVia` value (schema change, and it would display an access the person never gave).

## 2. Intake and next step (PRO-01)

`api/_services/casework-intake.js`, panel on `AppointmentDetail.jsx`, link via `ProCaseAppointmentLink` (no column on `ProAppointment`; the other agent's
`rdv-*` files are untouched). One explicit next step:

| Next step | Episode | Result |
|---|---|---|
| INFORMATION_ONLY, ONE_OFF_INTERVENTION, REFERRAL, NO_FOLLOW_UP, CITIZEN_DECLINES | ONE_OFF, **closed at once** with a coded reason + `CLOSURE_REASON` / `SERVICE_DELIVERED` observations | one-off help never becomes an accompaniment |
| FOLLOW_UP_PROPOSED, ONGOING_ACCEPTED | FOLLOW_UP / ONGOING, status **PROPOSED** | ACTIVE only after the person accepts in Mon Espace |
| PENDING_EVALUATION | TRIAGE, ACTIVE | labelled « demande à examiner » |

The meeting is a `ProCaseContact` (channel, attendance, purpose, optional duration, factual summary → narrative store). Optional follow-up task and person
in charge (becomes the assignee only of an unassigned case). Idempotency: client key (`ProCaseEpisode_idempotency_key`), the INTAKE link per appointment
(a second intake on the same appointment is a replay), the person-level lock, and the « one live episode per kind » index.
What the proposal shares (closed codes) is shown to the person with the reason; the person's own documents are never shared by it.

## 3. Episodes, closure, reopening (AUD-007)

`api/_services/casework.js`. Lifecycle PROPOSED → ACTIVE ⇄ PAUSED → CLOSED. Closure = coded reason + one `GOAL_ACHIEVEMENT` observation per goal of the
episode; a goal without an answer is written **UNKNOWN** (silence is never success). `ProCase.status` follows its episodes (`syncCaseStatus`), and the
legacy « Clôturer » closes the live episodes the same way. Reopening = a **new** episode with `previousEpisodeId`; the legacy case reopening keeps the
outcome (OUTCOME event + observation) and copies the closing message into a CITIZEN note (same seal context) before clearing the ProCase mirror columns.
The person accepts / refuses (refusal closes that proposal only, reason CITIZEN_DECLINED) and may withdraw (CITIZEN_WITHDREW, source CITIZEN).

## 4. Caseload and case sections (PRO-02)

- `api/_services/casework-caseload.js`: views mine, to_assign (incl. cases whose holder left), team (administrators only — 403 otherwise, never a blanket
  access), waiting, follow_up, in_progress, suspended, closed; server-side filters (kind, assignee for admins, reference prefix), sort, pagination (≤ 50),
  counts per view. Columns are minimal (reference, first name + initial from the organisation's own appointment, codes, dates, counts). Saved views in
  `ProWorkspacePreference.savedViews` hold codes only (a typed name is refused). URLs carry codes only.
- `api/_services/casework-plan.js`: Synthèse (episodes, counts, M11 suggestions), Évaluation & plan (versioned goals, the person's agreement/comment, a
  concurrent revision is refused by `expectedVersion`), Rendez-vous & interventions (contacts with addenda — M12 — bookings counted apart, links to the
  agenda), Démarches & droits (catalogue `aide:` / `demarche:` ids with a **manual** status, official decision distinct; ADA never submits), Coordination
  (existing referrals, read-only links), Documents (`ProCaseDocument` list only), Tâches, Bilan & fin, Historique & accès (one timeline of codes and
  dates; grants). Notes keep `ProCaseNote` with **addenda** (`addendumOf`, an event naming the original) instead of edits; partner-scoped communication
  stays the referral messages (recipient-scoped, existing).

## 5. Tasks, stalled situations, desk, manager (PRO-04, M10, M14, AUD-006)

- `api/_services/casework-tasks.js`: one `ProTask` table; assignee professional / team / person / partner (tracking only); dependency (completion refused
  while the prerequisite is open), recurrence (the next occurrence created once), snooze, completion evidence reference, optimistic concurrency
  (`expectedUpdatedAt`), idempotency key. Visibility = assignee, team member, author, administrators, AND the case rule for a case task. Manager-only
  types: CASE_HANDOVER, CASE_REVIEW_ESCALATION, CHANGE_OF_PROFESSIONAL_REQUESTED (M14: never visible to the professional concerned).
- Stalled situations: unanswered proposal (> 14 days), active accompaniment with no contact and no dated next step (> 30 days), overdue task (> 7 days),
  waiting task (> 21 days); each says what / why / who is next / how long; escalation = one review task per case and week for the administrators.
  Nothing is closed by time. Due-task reminders (`sendDueTaskReminders`) are deduplicated by unread coalescing; run daily inside the existing `referral-timeouts` cron (`runCaseworkSweeps`, R11-H / AUD-022; no new cron entry), only while pro.case_management is open.
- Desk « Mon bureau du jour» (`desk`): counters of real lists, each a link; a closed source is `null` (« non évaluable »), never 0.
- **AUD-006**: a departure / suspension no longer transfers cases. The account loses access at once; each open case it held gets one CASE_HANDOVER task
  for the manager doing the departure; the case stays visible to administrators in « À attribuer » (holder inactive); the member's open tasks go back
  to the queue. Reassignment is explicit; the named contact (référent) is never changed without the person's agreement (the existing referent flow,
  now also available on anchor cases).
- Organisation closure (`org-closure.js closeCasework`, in the closure transaction): INTERNAL contacts deleted (append-only ⇒ DELETE; a row a CITIZEN
  correction points at is kept and counted), non-citizen task details erased, open tasks cancelled, live episodes closed ORGANISATION_CLOSED (+ observation),
  saved views erased; deployed, the INTERNAL narratives at the HDS service are erased **first** (system ticket); if the service does not answer, the
  closure is not executed (503).

## 6. HDS boundary (binding design input: HDS matrix row 12, secrecy matrix)

`api/_services/casework-narrative.js` decides where every narrative (meeting / contact summaries, goal wordings, citizen comments, task details, notes,
closing messages) lives:

| Mode | When | Narrative |
|---|---|---|
| `sealed-row` | LAB (not deployed) | sealed `v2:` in the 0066 `…Sealed` columns (purpose `case-note`, context `case:<id>`) — the legacy pattern, synthetic data only |
| `hds` | deployed AND `HDS_MODULES['pro.case_management'] = 'ported'` AND gateway ready | **never on Vercel / Neon**: every text is refused (422 `NARRATIVE_AT_HDS`); the server returns a `narrativeRef`; the browser stores the text at the HDS service |
| `refused` | deployed otherwise | nothing narrative is read or written (503) |

- The **capability gate of `pro.case_management` is unchanged** (out of the AIPD, HDS attestation, NOT_ESSMS waiver; it stays closed in Production). It
  is deliberately NOT added to `HDS_PAYLOAD_CAPABILITIES` (that would have changed its opening rule). `HDS_MODULES['pro.case_management'] = 'ported'` is
  read by `casework-narrative.js` and by the two ticket handlers: deployed, even where an owner opens the capability, every narrative is refused unless the
  module is ported AND the HDS gateway is ready (« hds » mode). The workflow (codes, dates, ids) may then run on the main application.
- HDS service module `services/hds/src/casework.js`, migration `services/hds/migrations/0003_hds_r11_casework.sql` (+ rollback): table
  `hds.case_narrative` (structure, case, person, ref, visibility INTERNAL | CITIZEN, author type + hashed ref, body server-sealed per record with AAD
  case + ref, sha256), **append-only** (same text = replay, another text = 409).
- Tickets bound to ONE case: `/api/pro/hds-ticket?cap=pro.case_management&case=…` checks the case record rule and signs `obj = procase:<case>:<structure>:<person>`;
  `/api/citizen/hds-ticket?cap=pro.case_management&case=…` checks ownership and signs `procasecit:<case>:<structure>:<person>`. The service checks the
  binding against the ticket's type, structure and subject; a person reads only CITIZEN records and writes only `goalc:` comments.
  `GET/POST /v1/casework/narratives`; system `POST /v1/internal/casework-erase` (organisation closure: INTERNAL; a case: ALL). Person erasure
  (`eraseSubject`, tombstone re-apply) and export (`/v1/vault/export` → `casework`) cover the table.
- `ProCaseGoal.labelSealed` is NOT NULL: in `hds` mode it holds a sealed **sentinel** (`casework-narrative.js HDS_SENTINEL`), never a wording.
- Browser: `src/lib/caseworkNarrative.js` (`postWithNarrative`, `listNarratives`) over `src/lib/hdsClient.js` (new `caseId` option).
- Not ported (stated): AI on case text (none exists; AUD-011 guard test), report bodies (phase C), document bytes (vault / shared dossier, already HDS).

## 7. Citizen counterpart

`/compte/accompagnements` (`api/_handlers/citizen/accompaniments.js`, `casework-citizen.js`): proposals with scope, contact and what is shared and why;
accept / refuse (no adverse effect, said and enforced); withdraw; goals with status and the person's agreement / comment (new goal version); tasks assigned
to the person (done / not yet); confirmations / contradictions (CITIZEN observations beside the professional's); request another professional (M14,
confidential admin task, once while open). Never: internal notes, internal contacts, staff e-mails, other organisations' cases. Inbox items
ACCOMPANIMENT_PROPOSAL / ACCOMPANIMENT_TASK (kind + link only). An assisted session is refused (no assist area covers the route).

## 8. Privacy mechanisms

- Key rotation: `ProTask.detailSealed` re-wrapped; `ProCaseContact.summarySealed`, `ProCaseGoal.labelSealed/citizenCommentSealed` are append-only — their
  rows under a previous key are counted and their re-wrap fails **on purpose**, so the status never says « safe to retire ». **Owner decision needed**:
  a reviewed re-keying procedure for append-only ledgers (e.g. a session-flagged trigger exception in a future migration). In `hds` mode these columns hold
  no narrative.
- Notifications: new in-app-only catalogue types, never a name, goal or note.
- Retention / purge: no new duration (cases are kept by E11 while followed). Export art. 15: the case children follow `caseFollowUps`; HDS texts via the
  HDS export.

## 9. Tests

- `tests/integration/r11b-casework-db.test.js` (11): directive 01 §13 scenarios 1–3 on real PostgreSQL through the handlers.
- `tests/integration/r11b-hds-casework-db.test.js` (6): the HDS service end to end (bindings, append-only, encryption at rest, logs, erase, export) and the
  deployed main application (refused / hds modes: narrative never written to Neon; the case ticket).
- `tests/unit/r11b-casework.test.js` (12).
- Obsolete expectations changed (each with its reason in the test): `pkg4-cases-referrals-db` and `vis-referral-gaps-db` departure (AUD-006: no
  transfer, `movedCases` 0 + `handoverTasks`); `g14-hds-service-db` / `g14-r4-hds-sharing-db` HDS migration lists (0003 added); `g14-hds-ticket-gateway`
  HDS_MODULES map and `g14-r4-hds-sharing` PRO_TICKET_CAPS (+ pro.case_management); `r45-capability-minimisation-db` Mon Espace parts (+ accompaniments);
  `m2-redirect-referent` import line of dossier-referent.js (record rule; the module still never reads the référent tables from share-access);
  `pkg11-e08-org-closure` DELETE list (+ ProCaseContact INTERNAL, ProWorkspacePreference); `r43-surface-gating` / `r4-account-screens-follow-surface`
  (citizen/accompaniments outside the narrow accounts scope, like orientations); `pkg1-read-path-coverage` (three reviewed readers).
- The code runs before 0066 is applied (Production): every 0066 read of `pro-cases.js` is behind `caseworkSchemaInstalled`; without 0066 a departure
  transfers nothing and creates no task (cases stay visible to administrators in « Tous »).

## 10. Open items

- D1-§3-06 encounter without a digital booking (assisted access): not built (needs the approved assisted path for a walk-in, M02).
- D2-§1 occupational profiles / workspace composition, OrgUnit team queues for tasks (TEAM assignee is supported; no UI to manage units yet).
- Due-task reminder cron wiring; T-HDS-4/5/6 tests of the secrecy matrix remain as listed there.
- Real-browser E2E (Playwright) of the new screens; human RGAA / FALC review of the citizen wording.
- HDS deployment of migration 0003 and the CSP `connect-src` for the HDS origin belong to the opening commit (owner).
