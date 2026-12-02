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

/** @typedef {{ n: number, set: Set<string> }} Cell  a count and the DISTINCT people behind it (person keys never leave the server) */

/**
 * Disclosure control of one breakdown whose total is known to the reader (owner decision 02/12/2026 §1 « Statistical protection »):
 *   primary      a cell with a positive count and fewer than k DISTINCT people is masked (k counts people, never events);
 *   complement   while fewer than two cells are masked, or the masked cells together cover fewer than k distinct people (their sum is the known total
 *                minus the published cells), the smallest published positive cell is masked too;
 *   exhaustion   when no published positive cell is left, every cell — zeros included — is masked and `totalMasked` is set: the caller must then
 *                withhold the total as well (a zero next to a masked cell would otherwise give that cell back).
 * A null cell (a family not measured here) is left aside. Returns the published cells (null = masked), the masked codes and `totalMasked`.
 * The threshold alone is not proof of anonymity: it is the first of several rules (complement, denominators, one time grain, no running period).
 * `forced` lists cells already masked elsewhere (e.g. by another linked group): they start masked and count in the union.
 * @param {Record<string, Cell | null>} cells @param {number} [k] @param {{ zeroIsSafe?: boolean, forced?: Iterable<string> }} [opts]
 * @returns {{ cells: Record<string, number | null>, masked: string[], totalMasked: boolean }}
 */
export function protectCells(cells, k = 5, { zeroIsSafe = true, forced = [] } = {}) {
  const entries = /** @type {Array<[string, Cell]>} */ (Object.entries(cells).filter(([, v]) => v));
  const masked = new Set([...forced].filter((c) => cells[c]));
  for (const [c, v] of entries) if ((v.n > 0 && v.set.size < k) || (v.n === 0 && !zeroIsSafe)) masked.add(c);
  const union = () => { const u = new Set(); for (const c of masked) for (const p of /** @type {Cell} */ (cells[c]).set) u.add(p); return u.size; };
  let totalMasked = false;
  while ([...masked].some((c) => /** @type {Cell} */ (cells[c]).n > 0) && (masked.size < 2 || union() < k)) {
    const next = entries.filter(([c, v]) => !masked.has(c) && v.n > 0).sort((a, b) => a[1].n - b[1].n || (a[0] < b[0] ? -1 : 1))[0];
    if (!next) { totalMasked = true; for (const [c] of entries) masked.add(c); break; }
    masked.add(next[0]);
  }
  /** @type {Record<string, number | null>} */ const out = {};
  for (const [c, v] of Object.entries(cells)) out[c] = !v || masked.has(c) ? null : v.n;
  return { cells: out, masked: [...masked], totalMasked };
}

/** a cell whose people are unknown: each counted item is taken as a distinct person (only for pure counts; the pilotage always passes real people) */
const syntheticCell = (/** @type {string} */ code, /** @type {number} */ n) => ({ n, set: new Set(Array.from({ length: Math.max(0, n) }, (_, i) => `${code}#${i}`)) });

/**
 * Small-cell suppression of one breakdown (code → count) with the complement of protectCells. `persons` (code → Set of person keys) gives the distinct
 * people of each cell; without it each item counts as one person. Returns { cells, masked, publishedTotal, totalMasked } — publishedTotal is the sum of
 * PUBLISHED cells only.
 * @param {Record<string, number>} counts @param {number} [k] @param {{ zeroIsSafe?: boolean, persons?: Record<string, Set<string>> | null }} [opts]
 */
export function suppressBreakdown(counts, k = 5, { zeroIsSafe = true, persons = null } = {}) {
  const cells = Object.fromEntries(Object.entries(counts).map(([c, n]) => [c, persons?.[c] instanceof Set ? { n, set: persons[c] } : syntheticCell(c, n)]));
  const r = protectCells(cells, k, { zeroIsSafe });
  return { cells: r.cells, masked: r.masked.length, publishedTotal: Object.values(r.cells).reduce((/** @type {number} */ a, v) => a + (v ?? 0), 0), totalMasked: r.totalMasked };
}

/**
 * The person's own answers (receipt, goal, feedback): eligible, respondents and non-respondents ALWAYS apart; the distribution only from `minRespondents`
 * DISTINCT respondents (below: withheld entirely, never a share of one or two people), its cells protected by protectCells (k distinct people, complement);
 * if the complement exhausts the cells the distribution is withheld. Shares are given among respondents AND among the eligible, separately (D1-§9-11);
 * a non-respondent is « sans réponse », never « non reçu ».
 * @param {{ eligible: number, counts: Record<string, number>, persons?: Record<string, Set<string>> | null }} input @param {{ k?: number, minRespondents?: number }} [opts]
 */
export function respondentView({ eligible, counts, persons = null }, { k = 5, minRespondents = 5 } = {}) {
  const respondents = Object.values(counts).reduce((a, b) => a + b, 0);
  const base = { eligible, respondents, nonRespondents: Math.max(0, eligible - respondents) };
  const people = persons ? new Set(Object.values(persons).flatMap((s) => [...s])).size : respondents;
  const none = { ...base, withheld: true, cells: null, shareOfRespondents: null, shareOfEligible: null };
  if (people < minRespondents) return none;
  const { cells, totalMasked } = suppressBreakdown(counts, k, { persons });
  if (totalMasked) return none;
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
