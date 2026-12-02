# ADR R11-M — Real-outcome measurement, organisation pilotage and the referral lifecycle on both paths

Date: 01/12/2026. Owner programme of 01/12/2026: directive 01 §9 (PRO-07), §11B (CC:OPP-12/20/26, GPT:O001/O002/O005), §11C (CC:OPP-19/23,
GPT:O010/O014/O024), §13 scenarios 4 and 7; addendum 02 §6; directive 03 §13, §17, M09, M10. Human dictionary:
`CONTROL/master/completion/RESEARCH_TO_IMPLEMENTATION_2026-12-01/METRIC_DICTIONARY_AND_DISCLOSURE.md`.

Status: implemented in the LAB, **no migration** (reads the tables of 0022, 0047, 0048, 0061, 0066). New capability `pro.outcome_measurement` is
outside the AIPD (closed wherever enforcement is on). Territory measures are not served by any route.

## Decisions

1. **One versioned dictionary, no parallel store.** `data/reference/metrics.v1.json` (ada.metric-dictionary/1) defines every metric (id, version,
   unit, numerator/denominator, cohort, period, dedup, exclusions, unknown handling, disclosure level, owner, sources, « isNot »);
   `api/lib/metric-dictionary.js` validates it (unit gate) and mirrors the 26 observatory entries (`obs.*`, same status). `api/_services/outcome-metrics.js`
   computes only defined ids, from the existing event tables.
2. **Four levels kept apart.** CASE: `caseSections.outcomeSummary` (per source, disagreement). CASELOAD: the member's own counts. STRUCTURE: the pilotage
   dashboard (directive 03 §13) for administrators and unit managers (`isAllocationManager`), Paris calendar periods. TERRITORY:
   `territoryOutcomeAggregates` over the observatory's single suppressed base — DEFINED_NOT_PUBLISHED (owner decision D2-§6-04).
3. **Separate dimensions, no « success ».** Closure, referral states, service delivered, application/official response, the person's receipt, goal
   achievement are separate metrics; silence/timeout/refusal is never a value; UNKNOWN is published.
4. **Disagreement is kept.** `correctObservation` now refuses to « correct » a CITIZEN row (409 `CITIZEN_STATEMENT`); a correction replaces only a row
   of the same source (`effectiveObservations`). The person can change their own answer (`citizenConfirm` + `correctionOf`). New professional writer
   `recordOutcome` (SERVICE_DELIVERED with source PROFESSIONAL/PARTNER, GOAL_ACHIEVEMENT per goal). A citizen answer without episode is attached to the
   case's latest episode at write time.
5. **The person's answers**: eligible / respondents / non-respondents always shown; distribution from 5 respondents; cells < 5 masked with complement.
6. **ABS-compatible CSV** (`format=abs`, schema ada.abs-structure.v1): complete periods only, aggregates, « <5 » masks, formula-safe cells, no id/name/text.
   Not an official ABS format.
7. **Referral lifecycle on both families without collapsing them** (`api/_services/referral-lifecycle.js`):
   - declared reply window per receiving organisation (`Structure.settings_json.referralReplyWindow`, 2–30 days, `pro/structure` action
     `reply_window`, administrators, audited) → due date of both families; defaults unchanged (5 / 10 days); explicitly not a legal deadline; existing
     timers unchanged (expiry 14 days after the due date);
   - social family: receiver `acknowledge` (an ACKNOWLEDGED **event**, status stays SENT — the 0061 status CHECK is unchanged), `socialNextActionOf`,
     next action in sender / receiver / citizen lists, follow-up proposal `previousReferralId` (only after DECLINED/EXPIRED, another receiver, one live
     follow-up, new code = new consent; link = AuditLog `SOCIAL_REFERRAL_FOLLOW_UP_PROPOSED`; the receiver never sees the chain); the overdue reminder
     now also reaches the sender (same claim, once);
   - stalled referrals of both families join the M10 « situations sans avancée » list (`stalledSituations`) and the pilotage: what, why, who is next,
     since when, the responsible member (proposer → case assignee → managers; never a departed member) and the backup (administrators + unit managers).
     R11-H (AUD-225): on the structure dashboard the counts stay the structure's aggregate, but the LIST of stalled items a unit manager gets is
     limited to the items held by members of their units (and those nobody holds, which fall to the managers); the administrator gets all of them.
     Nothing is re-routed automatically.
8. **UI**: `/pro/pilotage` (module `pilotage`), definitions inline, six languages (`pilotage` namespace), RTL-safe logical spacing; « Impact »
   (`/pro/reports`) is unchanged and linked.

