// @ts-nocheck
/**
 * R11 phase E2 (CC:OPP-04/05, GPT:O007; D1 §11A) — versioned provenance of the D11 rights rules: a Catala-style law → rule TRACE without the Catala tool
 * (REUSE_AND_PROVIDER_DECISIONS.md: pattern adopted, tool monitored). Built MECHANICALLY from the research register (data/rules/rights-rules.v1.json) by
 * scripts/rules-provenance.mjs into data/rules/rights-rules-provenance.v1.json, which a unit test keeps in step with the register (a stale sidecar fails).
 *
 * Nothing here is a legal reading of its own: every legal reference in a trace is one the register already quotes in that condition's text, every
 * source is one the register cites. A condition whose text names no article is « TRACED_TO_FICHE_ONLY » and lists the right's legalBasis as UNMAPPED
 * candidates for the expert. The trace never changes a status: OWNER_VALIDATED stays OWNER_VALIDATED (never EXPERT_VALIDATED — validatedRules.js gate).
 */
import crypto from 'node:crypto';

export const SCHEMA = 'ada.rights-rules-provenance.v1';
/** legal references as the register writes them: « CASF L262-4 1° », « CSS R861-2 », « Code du travail L5422-1 », « CCH D832-1 » */
const REF = /\b(CASF|CSS|CCH|Code du travail|CT)\s+([LRD])\.?\s?(\d{2,4}(?:-\d+){0,3})(?:\s(\d{1,2})°)?/g;
const FICHE = /^[FNR]\d{2,6}$/;

export const canonicalJson = (v) => (Array.isArray(v) ? `[${v.map(canonicalJson).join(',')}]` : v && typeof v === 'object'
  ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}` : JSON.stringify(v));
/** the version of a rule: a digest of its whole register entry (any edit of a condition, a source or a review gives a new version) */
export const ruleVersion = (right) => `sha256:${crypto.createHash('sha256').update(canonicalJson(right)).digest('hex').slice(0, 16)}`;

/** @returns {string[]} the legal references quoted in a text, normalised (« CASF L262-4 1° ») */
export function legalRefsIn(text) {
  const out = [];
  for (const m of String(text || '').matchAll(REF)) out.push(`${m[1]} ${m[2]}${m[3]}${m[4] ? ` ${m[4]}°` : ''}`);
  return [...new Set(out)];
}

const sourceUrlOf = (right, id) => {
  if (FICHE.test(String(id))) return (right.sources || []).find((s) => String(s.url || '').endsWith(`/${id}`))?.url || `https://www.service-public.gouv.fr/particuliers/vosdroits/${id}`;
  return (right.sources || []).find((s) => String(s.url || '').includes(String(id)))?.url || null;
};

/** local (a municipal / metropolitan scheme) or national law, as the register's sources say; an Alsace-Moselle exception is never assumed absent */
export function jurisdictionOf(right) {
  const hosts = (right.sources || []).map((s) => { try { return new URL(s.url).hostname; } catch { return ''; } });
  const local = hosts.length > 0 && hosts.every((h) => /(^|\.)strasbourg\.eu$/.test(h));
  return {
    level: local ? 'LOCAL' : 'NATIONAL',
    territory: local ? 'Eurométropole de Strasbourg' : 'France',
    decidedBy: right.decidedBy || null,
    alsaceMoselleException: 'NOT_ESTABLISHED',   // the absence of an exception in the sources read is not proof that none exists (expert question)
  };
}

/** dated parts and amount windows the register records (FA-D6 datedParts, G14 effectiveFrom / staleAfter) */
export function effectiveDatesOf(right) {
  const dated = []; const windows = [];
  for (const c of right.conditions || []) {
    for (const p of c.datedParts || []) dated.push({ fact: c.fact, effectiveFrom: p.effectiveFrom || null, source: p.source || c.source || null, quote: p.quote || null });
    if (c.draftCheck?.effectiveFrom || c.draftCheck?.staleAfter) windows.push({ fact: c.fact, effectiveFrom: c.draftCheck.effectiveFrom || null, staleAfter: c.draftCheck.staleAfter || null });
  }
  return { datedParts: dated, checkWindows: windows, sourcesReadOn: (right.sources || []).map((s) => ({ url: s.url, pageVerifiedOn: s.pageVerifiedOn || null, consultedAt: s.consultedAt || null })) };
}

