# ADR R11-X — Cross-cutting mechanisms: carers and representatives, walk-in reception, collective actions, synthesis meetings, supervision, resource centre, directory, incident continuity

Date: 01/12/2026. Owner programme of 01/12/2026, directive 03 (`D3`) M01, M02, M03, M13 (product side), §7.5, §7.6, §7.8, §7.9, §18 and the §22
journeys that touch them. Builds on `R11-casework-core.md`, `R11-reports-and-acknowledgement.md`, `R11-pro-workspace-and-org-templates.md` and the
existing household (C03), guardians (C05), trusted persons (C23), legal protection (G14-R3G, `citizen.legal_protection`), assisted mode
(`citizen.assisted_mode`) and X04 events (`community.events`). Binding input: `LEGAL_READINESS_2026-12-01/PROFESSIONAL_SECRECY_AND_DATA_SHARING_MATRIX.md`
(family relationship ≠ legal representation; sharing across legal entities needs the person's prior, specific agreement; L121-6-2 / L226-2-2 are not
platform flows).

Status: built and tested in the LAB. **No new Neon migration.** Production behaviour is unchanged: every new processing is behind a closed capability.

## 1. Requirement map

| Requirement id | Built | Where |
|---|---|---|
| D3-M01, D3-§18-01 | « Mes proches et mes représentants » (citizen) + scoped professional view | §2 — `api/_services/relations.js`, `/compte/proches`, `GET /api/pro/relations`, case summary panel |
| D3-M02 | walk-in reception: anonymous aggregate or identified with the person's own code | §3 — `api/_services/reception.js`, `/pro/accueil`, `/compte/code-passage` |
| D3-M03 | collective actions on the X04 event tables | §4 — `api/_services/collective-actions.js`, `/pro/actions-collectives` |
| D3-§7.5-01, D3-§7.6-01 | synthesis meetings, supervision requests | §5 — `api/_services/case-review.js`, `/pro/reunions` |
| D3-§7.8-01, D3-§7.9-01 | resource centre, directory of verified services | §6 — `api/_services/pro-resources.js`, `/pro/ressources`, `/pro/annuaire` |
| D3-M13 (product side) | truthful degraded states, bounded read retry, no insecure offline storage | §7 — `src/lib/degradedState.js`, `src/components/DegradedNotice.jsx` |

## 1b. Gating

| Capability | New? | Routes | AIPD / HDS | Production |
|---|---|---|---|---|
| `citizen.relations` | new | `citizen/relations`; `pro/relations` (+ `pro.case_management`) | outside the AIPD (line to sign), no HDS | closed |
| `pro.reception` | new | `pro/reception` (+ `pro.account`), `citizen/reception-code` (+ `citizen.account`); the identified visit also needs `pro.case_management` (checked in the service) | outside the AIPD (line to sign), no HDS | closed |
| `pro.collective_actions` | new | `pro/collective` (+ `pro.account`, `community.events`) | outside the AIPD (line to sign), no HDS | closed |
| `pro.resource_centre` | new | `pro/resources` (+ `pro.account`) | no personal data; closed only so that Production does not change until the owner opens it | closed |
| `pro.case_management` | existing, unchanged | `pro/case-review` | unchanged (HDS for an ESSMS) | closed |

All four new capabilities are in `api/_utils/capabilities.js` with their route gates; `GET /api/pro/me` reports four new modules (`reception`,
`collective`, `caseReview`, `resources`), all `false` under the narrow « pro » opening. The LAB (enforcement off) runs everything.
Assisted sessions are refused on `citizen/relations` and `citizen/reception-code` (no assist area covers them; both writes also refuse an assisted
session in the service).

## 2. M01 / §18 — carers and representatives

**Decision.** No parallel system: `relations.js` READS the five existing mechanisms (each only while ITS capability is open; a closed one is
`sources[x] = false` « non disponible ici », never an empty list) and normalises every link to one shape: `ref`, `source`, `direction` (mine / granted /
received), `identity` (ACCOUNT / NO_ACCOUNT), `authority` (NONE / CLAIMED / DECLARED / VERIFIED / SUSPENDED / EXPIRED / ENDED), purpose-specific
`purposes` (the existing scopes / areas), `expiresAt`, `state`, `manage` (the existing screen where it is revoked) and `held`.

Rules:
- **Distinct identities.** Each relation stays its own row of its own source; nothing is merged or inferred from a family tie. A household entry
  (relation + age band) has no account and no access.
- **Verified authority only for representation.** Only a VERIFIED, unexpired, uncontested legal-protection link is « représentation vérifiée ». A trusted
  person whose role claims a legal title (TUTEUR / CURATEUR / REPRESENTANT) without a verified measure of that very account is **held**
  (`AUTHORITY_CLAIM_UNVERIFIED`): read-only scopes only.
