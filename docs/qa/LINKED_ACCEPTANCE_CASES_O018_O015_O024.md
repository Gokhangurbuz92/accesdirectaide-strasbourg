# Linked acceptance cases O018 / O015 / O024 (D1 § 11C-06) — 07/12/2026

Rule from the directive: each case is an **acceptance case attached to an existing engine**, not a new engine. Each step below names the test that
proves it today (synthetic, LAB). « Real acceptance » (a real structure or person going through it) is not claimed.

## Case A — O018 under O002 (referral paths): « an orientation is acknowledged, accepted, delivered and confirmed by the person — or visibly not »
| Step | Expected | Proof |
|---|---|---|
| A1 | nothing reaches the receiver before the person's consent | `tests/integration/g10-referral-acceptance-db.test.js` #2, #3 |
| A2 | only the chosen receiver sees it; acknowledgement ≠ acceptance ≠ completion; the person sees each status | g10 #4; `r11m-referral-lifecycle-db.test.js` scenario 4 (pro and social paths) |
| A3 | decline NO_CAPACITY shows the person the next step; silence is never a decline (overdue → EXPIRED by timer) | r11m-referral-lifecycle « scenario 4 » (decline, no answer) |
| A4 | the receiver's outcome message reaches the person, sealed at rest | g10 #7b |
| A5 | a platform administrator never opens the dossier or the referral | g10 #6 |
| A6 | measurement keeps proposed ≠ sent ≠ acknowledged ≠ accepted | `r11m-outcome-metrics-db.test.js` « referrals » |

## Case B — O015 under O012 (life events): « my situation changed — what should I re-check? »
| Step | Expected | Proof |
|---|---|---|
| B1 | the person picks a life event in « Mon plan d'action » and gets the re-check entry for it | `src/components/parcours/LifeChangeCheck.jsx`; `tests/unit/r11e-citizen-journey-ui.test.jsx` |
| B2 | the ten life events of CC:OPP-14 (arrival, birth, separation, bereavement, job loss, leaving ASE, retirement/ASPA, disability, housing transition, territory change) each resolve to a **sourced** « Ma situation » entry | `tests/unit/r11e-citizen-journey.test.js` « the ten life events of CC:OPP-14 … » |
| B3 | the plan keeps the person's own states; official dates, estimates, reminders and confirmed submissions never mixed; « déposée » only with explicit confirmation | r11e « the three kinds of dates … », « déposée … » |
| Not proven here | no automatic re-entry avoidance across life events beyond the stored plan; eligibility wording relies on the global guard `api/lib/entitlementWording.js`, not a case-specific test | — |

## Case C — O024 under O010 (measurement): « a structure exports a quarter and the figures stay the same and anonymous »
| Step | Expected | Proof |
|---|---|---|
| C1 | the second export of a quarter is byte-identical to the first, after late changes and an erasure; no person key in the snapshot | `r12-pilotage-abs-freeze-db.test.js` « freeze » |
| C2 | small cells suppressed, linked totals and denominators protected; attack suite a–f | `tests/unit/r12-pilotage-anonymisation-attacks.test.js`, `r12-rc10-abs-revalidation.test.js` |
| C3 | after organisation closure the quarter is never exported again | abs-freeze « RC-10 finding 2 » |
| C4 | a unit manager sees only their units; another tenant sees nothing | r11m-outcome-metrics « owner decision 02/12/2026 § 1 », « managers only » |
| Limit | anonymisation validated internally only (`R12_ABS_ANONYMISATION_VALIDATION_2026-12-03.md`), not by an external expert | — |
