# Support operating model (D4 § 22–25) — R11-F, 01/12/2026

Deliverable category `SUPPORT_OPERATING_MODEL`. Maps the directive to what exists; **no new table in this branch** (schema needs in § 4).

## 1. Existing support pathways (§ 22)

| Need | Pathway that exists | Stored? | Who handles |
|---|---|---|---|
| General help, account, appointment, content, accessibility, privacy | `/demande-aide` → `POST /api/support` (categories ACCOUNT, BOOKING, CONTENT, PRIVACY, ACCESSIBILITY, OTHER); text and contact sealed (`api/_services/support.js`); reference = first 8 characters of the id shown to the person | yes, `SupportRequest` | MFA administrator, `/admin/support` (reading is audited) |
| Privacy request (RGPD) | category PRIVACY → routed to the privacy console; dedicated DSR flows (export, erasure, restriction, objection) | yes (DSR tables) | owner as controller |
| Contact (general) | `/contact` → `POST /api/contact` → e-mail to the team mailbox; **nothing stored** | no | whoever reads contact@ (owner) |
| Information correction (a record is wrong) | report button on records → `POST /api/reports` | yes, report queue | admin triage + veille re-verification |
| Place / service suggestion, feedback | `POST /api/feedback` | yes | admin |
| Assistant answer feedback | `POST /api/assistant/feedback` | yes | admin |
| Moderation complaint / appeal (community features, when open) | G14 moderation (notices, appeals) | yes | named moderation roles |
| Technical incident seen by a user | `/status` (what works now) + support form category OTHER | yes | admin |
| Emergencies | not a support case: emergency numbers (`src/components/help/EmergencyNumbers.jsx`) | — | public services |

Contextual help, FAQ and FALC pages exist per surface; the support form is available in the interface languages and states what not to send (no medical
information, no documents).

## 2. Lifecycle today vs § 23

| § 23 element | Today | Gap |
|---|---|---|
| Creation, acknowledgement, reference | yes (on-screen acknowledgement with reference; no e-mail acknowledgement) | e-mail acknowledgement needs a contact + mail quota (B6) |
| Classification | 6 categories | no TECHNICAL / COMPLAINT / SECURITY / TRANSLATION category (category is free text in the table: adding values is code + form + i18n, no migration) |
| Status | OPEN, IN_PROGRESS, ANSWERED, CLOSED (closing needs a resolution note; every change audited) | no « awaiting clarification » state |
| Assignment | « assign to me » | no queues per role |
| Priority | — | **schema need** (`priority` column) |
| Internal notes vs user-visible messages | one resolution note | **schema need** (message thread table) |
| Reopening | status can go back to OPEN | no user-initiated reopening (no citizen view of the request) |
| Escalation | PRIVACY → privacy console | none for security (goes to the owner by hand) |
| Feedback after resolution | — | design only |
| Restricted channels | PRIVACY separated; support never linked to a dossier, no automatic dossier access (`api/_services/support.js` header) | — |

## 3. Automation (§ 24) — what is in place, what is allowed

In place: acknowledgement on screen; PRIVACY routing; objection requests closed in the rights register when answered (A-20); R11-F operations overview
shows open requests and the age of the oldest (DEGRADED after 7 days, no promised response time). Allowed next (no AI reply without human review, never an
eligibility decision, never closing a ticket because a reply was sent): duplicate/known-incident linking, knowledge-base suggestions on the form, category
suggestion — each needs the § 4 schema first.

## 4. Schema need (reported, not done here — no migration in this branch)

`SupportRequest` + `priority text`, `waitingOn text` (USER / ADA), `reopenedAt`, `satisfaction smallint`; new `SupportMessage(id, requestId, author kind,
visibility INTERNAL|USER, sealed body, createdAt)`; optional `SupportQueue` (role-scoped). Needs a migration, a privacy-notice/AIPD line review (messages are
personal data) and the owner's approval.

## 5. Continuity when the founder is absent (§ 25)

**There is no staffed support.** Requests are stored and wait; nothing is lost; the form and the pages say a reply comes only if a contact was left and do not
promise a delay. The `SUPPORT_FORM` kill switch closes the form if it is abused or cannot be served. Appointing support staff is an owner decision (register
row D4-§25-02, `account_access`); the queue model above works for future staff without redesign (role-scoped admin sessions with MFA, audited reads).
