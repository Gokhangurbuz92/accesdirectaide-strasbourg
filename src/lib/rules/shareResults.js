// @ts-nocheck
/**
 * DTA S1 stage 2b-2 — what may be STORED in / SHARED from a diagnostic result (PURE: no I/O). Moved from api/lib/shareResults.js (R13 C12) so the browser
 * builds the « Partager sans compte » link (src/lib/localShare.js) from the SAME contract as POST /api/share/create; api/lib/shareResults.js re-exports it.
 *  - only the contract `assessment` (re-validated, rebuilt from allowlisted keys) + provenance/meta scalars are kept. The legacy `rights[]` (eligible flags,
 *    invented amounts) and any totals are never kept; the state is never authoritative; any other key (`situation`, `_consent`, `_files`, …) is dropped.
 */
import { AMOUNT_STATUS, AUTHORITATIVE_STATES, FACT_KEYS, PROVENANCE_FIELDS, STATES, assertAssessmentItem, whyTexts } from './assessmentContract.js';

const MAX_ITEMS = 20;
const MAX_TEXT = 600;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : null);

function cleanItem(raw) {
  if (!isObj(raw)) throw new Error('item must be an object');
  if (AUTHORITATIVE_STATES.includes(raw.state)) throw new Error('authoritative states cannot be shared from a client payload');
  if (!Object.values(STATES).includes(raw.state)) throw new Error('unknown state');
  const p = isObj(raw.provenance) ? raw.provenance : {};
  const d = isObj(p.display) ? p.display : {};
  const provenance = { display: {} };
  for (const f of PROVENANCE_FIELDS) { provenance[f] = str(p[f]); provenance.display[f] = str(d[f]) || ''; }
  const item = {
    code: str(raw.code) || '',
    label: str(raw.label) || '',
    state: raw.state,
    authoritative: false,
    amount: null,
    amountStatus: AMOUNT_STATUS,
    missingFacts: Array.isArray(raw.missingFacts) ? raw.missingFacts.slice(0, 10).map((x) => str(x) || '') : [],
    whoToAsk: str(raw.whoToAsk),
    explanation: str(raw.explanation) || '',
    explanationFalc: str(raw.explanationFalc) || '',
    provenance,
    basisFacts: Array.isArray(raw.basisFacts) ? raw.basisFacts.filter((f) => FACT_KEYS.includes(f)).slice(0, 10) : [],   // PKG-6 / D20: known fact keys only (labels, never values)
  };
  // D20: the « why » texts follow the same rule as `explanation` (bounded, forbidden-wording check below); a payload from before D20 gets them recomputed here
  const why = whyTexts(item.state, { basisFacts: item.basisFacts, missingFacts: item.missingFacts, provenance: { rule: provenance.rule, source: provenance.source } });
  item.whyFr = str(raw.whyFr) || why.whyFr; item.whyFalc = str(raw.whyFalc) || why.whyFalc;
  assertAssessmentItem(item);                                                          // throws on any contract violation (incl. forbidden wording)
  return item;
}

/** @returns {{ ok: true, value: object } | { ok: false, reason: string }} */
export function sanitizeResultsForStorage(results) {
  if (!isObj(results)) return { ok: false, reason: 'results_must_be_object' };
  const out = {};
  if (results.assessment !== undefined) {
    const a = results.assessment;
    if (!isObj(a) || !Array.isArray(a.items) || a.items.length > MAX_ITEMS) return { ok: false, reason: 'invalid_assessment' };
    if (a.authoritative === true) return { ok: false, reason: 'invalid_assessment' };
    try {
      out.assessment = {
        contract: 'ADA_ASSESSMENT_CONTRACT_V1',
        authoritative: false,
        leadsEnabled: a.leadsEnabled === true,
        dataStatus: 'UNVERIFIED',                                                      // a client can never assert verified data
        referenceDate: str(a.referenceDate),
        totals: null,
        items: a.items.map(cleanItem),
      };
    } catch {
      return { ok: false, reason: 'invalid_assessment' };
    }
  }
  if (isObj(results.provenance)) {
    out.provenance = { source: str(results.provenance.source), engineVersion: str(results.provenance.engineVersion), referenceDate: str(results.provenance.referenceDate), authoritative: false, dataStatus: 'UNVERIFIED' };
  }
  if (typeof results.period === 'string') out.period = results.period.slice(0, 16);
  if (isObj(results.meta)) {                                                           // scalars only; derived household figures (householdSize, resourcesPerPerson) are NOT kept
    out.meta = { source: str(results.meta.source), engineVersion: str(results.meta.engineVersion), referenceDate: str(results.meta.referenceDate), requestId: str(results.meta.requestId) };
  }
  return { ok: true, value: out };
}
