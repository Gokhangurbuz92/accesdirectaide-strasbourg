/**
 * R11-M (owner programme 01/12/2026: directive 01 §9 PRO-07, addendum 02 §6, directive 03 §13 / §17; register D1-§9-01 … D1-§9-18, D2-§6-01 … 04,
 * D3-§13-01, D3-§17-01) — the versioned metric dictionary: data/reference/metrics.v1.json (schema ada.metric-dictionary/1), read once, validated by
 * validateMetricDictionary (the unit gate runs it on every change) and used by api/_services/outcome-metrics.js, which refuses to compute a metric the
 * dictionary does not define. Human version: CONTROL/master/completion/RESEARCH_TO_IMPLEMENTATION_2026-12-01/METRIC_DICTIONARY_AND_DISCLOSURE.md.
 *
 * The observatory registry (api/lib/observatory-metrics.js) stays the PUBLISHING registry of the territory statistics; every one of its entries is
 * mirrored here as `obs.<id>` with the same status, so there is one dictionary and no parallel metric store.
 */
import fs from 'node:fs';
import path from 'node:path';
import { METRICS as OBSERVATORY_METRICS } from './observatory-metrics.js';
import { FAMILIES as DEMAND_SIGNAL_FAMILIES } from './demand-signals.js';

/** R12 (B17): the anonymous demand signals of drizzle/0062 (api/lib/demand-signals.js) — each one is mirrored as `sig.<signal>` (one dictionary) */
const DEMAND_SIGNALS = Object.freeze(Object.values(DEMAND_SIGNAL_FAMILIES).flat());

/** @typedef {{ id: string, version: number, status: string, level: string, unit: string | null, dimension: string, label: string, definition: string, numerator: string,
 *   denominator: string | null, cohort: string, period: string, dedup: string, exclusions: string, unknownHandling: string, disclosure: { level: string, minCell?: number,
 *   minRespondents?: number, distributionMin?: { median: number, p90: number } } & Record<string, any>, owner: string, sources: string[], isNot: string,
 *   respondentsSeparate?: boolean, observatoryId?: string, demandSignal?: string }} MetricDef */
/** @typedef {{ schema: string, version: string, units: string[], levels: string[], statuses: string[], dimensions: string[], rules: Record<string, any>, metrics: MetricDef[] }} MetricDictionary */

/** @type {MetricDictionary | null} */ let cached = null;

/** @param {string} [root] @returns {MetricDictionary} */
export function metricDictionary(root = process.cwd()) {
  if (!cached) cached = JSON.parse(fs.readFileSync(path.join(root, 'data/reference/metrics.v1.json'), 'utf8'));
  return /** @type {MetricDictionary} */ (cached);
}

const REQUIRED = /** @type {const} */ (['id', 'version', 'status', 'level', 'dimension', 'label', 'definition', 'numerator', 'cohort', 'period', 'dedup', 'exclusions', 'unknownHandling', 'disclosure', 'owner', 'sources', 'isNot']);
const ID = /^[a-z]+(\.[a-z_]+)+$/;
/** levels that never leave the organisation: a territory figure must be built only from the observatory mechanisms. R12: PLATFORM = the ADA
 * administration's own operating figures (editorial console), internal like STRUCTURE */
const INTERNAL_LEVELS = ['CASE', 'CASELOAD', 'STRUCTURE', 'PLATFORM'];

/**
 * Every rule a definition must satisfy. Returns the list of problems (empty = valid).
 * @param {MetricDictionary} dict @param {{ observatory?: ReadonlyArray<{ id: string, status: string }>, demandSignals?: ReadonlyArray<string> }} [opts]
 */