/** one right's provenance entry */
export function provenanceOf(right) {
  const basis = Array.isArray(right.legalBasis) ? right.legalBasis : [];
  const trace = (right.conditions || []).map((c) => {
    const refs = legalRefsIn(c.text);
    return { fact: c.fact, sourceFiche: c.source || null, sourceUrl: sourceUrlOf(right, c.source), legalRefs: refs, traceStatus: refs.length ? 'TRACED_TO_ARTICLE' : 'TRACED_TO_FICHE_ONLY',
      unmappedLegalBasis: refs.length ? [] : basis, executable: Boolean(c.draftCheck), draftCheckKind: c.draftCheck?.kind || null, reading: 'ENGINEERING_READING' };
  });
  const review = right.status === 'EXPERT_VALIDATED' ? { kind: 'EXPERT', name: right.expertReview?.name || null, date: right.expertReview?.date || null }
    : right.status === 'OWNER_VALIDATED' ? { kind: 'OWNER', date: right.ownerReview?.date || null, basis: right.ownerReview?.basis || null } : { kind: 'NONE' };
  return {
    id: right.id, label: right.label, ruleVersion: ruleVersion(right), status: right.status, review,
    expertValidated: right.status === 'EXPERT_VALIDATED',
    jurisdiction: jurisdictionOf(right), effective: effectiveDatesOf(right), legalBasis: basis,
    sources: (right.sources || []).map((s) => ({ url: s.url, ficheId: String(s.url || '').match(/\/([FNR]\d{2,6})(?:[/?#]|$)/)?.[1] || null, publisher: s.publisher || null, scope: s.scope || null })),
    trace,
    contradictions: (right.conflicts || []).map((c) => ({ fact: c.fact, sources: (c.sources || []).map((s) => ({ id: s.id, quote: s.quote })), status: 'ABSTAIN_UNTIL_EXPERT' })),
  };
}

/** the whole sidecar (deterministic: same register → same bytes) */
export function buildProvenance(register) {
  return { schema: SCHEMA, register: { schema: register.schema, builtAt: register.builtAt, consultedAt: register.consultedAt },
    statement: 'Trace loi → règle produite mécaniquement depuis le registre D11 : références juridiques et sources citées par le registre uniquement (lecture d’ingénierie, jamais une validation). OWNER_VALIDATED ≠ EXPERT_VALIDATED ; seule une revue experte nommée (scripts/d11-review.mjs) valide une règle.',
    rights: (register.rights || []).map(provenanceOf) };
}

/** invariants a test and the D11 status command check; @returns {string[]} violations */
export function provenanceViolations(register, sidecar) {
  const v = [];
  const byId = new Map((register.rights || []).map((r) => [r.id, r]));
  for (const p of sidecar?.rights || []) {
    const r = byId.get(p.id);
    if (!r) { v.push(`${p.id}: not in the register`); continue; }
    if (p.ruleVersion !== ruleVersion(r)) v.push(`${p.id}: stale ruleVersion (run scripts/rules-provenance.mjs)`);
    if (p.expertValidated && r.status !== 'EXPERT_VALIDATED') v.push(`${p.id}: expertValidated without EXPERT_VALIDATED`);
    if (r.status === 'OWNER_VALIDATED' && (p.expertValidated || p.review?.kind !== 'OWNER')) v.push(`${p.id}: OWNER_VALIDATED shown as expert`);
    for (const t of p.trace || []) {
      const cond = (r.conditions || []).find((c) => c.fact === t.fact);
      if (!cond) { v.push(`${p.id}/${t.fact}: trace of no condition`); continue; }
      for (const ref of t.legalRefs) if (!legalRefsIn(cond.text).includes(ref)) v.push(`${p.id}/${t.fact}: ${ref} not quoted by the register`);
      if (!t.sourceFiche) v.push(`${p.id}/${t.fact}: no source`);
    }
    for (const s of p.sources || []) if (!(r.sources || []).some((x) => x.url === s.url)) v.push(`${p.id}: source ${s.url} not cited by the register`);
  }
  for (const id of byId.keys()) if (!(sidecar?.rights || []).some((p) => p.id === id)) v.push(`${id}: missing from the provenance`);
  return v;
}
