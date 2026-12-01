/**
 * R11-M (directive 01 §9; register D1-§9-03, D1-§9-05, D1-§9-06, D1-§9-09, D1-§9-11, D1-§9-12) — pure rules shared by the case view and the
 * structure measurement (api/_services/outcome-metrics.js). No database, no import.
 *
 * Effective observation. OutcomeObservation is append-only: a correction is a new row pointing at the corrected one (correctionOfId). A row stops being
 * effective only when a row of the SAME source corrects it — a professional's row pointing at the person's statement never erases it (since R11-M the
 * service refuses that write; older rows keep this reading). Among the effective rows the latest observation per (episode, goal, dimension, source,
 * reference) is the value of that source. Sources are never merged into one status.
 *
 * Disagreement. Two sources disagree when both gave a KNOWN value and the values differ. UNKNOWN and PREFER_NOT_TO_SAY are values, but they neither
 * agree nor disagree. The professional's « service delivered » and the person's « help received » are compared on their common scale
 * (DELIVERED ~ RECEIVED, PARTLY_DELIVERED ~ PARTLY_RECEIVED, NOT_DELIVERED ~ NOT_RECEIVED); every other service value is not comparable.
 */

/** @typedef {{ id: string, episodeId?: string | null, goalKey?: string | null, dimension: string, valueCode: string, source: string, sourceRef?: string | null, observedAt: any, correctionOfId?: string | null }} Obs */

export const NOT_A_POSITION = Object.freeze(['UNKNOWN', 'PREFER_NOT_TO_SAY']);
const SERVICE_SCALE = Object.freeze({ DELIVERED: 'FULL', PARTLY_DELIVERED: 'PARTIAL', NOT_DELIVERED: 'NONE', RECEIVED: 'FULL', PARTLY_RECEIVED: 'PARTIAL', NOT_RECEIVED: 'NONE' });

const time = (/** @type {any} */ d) => new Date(d).getTime();
/** @param {Obs} o */
const slot = (o) => [o.episodeId || '', o.goalKey || '', o.dimension, o.source, o.sourceRef || ''].join('|');

/** the effective rows: not corrected by a row of the same source; then the latest per (episode, goal, dimension, source, reference) @param {Obs[]} rows @returns {Obs[]} */
export function effectiveObservations(rows) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const corrected = new Set(rows.filter((r) => r.correctionOfId && byId.get(r.correctionOfId)?.source === r.source).map((r) => r.correctionOfId));
  /** @type {Map<string, Obs>} */ const latest = new Map();
  for (const r of rows) {
    if (corrected.has(r.id)) continue;
    const k = slot(r); const cur = latest.get(k);
    if (!cur || time(r.observedAt) > time(cur.observedAt) || (time(r.observedAt) === time(cur.observedAt) && String(r.id) > String(cur.id))) latest.set(k, r);
  }
  return [...latest.values()];
}

/** do two values disagree (both known, different)? @param {string | null | undefined} a @param {string | null | undefined} b */
export function disagree(a, b) {
  if (!a || !b || NOT_A_POSITION.includes(a) || NOT_A_POSITION.includes(b)) return false;
  return a !== b;
}

/** the person's « help received » against the professional's « service delivered » on their common scale; null when not comparable */
export function serviceVersusReceipt(/** @type {string | null | undefined} */ delivered, /** @type {string | null | undefined} */ received) {
  const d = delivered ? SERVICE_SCALE[/** @type {keyof typeof SERVICE_SCALE} */ (delivered)] : null; const r = received ? SERVICE_SCALE[/** @type {keyof typeof SERVICE_SCALE} */ (received)] : null;
  if (!d || !r) return null;
  return d !== r;
}

/**
 * One case: per (episode, goal, dimension, reference) the value of each source, whether they disagree, and per episode the service / receipt comparison.
 * @param {Obs[]} rows
 */