export function validateMetricDictionary(dict, { observatory = OBSERVATORY_METRICS, demandSignals = DEMAND_SIGNALS } = {}) {
  const errors = [];
  if (!dict || dict.schema !== 'ada.metric-dictionary/1') return ['schema must be ada.metric-dictionary/1'];
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (!/^\d+\.\d+\.\d+$/.test(String(dict.version))) errors.push('version must be semver');
  const seen = new Set();
  for (const m of dict.metrics || []) {
    const at = `metric ${m?.id || '?'}`;
    for (const f of REQUIRED) if (m?.[f] === undefined || m?.[f] === '') errors.push(`${at}: missing ${f}`);
    if (!ID.test(String(m.id))) errors.push(`${at}: id must look like level.name`);
    if (seen.has(m.id)) errors.push(`${at}: duplicate id`);
    seen.add(m.id);
    if (!Number.isInteger(m.version) || m.version < 1) errors.push(`${at}: version must be an integer ≥ 1`);
    if (!dict.statuses.includes(m.status)) errors.push(`${at}: unknown status ${m.status}`);
    if (!dict.levels.includes(m.level)) errors.push(`${at}: unknown level ${m.level}`);
    if (!dict.dimensions.includes(m.dimension)) errors.push(`${at}: unknown dimension ${m.dimension}`);
    if (m.status !== 'NOT_COMPUTED' && !dict.units.includes(String(m.unit))) errors.push(`${at}: unit ${m.unit} is not a declared unit`);
    if (!dict.levels.includes(m.disclosure?.level)) errors.push(`${at}: unknown disclosure level`);
    if (!Array.isArray(m.sources)) errors.push(`${at}: sources must be a list`);
    // an internal metric is never published; a territory metric is published only through the observatory (an existing PUBLISHED entry)
    if (INTERNAL_LEVELS.includes(m.level) && !['COMPUTED_INTERNAL', 'NOT_COMPUTED'].includes(m.status)) errors.push(`${at}: an internal metric cannot be ${m.status}`);
    if (m.level === 'TERRITORY' && m.status === 'COMPUTED_INTERNAL') errors.push(`${at}: a territory metric is never computed for a screen outside the observatory`);
    // R12: the frozen quarterly grid of the anonymous demand signals (api/lib/demand-signals.js) is the observatoire's second publishing mechanism
    const viaSignals = m.level === 'TERRITORY' && m.demandSignal !== undefined && demandSignals.includes(m.demandSignal) && m.id === `sig.${m.demandSignal}`;
    if (m.demandSignal !== undefined && !viaSignals) errors.push(`${at}: demandSignal must name a known signal as sig.<signal> at TERRITORY level`);
    if (m.status === 'PUBLISHED' && !viaSignals && !observatory.some((o) => o.id === m.observatoryId && o.status === 'PUBLISHED')) errors.push(`${at}: PUBLISHED only through a PUBLISHED observatory metric`);
    if (m.level === 'TERRITORY' && m.status !== 'NOT_COMPUTED' && !(Number(m.disclosure?.minCell) >= 5)) errors.push(`${at}: a territory metric needs minCell ≥ 5`);
    if (m.level === 'TERRITORY' && m.unit === 'PEOPLE') errors.push(`${at}: no cross-organisation count of people (would need central linkage)`);
    // the person's own answers: respondents and eligible are always published apart, and never below the respondent threshold
    if (['CITIZEN_REPORTED_RECEIPT', 'CITIZEN_FEEDBACK'].includes(m.dimension) || m.id.endsWith('_citizen')) {
      if (m.respondentsSeparate !== true) errors.push(`${at}: citizen answers must publish respondents and eligible apart`);
      if (!(Number(m.disclosure?.minRespondents) >= 5)) errors.push(`${at}: citizen answers need minRespondents ≥ 5`);
    }
    if (m.unit === 'HOURS' && !(m.disclosure?.distributionMin && m.disclosure.distributionMin.median >= 5 && m.disclosure.distributionMin.p90 >= 10)) errors.push(`${at}: a distribution needs median ≥ 5 and p90 ≥ 10 observations`);
    if (/\b(caus|effect of ADA|thanks to ADA|grâce à ADA)/i.test(String(m.definition))) errors.push(`${at}: no causal wording`);
  }
  // every observatory entry is mirrored with the same status (one dictionary)
  for (const o of observatory) {
    const mirror = (dict.metrics || []).find((m) => m.observatoryId === o.id);
    if (!mirror) errors.push(`observatory metric ${o.id} is not in the dictionary`);
    else if (mirror.status !== o.status) errors.push(`observatory metric ${o.id}: status ${mirror.status} ≠ ${o.status}`);
  }
  for (const signal of demandSignals) {
    const mirror = (dict.metrics || []).find((m) => m.demandSignal === signal);
    if (!mirror) errors.push(`demand signal ${signal} is not in the dictionary`);
    else if (Number(mirror.disclosure?.minCell) < 5) errors.push(`demand signal ${signal}: minCell must be ≥ 5`);
  }
  if (dict.rules?.noCausalClaims !== true) errors.push('rules.noCausalClaims must be true');
  if (!(Number(dict.rules?.smallCell) >= 5)) errors.push('rules.smallCell must be ≥ 5');
  return errors;
}

/** One definition by id; throws for an unknown id (a computation never runs for an undefined metric). @param {string} id @returns {MetricDef} */
export function metricDef(id) {
  const m = metricDictionary().metrics.find((x) => x.id === id);
  if (!m) throw new Error(`metric-dictionary: no definition for ${id}`);
  return m;
}

/** What a screen shows beside a value: the definition fields (never data). @param {string[]} ids */
export function definitionsOf(ids) {
  return Object.fromEntries(ids.map((id) => {
    const m = metricDef(id);
    return [id, { version: m.version, label: m.label, unit: m.unit, definition: m.definition, denominator: m.denominator, period: m.period, unknownHandling: m.unknownHandling, isNot: m.isNot, level: m.disclosure.level }];
  }));
}
