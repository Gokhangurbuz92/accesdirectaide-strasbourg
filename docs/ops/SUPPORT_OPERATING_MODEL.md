# Support operating model (D4 § 22–25) — R11-F, 01/12/2026

Deliverable category `SUPPORT_OPERATING_MODEL`. Maps the directive to what exists. R11 update (01/12/2026): the schema need of § 4 is built by migration 0067
(ADR `docs/adr/R11-0067-recovery-support-rekey.md`) behind the capability `support.tickets` — **closed in Production until owner item OD-10** (schema,
privacy-notice and AIPD lines) is approved; the LAB runs it. Where it is closed, the 0026 queue below is served unchanged.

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
| Classification | 6 categories (a CHECK since 0026) | COMPLAINT / CORRECTION / SECURITY / TECHNICAL built in 0067 (§ 4); TRANSLATION not added |
| Status | OPEN, IN_PROGRESS, ANSWERED, CLOSED (closing needs a resolution note; every change audited) | AWAITING_REQUESTER / ESCALATED built in 0067 (§ 4) |
| Assignment | « assign to me » | queue roles built in 0067 (§ 4) |
| Priority | — | built in 0067 (§ 4), behind `support.tickets` |
| Internal notes vs user-visible messages | one resolution note | built in 0067 (§ 4: `SupportMessage`), behind `support.tickets` |
| Reopening | status can go back to OPEN | no user-initiated reopening (no citizen view of the request) |
| Escalation | PRIVACY → privacy console | SECURITY queue + ESCALATED state in 0067 (§ 4); the owner still handles it by hand |
| Feedback after resolution | — | design only |
| Restricted channels | PRIVACY separated; support never linked to a dossier, no automatic dossier access (`api/_services/support.js` header) | — |

## 3. Automation (§ 24) — what is in place, what is allowed

In place: acknowledgement on screen; PRIVACY routing; objection requests closed in the rights register when answered (A-20); R11-F operations overview
shows open requests and the age of the oldest (DEGRADED after 7 days, no promised response time). Allowed next (no AI reply without human review, never an
eligibility decision, never closing a ticket because a reply was sent): duplicate/known-incident linking, knowledge-base suggestions on the form, category
suggestion — each needs the § 4 schema first.

## 4. Ticket lifecycle (migration 0067, capability `support.tickets`)

Built (code `api/_services/support.js`, queue `src/pages/admin/k5/Support.jsx`, tests `tests/integration/r11-support-tickets-notices-db.test.js`):

| § 23 element | With `support.tickets` open |
|---|---|
| Classification | + COMPLAINT, CORRECTION, SECURITY, TECHNICAL (the public form keeps its six categories until OD-10 and their translations; the queue reclassifies) |
| Reference | « S-XXXXXXXXXX » for new requests (shown to the requester); earlier requests keep the first 8 characters of their id |
| Priority | LOW / NORMAL / HIGH / URGENT (SECURITY starts HIGH) — a human order, **never a promised delay** |
| Status | + AWAITING_REQUESTER, ESCALATED; reopening is dated (`reopenedAt`) and clears the closing date (the E9b purge never deletes a reopened request) |
| Assignment | queue role SUPPORT / PRIVACY / SECURITY / ACCESSIBILITY / CONTENT (never a permission) + « assign to me » |
| Internal notes vs replies | `SupportMessage` thread: INTERNAL notes and REPLY records (what was answered through the contact left); sealed, append-only, reading journaled |
| Complaint about the current professional (D3 § 3.7) | `independentRouting`: handled by the platform only, nothing forwarded to that structure, shown in the queue |
| Follow-up | `followUpAt`: an internal reminder date, no SLA, never shown to the requester |

No requester view exists (no new public exposure). Retention: the request keeps its decided E9b line (12 months after closure) and its thread goes with
it; a separate duration for complaints is « à approuver » (`SUPPORT_TICKET_THREAD_DAYS`, counted only). Still to do: the public-form choices for the new
categories (with OD-10 and the six languages), e-mail acknowledgement (B6), feedback after resolution.

## 5. Continuity when the founder is absent (§ 25)

**There is no staffed support.** Requests are stored and wait; nothing is lost; the form and the pages say a reply comes only if a contact was left and do not
promise a delay. The `SUPPORT_FORM` kill switch closes the form if it is abused or cannot be served. Appointing support staff is an owner decision (register
row D4-§25-02, `account_access`); the queue model above works for future staff without redesign (role-scoped admin sessions with MFA, audited reads).