export function caseOutcomeSummary(rows) {
  const eff = effectiveObservations(rows);
  /** @type {Map<string, { episodeId: string | null, goalKey: string | null, dimension: string, sourceRef: string | null, bySource: Record<string, { value: string, at: any, id: string }> }>} */
  const groups = new Map();
  for (const o of eff) {
    const k = [o.episodeId || '', o.goalKey || '', o.dimension, o.sourceRef || ''].join('|');
    const g = groups.get(k) || { episodeId: o.episodeId || null, goalKey: o.goalKey || null, dimension: o.dimension, sourceRef: o.sourceRef || null, bySource: {} };
    g.bySource[o.source] = { value: o.valueCode, at: o.observedAt, id: o.id };
    groups.set(k, g);
  }
  const items = [...groups.values()].map((g) => ({ ...g, disagreement: disagree(g.bySource.PROFESSIONAL?.value, g.bySource.CITIZEN?.value) }));
  /** @type {Record<string, { delivered: string | null, received: string | null, disagreement: boolean | null }>} */
  const episodes = {};
  for (const g of items) {
    if (!g.episodeId) continue;
    const e = episodes[g.episodeId] || { delivered: null, received: null, disagreement: null };
    if (g.dimension === 'SERVICE_DELIVERED' && g.bySource.PROFESSIONAL) e.delivered = g.bySource.PROFESSIONAL.value;
    if (g.dimension === 'CITIZEN_REPORTED_RECEIPT' && g.bySource.CITIZEN) e.received = g.bySource.CITIZEN.value;
    e.disagreement = serviceVersusReceipt(e.delivered, e.received);
    episodes[g.episodeId] = e;
  }
  return { items, episodes, disagreements: items.filter((g) => g.disagreement).length + Object.values(episodes).filter((e) => e.disagreement === true).length };
}

/** linear-interpolation quantile of sorted numbers @param {number[]} xs @param {number} q */
function quantile(xs, q) {
  const pos = (xs.length - 1) * q; const lo = Math.floor(pos); const hi = Math.ceil(pos);
  return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo);
}
/**
 * A duration distribution: n always; the median only from `min.median` values, the 90th percentile only from `min.p90` values (below: null, « too
 * few to say »), rounded to one decimal. Unanswered items are never given a duration (the caller counts them apart).
 * @param {number[]} values @param {{ median: number, p90: number }} [min]
 */
export function distribution(values, min = { median: 5, p90: 10 }) {
  const xs = values.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  const r1 = (/** @type {number} */ v) => Math.round(v * 10) / 10;
  return { n: xs.length, median: xs.length >= min.median ? r1(quantile(xs, 0.5)) : null, p90: xs.length >= min.p90 ? r1(quantile(xs, 0.9)) : null };
}

/**
 * Small-cell suppression of one breakdown (code → count): a cell below k is null; if exactly one cell is masked, the smallest published one is masked
 * too (a known total minus the published cells would give it back). Zero cells are published as zero only when `zeroIsSafe` (an absence is not a
 * person). Returns { cells, masked, publishedTotal } — the total is the sum of PUBLISHED cells only.
 * @param {Record<string, number>} counts @param {number} [k] @param {{ zeroIsSafe?: boolean }} [opts]
 */
export function suppressBreakdown(counts, k = 5, { zeroIsSafe = true } = {}) {
  /** @type {Record<string, number | null>} */ const cells = {};
  for (const [code, n] of Object.entries(counts)) cells[code] = (n === 0 && zeroIsSafe) || n >= k ? n : null;
  const masked = () => Object.values(cells).filter((v) => v === null).length;
  if (masked() === 1) {
    let at = null;
    for (const [code, v] of Object.entries(cells)) if (v !== null && v > 0 && (at === null || v < /** @type {number} */ (cells[at]))) at = code;
    if (at !== null) cells[at] = null;
  }
  return { cells, masked: masked(), publishedTotal: Object.values(cells).reduce((/** @type {number} */ a, v) => a + (v ?? 0), 0) };
}

/**
 * The person's own answers (receipt, goal, feedback): eligible, respondents and non-respondents ALWAYS apart; the distribution only from `minRespondents`
 * respondents (below: withheld entirely, never a share of one or two people), its cells suppressed below k. Shares are given among respondents AND
 * among the eligible, separately (D1-§9-11); a non-respondent is « sans réponse », never « non reçu ».
 * @param {{ eligible: number, counts: Record<string, number> }} input @param {{ k?: number, minRespondents?: number }} [opts]
 */
export function respondentView({ eligible, counts }, { k = 5, minRespondents = 5 } = {}) {
  const respondents = Object.values(counts).reduce((a, b) => a + b, 0);
  const base = { eligible, respondents, nonRespondents: Math.max(0, eligible - respondents) };
  if (respondents < minRespondents) return { ...base, withheld: true, cells: null, shareOfRespondents: null, shareOfEligible: null };
  const { cells } = suppressBreakdown(counts, k);
  const pct = (/** @type {number | null} */ n, /** @type {number} */ d) => (n === null || !d ? null : Math.round((1000 * n) / d) / 10);
  return { ...base, withheld: false, cells,
    shareOfRespondents: Object.fromEntries(Object.entries(cells).map(([c, n]) => [c, pct(n, respondents)])),
    shareOfEligible: Object.fromEntries(Object.entries(cells).map(([c, n]) => [c, pct(n, eligible)])) };
}

/**
 * A CSV cell that a spreadsheet never runs as a formula (a leading equals, plus, minus, at sign, tab or CR is prefixed with a quote) and that keeps its
 * separators.
 * @param {unknown} v
 */
export function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