9. **Owner decision 02/12/2026 §1 (R11-2-M / T47) — implementation.**
   - *Roles and scope.* The structure view and the ABS export belong to structure administrators (`STRUCTURE_ADMIN` / `SUPERADMIN`). A unit manager
     gets the same rows computed over their units only (`managerScope`: cases assigned to, tasks / appointments / absences / documents / referrals of
     their units' members); figures without a member (received referrals, appointment requests, the waiting list) are `NOT_MEASURED_IN_SCOPE`.
     Superseded: the R11-H rule « counts stay the structure's aggregate for a unit manager ».
   - *Closed sources.* `servedFamilies` = `pro.case_management`, `pro.referrals`, `pro.referrals_social`, `pro.agenda`, `rdv.allocation_v2`,
     `pro.workspace_v2`. A closed one is never read (its SQL does not run, caseload included) and its rows are `null` with `status: NOT_MEASURED`;
     it is listed in `withheldCapabilities`; the screen says « Non mesuré ici — fonction indisponible », never 0.
   - *Classification.* JSON views: `INTERNAL_RESTRICTED` (restricted internal operational counts, not anonymous; label « Usage interne de la
     structure — chiffres non anonymes »). ABS CSV: `ANONYMOUS_AGGREGATE` (column `classification` on every line).
   - *Disclosure control* (`protectCells`, `maskedTotals`): k = `rules.smallCell` (≥ 5, configurable) DISTINCT people per published cell — person key =
     citizen account, else dossier / case, else one shared unknown bucket (an appointment without an account is not told apart); complement until two
     masked cells cover k people; exhaustion masks zeros and the total; linked totals (attendance parts, sent = accepted + declined + expired + pending,
     acknowledged, chains, received, closures ⊇ interruptions, requests) protected with their never-published rest; a masked denominator masks what is
     counted over it; masked cells are empty (`MASQUE`), never « <5 ». JSON: every breakdown protected; totals of a complete period stay internal;
     the running month is protected like an export. Differencing: ONE time grain for the ABS — the last complete calendar quarter only (month, year,
     running month refused: `ABS_QUARTER_ONLY`). The threshold alone is not proof of anonymity.
   - *Export journal.* `exportAbs` writes the AuditLog row (`PILOTAGE_ABS_EXPORTED`: actor, quarter, line count, classification, hashed IP — no figure)
     BEFORE returning the file; if the write fails the export is refused (503 `PILOTAGE_EXPORT_AUDIT_FAILED`). Retention: AuditLog `AUDIT_LOG_DAYS` = 365.
   - *Observation reads.* Closed-episode observations: bounded by the episode set, ordered, capped at `OBS_CAP`; period observations: `observedAt` in
     [from, to) and not corrected by a same-source row before `to` (same reading as before, without loading history). A cap reached → `TRUNCATED`
     (« non mesuré »), never a partial count.
   - *Categories.* New `q.service_unknown` and `q.receipt_unconfirmed` (dictionary 1.3.0) beside `q.outcome_unknown`. A completed démarche, an official
     answer, an accepted referral or a closure is never « service delivered » nor « help received » (unit test).
   - *Labels.* A stalled item names a member by display name or « Membre xxxx »; an e-mail-shaped label is replaced (`safeLabel`).

## Consequences and residual risks

- Structure-level operational counts are exact (internal management); a manager of a very small organisation can still relate a count to a person
  they already know — this is the organisation's own data; no per-professional or per-person figure is shown, feedback is aggregate-only.
- Repeated reads of a complete period are identical (event-time counting); erasure can lower counts later (deletion), as for live observatory quarters.
- The social follow-up link lives in AuditLog (no migration allowed); a dedicated column is the clean form (deferred).
- `pro.outcome_measurement` needs its AIPD line before opening; the territory measures need disclosure review + freezing + owner decision.
- Residual (02/12/2026): a past quarter can still change when an observation is recorded late with a past date, so two exports of the same
  quarter taken at different times could be compared; the export journal makes this detectable, not impossible. Cross-family person keys for people
  without an account (dossier vs case vs social referral) may count one person twice.
- Not done here: real-partner validation (D1-§11C-05), voluntary time-motion study (D1-§11C-04 protocol only), browser E2E of `/pro/pilotage`.

## Tests

`tests/unit/r11m-metric-dictionary.test.js`, `tests/unit/r11m-outcome-rules.test.js`, `tests/unit/r12-pilotage-capabilities-audit.test.js` (closed sources, fail-closed journal, roles, categories, running month), `tests/unit/r11m-pilotage-ui.test.jsx`; real PostgreSQL: `tests/integration/r11m-referral-lifecycle-db.test.js`
(scenario 4 both paths, timers, departure, institution aggregate-only), `tests/integration/r11m-outcome-metrics-db.test.js` (scenario 7 exact counts,
Paris boundaries, suppression, ABS CSV, territory publication/collusion, tenant isolation, managers-only route).