- **Conflicts held with a human step, never resolved by the platform** (`detectHolds`): `CONFLICTING_AUTHORITY` (two live representations of different
  people over a common area / scope, one verified → administrator review), `CONTESTED`, `EXPIRED` (measure or delegation), `AWAITING_VERIFICATION`,
  `SEPARATED_PARENTS_PENDING` (two guardians while minors' accounts are closed — each verified outside the platform). R12 / B12
  (`docs/adr/R12-minors-b12.md` §4): the guardian holds now come from `guardianship.js minorHolds` (each holder verified independently; a sole
  authority next to another link, or a contest, is `AUTHORITY_CONFLICT` / `CONTESTED`), and a guardian link is « vérifié » only when effective.
- **Independent revocation and expiry** stay with each mechanism (delegation end, mandate renounce / contest / admin end, assisted session end, guardian
  revoke); the view links to them; a disclosure withdrawal touches nothing else (integration-tested).
- **Protected communications.** The person's own choice, consent-ledger purpose `RELATIONS_PROTECTED_COMMS` (append-only). Effect: a structure that
  follows her sees « contactez la personne uniquement par son propre compte, jamais par ses proches » on the case.
- **Disclosure to a structure** (secrecy matrix §2.3: prior, specific, per structure, withdrawable): a VERIFIED, non-held representation is made known to
  ONE structure that follows the person (a case of hers exists there) only with her agreement — ledger purpose
  `RELATION_DISCLOSURE:<structureId>:<mandateId>`. Only the protected person decides (the representative gets 404). A held link cannot be disclosed
  (409 `RELATION_ON_HOLD`); a previously disclosed link that becomes held disappears from the professional view, replaced by `hold: true`
  (« n'agissez qu'avec la personne elle-même »).
- **Professional scoped view** (`GET /api/pro/relations?caseId=`): only for a case the member may open (`caseRecordAccessSql`); returns the
  protected-communications flag and the disclosed verified representations (measure, mode, areas, scopes, validity, verification date, MJPM service name)
  — never the representative's e-mail, a household member, a guardian, a trusted person or an assisted session. Every view writes an AuditLog row
  `RELATIONS_VIEWED_BY_STRUCTURE` that the person sees in her view.
- **No access to other members' confidential information.** The view is built from the caller's own links only; a relative, a carer or the representative
  calling it sees nothing of the person (integration-tested). Minors' own accounts stay closed (`citizen.minor_accounts` never opens).

Storage: no table. Ledger rows (`ConsentLog`, append-only) and AuditLog rows only.

## 3. M02 — walk-in reception and permanences

**Decision.** Two ways, never a third:
- **Anonymous aggregate (default).** A count per structure × Paris day × optional unit × channel (RECEPTION_DESK, PERMANENCE, OUTREACH) × closed purpose
  (INFORMATION, ORIENTATION, ADMIN_HELP, DIGITAL_HELP, RIGHTS_ACCESS, DOCUMENT_HELP, LISTENING, OTHER), kept in
  `Structure.settings_json.receptionCounts` (written under a `FOR UPDATE` lock of the structure row). No row per visit, no identity, no free text, no
  time of day. Corrections count down with a closed reason (never below zero, journaled). Days older than 400 are dropped on write. Back-dating ≤ 31 days.
- **Identified — the person's choice.** Only when she HAS an account and agrees: from her own session (adult, never assisted) she issues a one-time
  « code de passage » (`AuthToken` type `RECEPTION_LINK`, 8 characters without confusables, 15 minutes, single use, only its SHA-256 stored; a new code
  cancels the previous one) FOR the structure she chooses on that screen (from the structures she already deals with, or by name). The structure id is
  part of the hashed input (R11-H AUD-124, no new column): the code only matches at that structure. The professional enters it: the visit becomes a content-free `ProCaseContact` (IN_PERSON, `WALK_IN_<PURPOSE>`, no summary,
  no appointment) on her case at this structure (the casework intake rule: the organisation's anchor, else her one shared dossier, else a new
  content-free anchor) and a ONE_OFF episode closed at once (`ONE_OFF_DONE` + `SERVICE_DELIVERED` observations: a walk-in never becomes an
  accompaniment by itself). A wrong, used or expired code — or a code entered by another organisation than the one she chose, even FIRST — gives the same
  404 (no oracle) and does not spend it; attempts are
  rate-limited per member. Restricted processing and a case held by a colleague are refused (count anonymously instead). Needs `pro.case_management`.
- **No forced account**: no account is ever created, required or completed afterwards; no name is typed. **Online booking rule kept**: nothing creates,
  blocks or consumes a slot.
- **Indicators**: `receptionIndicators` feeds the structure CSV (`reportCsv`: `accueil_passages_total / _anonymes / _identifies`) and the impact report
  JSON (`walkIn`); `null` (« not measured », never 0) while `pro.reception` is closed. An identified visit is counted once, in the same aggregate.

## 4. M03 — collective actions

**Decision.** A structure-run collective activity is built on the X04 event tables (migration 0053: `AcademyItem` kind `EVENT` + `EventRegistration`).
It needs **no schema change**. Code:
- `api/_services/collective-actions.js` (every rule);
- `api/_handlers/pro/collective.js` (route `pro/collective`);
- `src/pages/pro/CollectiveActions.jsx` (`/pro/actions-collectives`, i18n namespace `collective`, six languages).

**Storage mapping.**

| Need | Where |
|---|---|
| one session (programme text, schedule, place, capacity, accessibility features / note) | one `AcademyItem` EVENT, written through the X04 editorial workflow (`academyEditorial().save/submit/cancel`) |
| organiser | `organizerName` = the structure's name, forced by the server (a name sent by the browser is ignored) |
| author | `createdBy` / `updatedBy` / `submittedBy` = `pro:<proUserId>` (the admin side writes an e-mail address, so the two never mix) |
| link to the structure, programme code (BUDGET, LANGUAGE, EMPLOYMENT, RIGHTS, DIGITAL_INCLUSION, ADMIN_SUPPORT_GROUP, INCLUSION, OTHER), optional series label, registration mode (`ONLINE` / `ON_SITE_ONLY`), responsible members (1–6 active members of the structure), attendance | `Structure.settings_json.collectiveActions[<itemId>]` (codes and ids only; written by one atomic `jsonb_set`; attendance written under a `FOR UPDATE` lock of the structure row) |
| attendance | **counts only**: `{ registeredAttended, noShow, walkIn, recordedAt, recordedByProUserId }`. A body carrying names / participants is refused (`COUNTS_ONLY`). The registered counts are bounded by the current registrations. |
| registration, capacity, accessibility need of a participant | the existing `community.events` citizen registration (adult account, row lock on the event, closed list of needs with separate consent) |

**Rules.**
- *Publication.* An `ONLINE` session is a draft. The structure submits it (draft → review) only when no approval problem is left. **Approval and publication stay the ADA administrator's MFA step** (`admin/events`), which re-checks the content. A structure never publishes anything itself.
- *On-site-only sessions.* An `ON_SITE_ONLY` session is never submitted (`ON_SITE_ONLY_NOT_PUBLISHED`). It stays internal (an `AcademyItem` draft) and carries only the attendance counts. It may be recorded after it took place.
- *Withdrawal and cancellation.*
  - The structure may delete its own unpublished draft or review item (no registration can exist).
  - It **cancels its own published session through the existing X04 cancel**: registration stops, and the registered persons get `EVENT_CANCELLED` in their notification centre. Cancelling removes public content and never adds unverified content, so no admin task is needed.
  - A published session is not editable (`PUBLISHED_ITEM_NOT_EDITABLE`, X04).
- *Access.*
  - Reading: every active member of the structure.
  - Changes: the structure's administrator or a responsible member of that session. A plain member gets 403 `NOT_RESPONSIBLE`.
  - Another structure, an ADA editorial event and an unknown id all answer **404**.
- *Identities.*
  - The structure sees only counts: places, registered, remaining, accessibility needs per code, attendance. It never sees a participant's id, name or e-mail.
  - Responsible staff are shown by a label (display name's first word + initial, or « Membre xxxx »), never an e-mail.
- *Report.*
  - The period covers sessions whose start falls in it (default −90 / +90 days, at most 2 years).
  - Counts: planned, held and upcoming sessions; cancelled and on-site-only sessions are counted apart.
  - Online places and registrations give the **fill rate as numerator / denominator**.
  - Attendance rate = registered present / (registered present + registered absent), over **sessions with recorded attendance only**. Sessions without attendance are counted as « non renseigné », never as 0.
  - Accessibility needs are reported per code, with the share whose arrangement the session announced. The report says this does not prove the need was met.
  - The figures are also given per programme.
  - **CSV export**: cells 1–4 are masked as `<5`. A rate is published only when its numerator and denominator are both ≥ 5. Cells go through `csvCell`. Every export is journaled.
- *Journal.* Every write goes to AuditLog through `logProAudit`: `COLLECTIVE_ACTION_CREATED|UPDATED|SUBMITTED|DELETED|CANCELLED`, `COLLECTIVE_ATTENDANCE_RECORDED` (a correction is flagged), `COLLECTIVE_REPORT_EXPORTED`. The X04 steps also write their own `ACADEMY_*` rows.
- *Fail-closed.*
  - Without 0053, every call answers 503 `ACADEMY_NOT_AVAILABLE` and nothing is read.
  - The handler answers an unexpected failure with 503 `SERVICE_UNAVAILABLE`, never a fake success.
  - The page uses `DegradedNotice` and `classifyFailure` / `retryRead`. A failed write says « rien n'a été enregistré », and nothing is stored in the browser.

**Gating.** The route needs `pro.account` + `pro.collective_actions` (new, outside the AIPD, closed in Production and Preview) + `community.events` (X04, closed).

**Tests.**
- `tests/unit/r11x-collective.test.js` (7): metadata, on-site rules, counts-only attendance, report maths and denominators, export masking, staff labels, period bounds, closed schema → 503.
- `tests/integration/r11x-collective-db.test.js` (7, real PostgreSQL):
  - create → submit → ADA approval → published;
  - a plain member gets 403;
  - **10 parallel registrations for 5 places → exactly 5**, and 2 parallel registrations for 1 freed place → exactly 1;
  - no participant id or e-mail appears in any answer;
  - attendance bounds and a journaled correction;
  - report denominators and the masked CSV;
  - cross-tenant: structure B gets 404 on get / update / submit / delete / cancel / attendance, has an empty list and report, and no row of A changes; an ADA event is 404 for A;
  - delete versus cancel.

**Open items.**
1. **Waiting list — not built.** *(R12: built with migration 0068 — `docs/adr/R12-x04-b17.md` § 2–3.)* The `EventRegistration_status_check` allows only `REGISTERED` and `CANCELLED`. Proposed migration (additive, reversible):
   - `ALTER TABLE "EventRegistration" ADD COLUMN "waitlistedAt" timestamp(3), ADD COLUMN "offerExpiresAt" timestamp(3);`
   - status CHECK re-added as a superset: `('REGISTERED','CANCELLED','WAITLISTED','OFFERED','EXPIRED')`, plus `("status" IN ('WAITLISTED','OFFERED')) = ("waitlistedAt" IS NOT NULL)` and `("status" = 'OFFERED') = ("offerExpiresAt" IS NOT NULL)`;
   - need-state CHECK widened so that a WAITLISTED or OFFERED row may keep its need;
   - index `EventRegistration_waitlist_idx ON ("itemId", "waitlistedAt") WHERE status = 'WAITLISTED'`.

   Behaviour: opt-in at registration when the event is full. When a place frees up, the oldest WAITLISTED person is offered it, under the same event row lock, for 24–48 h (in-app notice, kind + link only). The offer expires lazily, and a place is never promised before it is reserved.

   Rollback: delete the WAITLISTED / OFFERED / EXPIRED rows, restore the previous CHECKs, drop the index and the columns.

   Export art. 15 (`eventRegistrationsExportSql`) and the purge must follow.
2. The X04 admin editorial list also shows structures' internal on-site-only drafts (status `draft`). Filtering `createdBy LIKE 'pro:%'` drafts out of `admin/events` is an additive change to `academy-events.js` that was not made. *(R12: fixed — `academyEditorial({ scope: 'ada' })`, `docs/adr/R12-x04-b17.md` § 2.)*
3. AIPD line for `pro.collective_actions`. Attendance is kept as counts with no retention limit (it follows the structure). The retention of the `settings_json` entries of past sessions needs an owner decision (proposal: 3 years).
4. Real-browser E2E / axe of `/pro/actions-collectives`. Approval-problem codes are shown as codes, not translated sentences. A multi-session programme is modelled as separate sessions sharing a series label (no series object).

## 5. §7.5 synthesis meetings and §7.6 supervision

**Decision.** Case review meetings and supervision requests are case work: they run under the existing, closed capability `pro.case_management`. The
route is `pro/case-review`. The rules live in `api/_services/case-review.js` and the handler in `api/_handlers/pro/case-review.js`. The screen is
`/pro/reunions` (`src/pages/pro/CaseReview.jsx`), translated in the namespace `casereview` (six languages). **No schema change.**

### Storage mapping (0066 tables only)

| Concept | Where |
|---|---|
| Meeting | `ProTask` `SYNTHESIS_MEETING`: `caseId` (case meeting) or `assigneeKind TEAM` + `assigneeOrgUnitId` (team meeting); author = organiser; `dueAt` = date; purpose in `completionEvidenceRef` = `purpose:<CODE>` (underscores written `-`, as the CHECK requires) |
| Participant | `ProTask` `SYNTHESIS_PARTICIPATION`, one per participant, `caseId` NULL, `dependsOnTaskId` = the meeting |
| Preparation pack, question, decisions | the meeting's `detailSealed`, sealed JSON under its **own** context `meeting:<taskId>` (purpose `case-note`); it never opens with a case context |
| Actions | ordinary `ProTask`s (FOLLOW_UP, CALL_BACK…) on the case, `dependsOnTaskId` = the meeting |
| Approved summary | a case document of the existing report editor (`createDocument`, trame `revue_periodique` or `note_coordination`, audience INTERNAL, idempotency key `mtg-<meetingId>`); review and finalisation stay in the editor; the meeting shows DRAFT / IN_REVIEW / APPROVED / FINALISED from the version |
| Supervision request | `ProTask` `SUPERVISION_REQUEST`, `caseId` NULL, assignee = supervisor, author = requester; excerpt + question + advice sealed under `supervision:<taskId>` |
| Traces | `ProAuditLog` (structure journal: created, pack prepared / viewed, closed, cancelled, summary started, supervision requested / viewed / answered / withdrawn — codes and counts only); `ProCaseEvent` kind `TASK` on the case (`SYNTHESIS_MEETING`, `MEETING_HELD`, `MEETING_PACK_VIEWED`, `SUPERVISION_REQUEST`, `SUPERVISION_VIEWED`) |

The three task types are **not** in `TASK_TYPES`, so `createTask` refuses them. `updateTask` refuses them too (409 `MANAGED_BY_CASE_REVIEW`): a
participation or a request must never be reassigned, because its assignee decides who reads the pack. `key-rotation.js` re-wraps `ProTask.detailSealed`
under `meeting:` / `supervision:` for these types (one-line change).

### Rules

- **Minimised snapshot.** The server builds the pack from refs chosen one by one by the author, among items the author may open now (`openCaseRecord`).
  An allow-list applies per kind:
  - goal: wording, status, due date;
  - task: type, status, due date;
  - contact: date, channel, purpose code, attendance;
  - démarche: catalogue ref, dimension, value;
  - episode: kind, status, dates;
  - final document: a reference only.

  Each item keeps its source ref and time. An INTERNAL contact summary is included only as the explicit `contact_summary` item. Never included: a
  `ProCaseNote`, a document body or vault file, a sealed column, a hash or an author. An unknown or foreign ref refuses the whole request (422
  `INVALID_ITEM`). At most 40 items; the question has at most 1 000 characters.
- **Participants.** A participant is an active PRO or STRUCTURE_ADMIN of the **same** structure who either may open the case now or is a current member
  of the team unit. A job title or confirmed `ProUserFunction` alone never qualifies (AUD-122, 01/12/2026, owner rule « a function never grants case
  access »): such a member is refused `NO_LEGITIMATE_ROLE`.
  - One ineligible participant refuses the whole request (422 `PARTICIPANT_NOT_ELIGIBLE`); nothing is written.
  - A member of another structure is answered like an unknown id (`NOT_A_MEMBER`).
  - Member labels are display names or a neutral handle, never an e-mail address.
- **Reading.** The pack is read only by the organiser and the participants. A participant never gains the case: the case page, sections, documents and
  task routes keep `caseRecordAccessSql` / `taskVisibleSql` unchanged (integration-tested).
- **Actions never widen access.** On a case meeting the assignee must already open the case (422 `ASSIGNEE_CANNOT_OPEN_CASE`). Closing marks the
  meeting and the participations DONE.
- **Supervision.**
  - The requester must open the case.
  - The supervisor is an active member of the same structure who is one of:
    - STRUCTURE_ADMIN;
    - a unit MANAGER or COORDINATOR now (organisational authority recorded by the structure).

    A confirmed `encadrement.*` or `resp.gestion_equipe` function alone never qualifies (AUD-122, lead decision 01/12/2026: « a function never grants
    case access » applies to the excerpt as well); such a member is refused `NOT_A_SUPERVISOR` (422 `SUPERVISOR_NOT_ELIGIBLE`).
  - Only the requester and the supervisor read the excerpt. An administrator who is not the supervisor gets 404: « l'autorité hiérarchique n'est pas un
    accès ». The ordinary task list shows such an administrator only the codes, never the excerpt.
  - The supervisor answers with advice (sealed) and closes the request; the requester may withdraw it.
- **Storage boundary (M13).** Packs, questions, decisions and advice exist only in the LAB narrative mode `sealed-row`. Deployed (`hds` or `refused`),
  they are refused with 503 `PACK_STORE_UNAVAILABLE` and a truthful message, and nothing is written. The codes-only meeting still works: date, purpose,
  participants and actions without text. A thrown database error answers 503, never a fake success. The screen uses `DegradedNotice` and keeps nothing in
  the browser.

### Gating

`pro.case_management` is unchanged and closed in Production, so Production behaviour does not change. No new capability.

### Tests

- `tests/unit/r11x-case-review.test.js` (11):
  - closed item list;
  - allow-list minimisation (no sealed column, body, hash or author);
  - eligibility rules;
  - purpose encoding against the CHECK;
  - plain text;
  - pack sealing under its own context;
  - task types refused by the generic routes;
  - rotation context;
  - no browser storage.
- `tests/integration/r11x-case-review-db.test.js` (8, real PostgreSQL):
  - candidates without e-mail;
  - cross-tenant and illegitimate participants refused with nothing written;
  - idempotent creation;
  - a participant without case access reads the pack, gets 404 on the case and sections, and an empty document list;
  - reassignment refused;
  - the note canary and the INTERNAL summary canary are absent unless the summary is selected;
  - actions refused to people who cannot open the case;
  - decisions sealed;
  - the summary goes through the editor, review and approval to FINALISED;
  - team meeting without case items or document;
  - supervision: eligibility, admin 404, no case access, answer, audit;
  - deployed packs refused while codes work;
  - database failure gives 503.
- Re-run and green:
  - `r11b-casework` (unit 12, integration 21);
  - `r11-migration-0067`, `r45-key-rotation-gaps`, `pkg5-key-rotation` (19).

### Open items

1. A meeting-bound or supervision-bound HDS ticket, so that packs can exist deployed. Today they are refused there.
2. Real-browser E2E and axe for `/pro/reunions`, plus a human RGAA review.
3. Done in the integration of this slice: the case summary carries « Préparer une réunion de synthèse ou demander une supervision » (`/pro/reunions?caseId=`, `CaseRelationsPanel`). The desk quick action is not added.
4. No cron: a meeting date passing changes nothing.
5. Participants receive no notification yet: in-app only would need a catalogue type.

## 6. §7.8 resource centre and §7.9 directory

Service `api/_services/pro-resources.js`, route `GET /api/pro/resources` (`api/_handlers/pro/resources.js`), screens `/pro/ressources`
(`src/pages/pro/Resources.jsx`) and `/pro/annuaire` (`src/pages/pro/Directory.jsx`), namespace `proresources` (six languages).
**Read only**: no table, no migration, no stored row, nothing generated.

### Sources reused (no new content)

| Kind | Existing source (bundled `data/**`) | Version | Verification date |
|---|---|---|---|
| LEGISLATION | `data/rules/legal-articles.index.v1.json` (DILA LEGI open data, Légifrance URLs, Licence Ouverte 2.0) | latest « en vigueur depuis » (`dateDebut`) of the cited articles | the LEGI snapshot date (`referenceDate`) |
| GUIDANCE | `data/reference/rights-public-view.v1.json` `aidFiches` (official Service-Public fiches cited by the public rights view) | the fiche's own `modifiedAt` | `readAt` (the date ADA last read it) |
| TEMPLATE | `data/reference/trames/index.v1.json` + each trame file (`api/_services/trames.js` registry) | trame `version` | `reviewedAt` of an APPROVED ADA editorial review |

`sources/manifest.json` is not used at runtime: it is not part of the serverless bundle (`vercel.json includeFiles` covers `data/**` only).

### Rules

- An item is `verified` only when **both** hold:
  - it has a date;
  - it has an official URL (legifrance.gouv.fr / service-public) **or** an APPROVED ADA editorial review.
- Otherwise `verifiedAt: null` and the screen says « date de vérification inconnue — non présentée comme vérifiée ».
- A fiche absent or redirected at the last read is marked « à revérifier ». A legal reference that resolves to no official article is listed without
  a link (« non rattachée »).
- The sector draft `projet_grille_autonomie` (`DRAFT_AWAITING_EXPERT`) is listed as **not usable**: no link, not verified. A trame is usable only if
  both the index **and** its own file say APPROVED.
- Generated content is never presented as verified: any item whose provenance is a model (`isGenerated`) is dropped.
- Templates link to `/pro/dossiers/trames` (the structure's activation page). Trames are « trame de travail ADA, ni formulaire officiel ».
- No legal reading: no rule is derived from the texts.

### Directory

- Lists structures passing `visibleSql('structure', { mode: 'strict' })`: verified, current, source established, no hold, published. This holds even
  in a LAB content mode.
- Fields are organisational only:
  - name, type, summary, address;
  - phone, website, opening hours;
  - services, audiences, domains;
  - step-free access, verification date, official source.
- **Never** a `ProUser` name, e-mail or id, an agenda or a schedule. The organisation e-mail is returned as `null` when it is the login of a member
  (integration-tested).
- Server-side filters: name/description (2+ characters), commune or postcode, domain code (regex-checked). Pages of 20. The query text is stripped of
  control characters and `<` `>`, and always bound as a parameter.
- Collaboration = links to the existing paths: `/pro/orientations` (consent-controlled referral), `/pro/orientations-sociales` (closed codes),
  `/pro/selections`. Browsing or choosing sends nothing.

### Degraded states (M13)

- An unreadable reference file or a database failure answers **503 `SERVICE_UNAVAILABLE`**, never an empty list.
- The screens use `retryRead` and `DegradedNotice` (retry, link to the status page, procedure alternative).
- A closed capability shows « pas encore ouvert ».
- Nothing is kept in browser storage (unit-scanned).

### Gating

Capability `pro.resource_centre`:

- outside the AIPD;
- no personal data;
- `requiresHds: false`;
- route gate `pro.account` + `pro.resource_centre`.

It is closed in Production and Preview, so Production behaviour is unchanged. The handler is also wrapped in `withCapability` (refused before
authentication and any database access) and `withProRdvHandler` (pro authentication, tenant rate limit).

### Tests

- `tests/unit/r11x-pro-resources.test.js` (10):
  - kinds;
  - provenance and verified ⇒ date + official URL or approved review;
  - draft not usable;
  - unknown date never verified;
  - generated content dropped;
  - filters and pagination, unreadable files → 503;
  - query cleaning;
  - directory DB failure → 503;
  - the directory query touches no staff table;
  - screens keep no browser storage and use DegradedNotice / `noopener`.
- `tests/integration/r11x-pro-resources-db.test.js` (4, real PostgreSQL):
  - the unverified and held structures are never listed;
  - no member e-mail or id, and the member-login e-mail is dropped;
  - filters, with injection-like input neutralised;
  - approved / draft trames and provenance;
  - DB failure → 503.

### Open items

- Legislation covers only the references cited by the research register (45). Wider legal coverage needs the D11 / LEGI pipeline to cite more
  references.
- Official guidance covers the fiches cited by the public rights view.
- The resource kinds have no sector review of « checklists / guides d'entretien » beyond the approved trames.
- The directory lists Structure-level public services, not `ProRdvService` bookable services. Booking stays on the public structure page.
- Real-browser RGAA / axe and RTL pass in the QA pipeline. The translations other than French are drafts for human review.

## 7. M13 (product side) — incident continuity on the R11 screens

- **One classification** (`src/lib/degradedState.js classifyFailure`) of what the client really observed: OFFLINE, NOT_OPEN (closed function: « pas
  encore ouvert », never an outage), PROTECTED_STORE (sealed store / HDS gateway not available, incl. `PACK_STORE_UNAVAILABLE`), AT_HDS, SERVICE_UNAVAILABLE
  (5xx: database or provider), CONFLICT, FORBIDDEN, NOT_FOUND, INVALID, RATE_LIMITED, UNKNOWN; `writeLost` when a write failed.
- **One degraded state** (`src/components/DegradedNotice.jsx`): what happened; « Rien n'a été enregistré » for a failed write; retry only when it can help;
  the alternatives that work without the platform (person: the structure's phone or reception; professional: the structure's own paper / phone procedure,
  re-entered later — never a copy kept in the browser); a link to `/status` (the existing public status: database, e-mail, assistant, data).
- **Bounded retry of reads only** (`retryRead`: at most 4 tries, growing pause, never on 4xx). Writes are retried by the person only (no silent double send;
  the R11 writes carry idempotency keys where a double click matters).
- **Servers never fake success**: every new handler answers an unexpected failure with 503 `SERVICE_UNAVAILABLE` (« rien n'a été lu ni enregistré »);
  the deployed narrative modes refuse packs / texts with a truthful 503 (`PACK_STORE_UNAVAILABLE`, `PROTECTED_STORE_REFUSED`) while code-only workflows
  continue.
- **Applied to**: the new screens (`/compte/proches`, `/compte/code-passage`, `/pro/accueil`, `/pro/actions-collectives`, `/pro/reunions`,
  `/pro/ressources`, `/pro/annuaire`, the case summary panel) and the existing R11 screens `/pro/espace-de-travail`, `/pro/organisation` and the case
  sections (an outage is no longer said « ce dossier ne vous est pas ouvert »).
- **No insecure offline storage**: none of these screens or helpers touches localStorage, sessionStorage, IndexedDB or the Cache API (unit scan).
- Tests simulating provider failures: network / 5xx / closed / protected-store / HDS / conflict classification and the bounded retry (unit); database
  failures injected on the real handlers (`db.transaction` / `db.execute` rejected) give 503 and leave the counters unchanged (integration); the
  deployed HDS-mode refusal of packs (case-review integration); unreadable reference files and directory DB failure → 503 (resources unit /
  integration).
- Not in this slice: backup / restore verification and the ops side of M13 (D4 §12, operations workstream).

## 8. Schema needs (none built; designed for the owner)

1. **Collective actions waiting list** — §4 open item 1 (EventRegistration status / columns / index / rollback).
2. **Walk-in counters** live in `Structure.settings_json` (bounded: 400 days × units × ≤ 24 cells). If a structure runs many sites, a dedicated table
   `ReceptionVisitDaily (structureId, day, orgUnitId, channel, purpose, kind AN|ID, count ≥ 0, PK on all but count)` with a 400-day purge step would
   replace it; the service is the only reader / writer, so the move is local.
3. **Synthesis meetings / supervision**: the purpose code rides in `ProTask.completionEvidenceRef` (`purpose:<CODE>`); a `ProTask.purposeCode` column
   (CHECK `^[A-Z][A-Z0-9_]{1,63}$`) would be cleaner. HDS: a meeting / supervision-bound ticket and an `hds.case_review_pack` table (same pattern as
   `hds.case_narrative`) are needed before packs can exist deployed.

## 9. Tests (all on real PostgreSQL where marked)

| File | Count | Covers |
|---|---|---|
| `tests/unit/r11x-relations-reception.test.js` | 13 | holds (conflict, claimed title, expiry, contest, awaiting, separated parents); counters (never < 0, retention, no identity); codes; failure classification; bounded retry; no browser storage; the four capabilities closed in Production / Preview, open in the LAB; route gates |
| `tests/integration/r11x-relations-reception-db.test.js` (PG) | 7 | §22 walk-in (anonymous, identified, single-use code, other tenant, expiry, no account created, indicators); legally protected adult + elderly with carer (verified vs claimed, disclosure per structure, withdrawal, conflict, expiry, protected communications); family-access and cross-tenant attacks; DB failure 503 |
| `tests/unit/r11x-collective.test.js` / `tests/integration/r11x-collective-db.test.js` (PG) | 7 / 7 | §4 — §22 collective activity with limited capacity (10 parallel registrations for 5 places → 5), cross-tenant |
| `tests/unit/r11x-case-review.test.js` / `tests/integration/r11x-case-review-db.test.js` (PG) | 11 / 8 | §5 |
| `tests/unit/r11x-pro-resources.test.js` / `tests/integration/r11x-pro-resources-db.test.js` (PG) | 10 / 4 | §6 |

Obsolete expectations changed (reason in the test line): `tests/unit/g3-pro-readiness.test.jsx` and
`tests/integration/g8-pro-pilot-onboarding-db.test.js` — the module map of `GET /api/pro/me` has four new modules, all closed under the narrow opening.
`tests/unit/r4-account-screens-follow-surface.test.js` and `tests/unit/r43-surface-gating.test.js` — `/compte/proches`, `/compte/code-passage`,
`citizen/relations` and `citizen/reception-code` stay outside the narrow accounts scope (new closed processings, like accompaniments).
`tests/unit/pkg1-read-path-coverage.test.js` — four new Structure readers classified (`pro-resources.js` guarded by `visibleSql` strict; `relations.js`,
`reception.js`, `collective-actions.js` reviewed: the caller's own structure / the person's own cases, never a public listing).
`docs/openapi.json` documents the seven new routes (route-coverage contract).

## 10. Open items

1. AIPD lines for `citizen.relations`, `pro.reception`, `pro.collective_actions`; owner opening of `pro.resource_centre` (no personal data).
2. Jurist: may the representative under a TUTELLE (representation mode) make the measure known to a structure for the person? Today only the protected
   person decides (§2).
3. M02 retention of the counters (400 days proposed) and of the identified contacts (case retention E11); the per-member attempt limit (6 / 15 min) to
   confirm at a busy permanence.
4. Real-browser E2E (Playwright, axe, RTL) of every new screen; human RGAA / FALC review; translations other than French are drafts.
5. The X04 admin editorial list also shows the structures' internal on-site-only drafts (filter `createdBy LIKE 'pro:%'` drafts — additive, not made).
6. Participants of a meeting get no notification; no cron on meeting dates; desk quick action « Préparer une réunion » not added.
7. The schema items of §8.
