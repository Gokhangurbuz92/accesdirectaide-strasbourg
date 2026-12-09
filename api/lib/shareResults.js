// @ts-nocheck
/**
 * DTA S1 stage 2b-2 — what may be STORED in / READ from SharedDiagnostic.results (PURE: no I/O).
 *  - write side (share/create): only the contract `assessment` (re-validated, rebuilt from allowlisted keys) + provenance/meta scalars are kept. The legacy `rights[]`
 *    (eligible flags, invented amounts) and any totals are never stored; the stored state is never authoritative; client-supplied server keys (`_consent`, `_files`, …) are dropped.
 *  - read side (share/get, pro dossier/export/synthesis/attestation): rows stored before this change may still carry `rights[]` with amounts; they are removed at read time and
 *    flagged `legacyRightsOmitted` (nothing is invented in their place). Server-managed `_…` keys are left to their existing projections.
 */
import { sanitizeResultsForStorage } from '../../src/lib/rules/shareResults.js';

// R13 C12: the write-side sanitiser lives in src/lib/rules/shareResults.js (shared with the browser-only share link); same function, same contract.
export { sanitizeResultsForStorage };

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Read side: never hand out legacy eligibility flags / amounts / totals, nor the server-kept keys (PKG-11 audit: the read-only share link returned every
 * organization's follow-up — internal note and staff id included — the file storage list and the consent proof). Callers that need their own slice rebuild
 * it from the stored row (projectResultsForStructure: the caller organization's follow-up and files; the owner's pages read the row). Returns a shallow copy.
 */
export function presentResults(results) {
  if (!isObj(results)) return results;
  const out = { ...results };
  for (const k of ['_followUps', '_followUp', '_files', '_consent', '_consentByStructure']) delete out[k];
  let legacy = false;
  for (const k of ['rights', 'totalMonthly', 'total', 'totals', 'estimatedTotal']) {
    if (k in out) { delete out[k]; legacy = true; }
  }
  if (legacy) out.legacyRightsOmitted = true;
  return out;
}
