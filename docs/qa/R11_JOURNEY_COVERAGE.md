# R11 — real-life journey coverage (directive 03 §20–22)

Risk-based coverage matrix of the reference journey (§21) and of the journey families (§22). Every row names the test that checks
**downstream states and authorisation** on a real PostgreSQL (integration) or the rendered component (unit / jsdom). Synthetic data only;
never live citizen data. Status: **COVERED** (positive and negative checks), **PARTIAL** (part of the family is checked; the gap is named),
**GAP** (no automated test of the family yet). Risk = harm if the family breaks in Production (H / M / L).

Run the reference journey: `ADA_TEST_DB=ada_<name>_test node runint2.mjs tests/integration/r11h-reference-journey-db.test.js`
(14 test blocks, 28 steps, all passing on 01/12/2026, R11-H commit — see the audit register AUD-2xx).

## 1. Reference journey §21 (Strasbourg: job loss + rent arrears + limited French + two children)

| § 21 step | Checked in `tests/integration/r11h-reference-journey-db.test.js` | Negative / authorisation checks | Status |
|---|---|---|---|
| 1 discovers ADA | steps 1–3: public profile of a verified organisation, no account | no member e-mail / id in the public answer | COVERED |
| 2 identifies several needs | life-situation reference (perte-emploi, loyer-impaye, enfants-a-charge), « Par où commencer ? » | — (reference data) | COVERED |
| 3 verified understandable information | strict public visibility: verified sheet visible with its official source and plain text naming the deciding body | the unverified sheet is hidden (`NOT_VERIFIED`) | COVERED |
| 4–5 discovers services, selects service and slot | slots of the service | no nominative choice, no member name | COVERED |
| 6 books with an authenticated account | booking 201 with her session | without a session: refused, nothing written | COVERED |
| 7 automatic eligible assignment, no employee choice | one AUTO allocation record, the only eligible member chosen, codes of the others | her view carries neither the record nor the member; Mon Espace says « not confirmed yet » (AUD-201) | COVERED |
| 8 professional reviews the request | clarification (language) → her answer → acceptance | another tenant cannot act; another person cannot answer; a question is not a refusal | COVERED |
| 9 first appointment prepared and completed | preparation of a confirmed appointment; attendance « done » | attendance refused before the start | COVERED |
| 10 accompaniment episode when appropriate | intake joins her shared dossier; PROPOSED → ACTIVE only on her acceptance | professional cannot activate it; another person / tenant / colleague cannot see it | COVERED |
| 11 goals and action plan | four goals (logement, emploi, budget, famille) | — | COVERED |
| 12 coordinated actions | intervention, démarche follow-up, partner follow-up tasks | the INTERNAL meeting summary never reaches her (canary) | COVERED |
| 13 missing documents requested securely | a DOCUMENT_REQUEST task of her own in her space, no document body in any notice | another person sees nothing | PARTIAL — no secure upload: the HDS file store is closed in the LAB (`citizen.shared_dossier` files, `tests/integration/r11c-hds-documents-db.test.js` covers the gateway contract only) |
| 14 external referral prepared and authorised | PENDING_CITIZEN → her consent → SENT, grant created | nothing reaches the receiver before consent; only she decides; a referral is not an appointment | COVERED |
| 15 receiver does not answer | cron with a moved `now`: overdue notice, then EXPIRED, receiver's access closed | never recorded as a refusal | COVERED |
| 16 blocked situation detected | M10 stalled item, sender side, next = our organisation | another tenant sees nothing | COVERED |
| 17 alternative service | new referral linked to the expired one, new consent, acknowledged, accepted | nothing shared before consent; another tenant cannot act | COVERED |
| 18 primary professional temporarily unavailable | absence (ProTimeOff) → `ABSENT` code | — | COVERED |
| 19 replacement / continuity | replacement window → colleague allocated (`REPLACEMENT_COVER`); accompaniment continues | the case is NOT transferred automatically; the colleague cannot open or take it; only the manager assigns it | COVERED |
| 20 external application refused | APPLICATION submitted → OFFICIAL_RESPONSE REFUSED on the verified sheet | unknown sheet refused; recorded as the professional's knowledge, not a verified decision | COVERED |
| 21 next steps and verified appeal routes | APPEAL_IN_PROGRESS recorded, dated follow-up task, official source of the sheet | — | PARTIAL — **GAP**: no structured, verified « voies de recours » content per aid/decision (only the sheet's official source and the `checklist_echeances` trame section). Needs a reviewed content model (D11 rights rules) before it can be tested |
| 22 report from authorised existing information | `bilan_intermediaire` prefilled from the plan | another tenant cannot create; internal summary never prefilled | COVERED |
| 23 internal review | review required, submit, approve by the manager, final hash | self-review refused; finalisation without review refused | COVERED |
| 24 shared / acknowledged / signed lawfully | share with purpose + expiry, open, acknowledge receipt: `NATIVE_ACKNOWLEDGEMENT`, `notASignature: true` | another person cannot open; a second acknowledgement refused | COVERED (paper signature + verification: `r11c-documents-db.test.js` 6x) |
| 25 completed actions and citizen-confirmed outcomes | tasks done (hers and the professional's); professional « MET » and her « PARTLY_ACHIEVED » kept side by side | another person cannot confirm | COVERED |
| 26 unresolved needs visible | three goals still ACTIVE for both sides after tasks were done (a done task is not a resolved need) | — | COVERED |
| 27 indicators updated correctly | pilotage: 1 past appointment, 1 attended, 0 not recorded, requests counted | a refused request moved into the past is NOT a past appointment (AUD-202); members are refused; another tenant counts only its own | COVERED |
| 28 retention / access / consent enforceable | consent withdrawn for the receiver → referral CANCELLED in the same transaction; share withdrawn → 410; closure keeps her statement and explicit UNKNOWN outcomes | receivers keep state/dates only (no dossier); no canary stored in clear; another tenant 404 | COVERED (erasure of the account: `r11e-citizen-journey-db.test.js`, `ws6-dsr-disposable-db-e2e.test.js`) |

## 2. Journey families §22

| # | Family | Risk | Tests | Status / gap |
|---|---|---|---|---|
| 1 | One short administrative intervention | M | `r11b-casework-db` 1a (ONE_OFF never an accompaniment); `r11h-audit-regressions-db` AUD-206 | COVERED |
| 2 | Long multidisciplinary accompaniment | H | `r11h-reference-journey-db` (4 domains, 2 professionals, 3 organisations); `r11x-case-review-db` (synthesis meeting, supervision) | COVERED |
| 3 | No reliable digital access | H | `r11x-relations-reception-db` (walk-in code, identified visit); `g14-assisted-mode-db` | COVERED |
| 4 | Assisted account access | H | `g14-assisted-mode-db` (consent + password, scope, refusals, expiry, « continuer seul »); `r11c-documents-db` (no acknowledgement in an assisted session) | COVERED |
| 5 | Shared device + confidential communication | H | `r11e-citizen-journey-db` (« Messages discrets » → minimal notice); `r11e-citizen-journey-ui` (quick exit) | PARTIAL — no test switches users on one browser profile (session isolation is covered by the cookie tests, not a device scenario) |
| 6 | Domestic-violence safety | H | `r11e-citizen-journey-ui` (QuickExit), `g14-social-referrals` (no free text), discreet notices | PARTIAL — no end-to-end « safety » journey (hidden address, no notice to a shared mailbox) on a real DB |
| 7 | Minor + representative | H | `pkg1-account-core-db`, `r42-auth-accounts-mfa-db` (no minor account), `g14-r3g-legal-protection-db` | PARTIAL — the representative of a minor acting in casework is not exercised (representation is VERIFIED-only, `r11x-relations-reception-db`) |
| 8 | Legally protected adult | H | `g14-r3g-legal-protection-db`; `r11x-relations-reception-db` (declared title ≠ authority); `r11c-documents-db` (`REPRESENTATIVE_AUTHORITY_NOT_VERIFIED`) | COVERED |
| 9 | Elderly person with a carer | M | `r11x-relations-reception-db` (carer ≠ representative); `a18-delegate-view-capability-db` | COVERED |
| 10 | Disability accessibility | H | `src/components/structures/AccessConditions` unit tests (`r11e-citizen-journey-ui`), axe in `e2e-fa1` (P5 keyboard, 200 % zoom) | PARTIAL — e2e-fa1 is a Playwright LAB run, not in CI |
| 11 | Arabic RTL + FALC | M | `a15-account-notices-language-db`, `a15-account-mail-language-db`, `r32-i18n-completeness`, `i18n-check`; persona language `ar` in the reference journey | PARTIAL — FALC is checked as text presence, not reviewed by a FALC reader |
| 12 | Wrong-service request | M | `r11d-request-actions-db` (wrong-service reassignment needs the person's confirmation) | COVERED |
| 13 | Internal reassignment | M | `r11d-request-actions-db` (no confirmation, superseding record, ineligible targets refused) | COVERED |
| 14 | Refusal with mandatory explanation | H | `r11d-request-actions-db` (AUD-008: reason + citizen explanation required, internal note never shown); reference journey step 27 | COVERED |
| 15 | External referral with authorisation and later revocation | H | `r11m-referral-lifecycle-db`, `pkg4-cases-referrals-db`, reference journey steps 14–17, 28 | COVERED |
| 16 | Citizen refuses a referral | M | `pkg4-cases-referrals-db` (« a refusal by the citizen shares nothing ») | COVERED |
| 17 | Waiting list with simultaneous competing acceptance | H | `r11d-request-actions-db` (simultaneous acceptance, offer expiry); `r11h-functional-audit-ui` (load failure shown, AUD-209) | COVERED |
| 18 | Walk-in | M | `r11x-relations-reception-db` | COVERED |
| 19 | Collective activity with limited capacity | M | `r11x-collective-db` (10 parallel registrations for 5 places → 5) | COVERED |
| 20 | Multi-function professional | M | `r11d-allocation-db` (multi-function / multi-service member; job title never counts) | COVERED |
| 21 | Part-time across services | M | `r11d-allocation-db` (declared capacity `CAPACITY_DAY_FULL`) | COVERED |
| 22 | Absence / departure / replacement | H | `r11d-allocation-db` (absence, replacement window); `r11b-casework-db` 3b (departure: hand-over tasks, no transfer); reference journey 18–19 | COVERED |
| 23 | Citizen requests another professional | M | `r11b-casework-db` 3b (M14 confidential to administrators) | COVERED |
| 24 | Organisation with several establishments | M | `r11p-workspace-org-db` (units ESTABLISHMENT / SITE / SERVICE / TEAM, scoped managers) | COVERED |
| 25 | Missing / outdated source | H | `r11c-documents-db` 5d (stale prefill = warning); public visibility (`NO_PROVENANCE`, freshness) unit tests; `c2-link-check-bounds-db` | COVERED |
| 26 | Report correction after sharing / signing | H | `r11c-documents-db` 5g (person's correction request → task), 5h (amendment = new linked version, final frozen, SUPERSEDED on finalisation) | COVERED |
| 27 | Failed calendar / notification / provider | H | `r11d-request-actions-db` (notification failure), `r46-outlook-mock-graph-db`, `r44-mail-events-db`, `r46-booking-gates-db` | COVERED |
| 28 | Duplicate citizen-record correction | M | `r11b-casework-db` 1d (one anchor per person × organisation, concurrent intakes) | PARTIAL — **GAP**: no « merge / un-merge two records of the same person » flow exists (by design: never merged by name or e-mail); a correction of a wrongly linked appointment is not testable yet |
| 29 | Cross-tenant attack | H | every R11 integration file (404 for another tenant); reference journey (5 checks) | COVERED |
| 30 | Platform interruption and recovery | H | `r11f-ops-overview-db` (interrupted-run self-healing); `ra03-cron-run-records-db`; degraded state (`src/lib/degradedState.js` unit tests) | COVERED |
| 31 | Other critical journeys from the register (R12.1): 31a move to another territory (§11A-14), 31b limited energy / time (§11B-17), 31c telling one organisation a change (§11B-13), 31d proof a referral was received (§11B-18), 31e community help → professional (§11B-20), 31f organisation keeping its own tool (§11B-01), 31g document to sign (§8-18) | H | `r121-j22-31-other-journeys` (chained, synthetic) + the `r121-*` unit files; `r121-citizen-sharing-db` (31c / 31d on the migrated DB) | COVERED (synthetic only; 31c / 31d behind closed capabilities, AIPD pending; no real-user comprehension test) |
| — | Due-task / acknowledgement reminders run on schedule | M | `r11h-casework-sweeps-cron.test.js` (AUD-021/022, inside the existing cron) | COVERED (unit; the sweep functions themselves are covered by `r11b-casework-db` / `r11c-documents-db`) |
| — | Administrator ownership recovery (hold + fresh TOTP) | H | `b11-recovery-hold-db`; `e2e-fa1/personas.pw.mjs` P5 (AUD-012, LAB Playwright) | COVERED (e2e-fa1 not in CI) |

## 3. Gaps to close (not resolvable inside this audit without new content or a new model)

1. **§21 step 21 — verified appeal routes**: a reviewed content model linking an aid / decision to its « voies de recours » with sources (D11 rights rules, French social law review). Product + content work; owner decision.
2. **§21 step 13 — secure document request with upload**: depends on the HDS file store opening (`citizen.shared_dossier`, `requiresHds`).
3. **§22 #5 / #6 — shared device and domestic-violence safety journeys** on a real browser profile (Playwright LAB): to add to `e2e-fa1`.
4. **§22 #7 — minor's representative acting in casework**: blocked by the VERIFIED-representation rule (no verified minor representation flow yet).
5. **§22 #28 — duplicate citizen-record correction**: no correction flow for an appointment linked to the wrong account.
