/**
 * R12 — VALIDATION of the statistical protection of Pilotage (AIPD R11-2-M § 7, § 11 P1/P2, § 12 residual risks 2–5; owner: « vérification des risques
 * résiduels et validation des protections statistiques ; aucune diffusion externe avant validation de l'anonymisation »).
 *
 * Adversarial, property-based (seeded PRNG, reproducible: SEEDS worlds per property). A synthetic WORLD is a small structure whose real people are known to
 * the test only: each real person may carry an account (a certainly-distinct key « u:… ») and/or other keys (case, dossier, social referral, guest
 * address, the unknown bucket) — several keys may be the SAME real person (residual risk 3). The world's rows are built with the module's own builders
 * (tally, trow, familyTally, answersRow, replyHoursRow: the shapes computeStructure produces), the published table is absTable (the exact code of the
 * ABS CSV), and an INDEPENDENT oracle (plain filters over the world's items) gives the truth of every line. Attacks:
 *   1  primary small cell        every published positive cell has ≥ k REAL distinct people (not keys, not events)
 *   2  complementary suppression an attacker solves the published linear system (breakdowns, linked totals, the interruption cells of the closures,
 *                                eligible = respondents + non-respondents) by interval constraint propagation: no masked cell — and no never-published
 *                                rest of fewer than k real people — is determined exactly or bounded within a range narrower than k
 *   3  differencing              quarter vs running month (never exported), two exports of the same quarter (frozen on the first export), units vs the
 *                                structure (no unit export), two polls of the running month (RESIDUAL, documented: each poll is protected, not their difference)
 *   4  rate, small denominator   a published share's denominator has ≥ k real people; the running month withholds a small denominator
 *   5  distribution              median from 5 values and k people, p90 from 10 (RESIDUAL, documented: a median of an odd count is one actual value)
 *   6  repeated exports          the export budget (PRO_EXPORT, 20 per 10 minutes per user) — tests/unit/r12-pilotage-export-rate-limit.test.js
 * Findings fixed by this suite (they failed on 93e9c2c3): « ref.out.sent − ref.reply_hours.n » gave the unanswered referrals; « out.episodes_closed −
 * out.citizen_receipt.eligibles » gave the closures without an account; uncertain keys (case, dossier, guest, unknown) helped a cell reach k.
 */
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const OPEN = new Set();
vi.mock('../../src/db/index.js', () => ({ db: {} }));
vi.mock('../../api/_utils/capabilities.js', async (orig) => ({ ...(await orig()), capabilityOpen: (name) => OPEN.has(name) }));
vi.mock('../../api/_utils/schema-features.js', async (orig) => ({ ...(await orig()), caseworkSchemaInstalled: async () => true, referralChainSchema: async () => ({ chain: true }) }));
vi.mock('../../api/_services/social-referrals.js', () => ({ socialReferralsAvailable: async () => true }));
vi.mock('../../api/_services/referral-lifecycle.js', () => ({ stalledReferralItems: async () => [], backupManagers: async () => [], replyWindowOf: async () => ({ days: 5, declared: false }) }));
vi.mock('../../api/_services/rdv-allocation.js', () => ({ isAllocationManager: async () => false, fairnessView: async () => ({ status: 500 }) }));
vi.mock('../../api/_services/rdv-booking-config.js', () => ({ readBookingConfig: async () => ({}) }));
vi.mock('../../api/_services/rdv-allocation-indicators.js', () => ({ allocationIndicators: async () => ({ available: false, counts: {} }) }));
vi.mock('../../api/_services/casework-tasks.js', () => ({ stalledSituations: async () => ({ items: [] }) }));
vi.mock('../../api/_services/pro-org.js', () => ({ managerScope: async () => null }));

const M = await import('../../api/_services/outcome-metrics.js');
const O = await import('../../api/lib/outcome-observations.js');
const K = 5;
const SEEDS = 400;

/* ------------------------------------------------------------------------------------------------------------------------- the synthetic world */
/** mulberry32: a small seeded PRNG (reproducible worlds without a dependency) */
function prng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const INTERRUPTIONS = [...M.INTERRUPTION_REASONS];
const hidden = (r, key, value) => Object.defineProperty(r, key, { value, enumerable: false, configurable: true });

/**
 * A world: R real people (few: small cells are the point), some with an account. An item's key is the person's account most of the time when they have
 * one, otherwise (or sometimes even then: the same person counted twice across families) a case / dossier / social-referral / guest key or the unknown
 * bucket. `real` maps every key to its real person (an uncertain key may be anyone's, the unknown bucket is ONE person: the worst case for the check).
 */
function world(seed, { accountShare = null } = {}) {
  const rnd = prng(seed);
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const R = int(2, 28);
  const share = accountShare ?? rnd();
  const account = Array.from({ length: R }, () => rnd() < share);
  const real = new Map([['?', int(0, R - 1)]]);
  const key = (family) => {
    const i = int(0, R - 1);
    if (account[i] && rnd() < 0.8) { real.set(`u:${i}`, i); return `u:${i}`; }
    if (rnd() < 0.1) return '?';
    const k = `${family}:${int(0, 2 * R)}`;
    if (!real.has(k)) real.set(k, i);   // an uncertain key keeps its first person: it may well be someone who also has an account
    return k;
  };
  const accountKey = () => { const ids = account.map((a, i) => (a ? i : -1)).filter((i) => i >= 0); if (!ids.length) return null; const i = pick(ids); real.set(`u:${i}`, i); return `u:${i}`; };
  const n = (max) => int(0, max);
  const appts = Array.from({ length: n(26) }, () => ({ p: key(rnd() < 0.5 ? 'guest' : 'case'), st: pick(['done', 'done', 'no_show', 'nr']) }));
  const requests = Array.from({ length: n(26) }, () => ({ p: accountKey(), refused: rnd() < 0.3 ? pick(['NO_SLOT', 'OUT_OF_SCOPE', 'OTHER']) : null })).filter((x) => x.p);
  for (const x of requests) x.expired = !x.refused && rnd() < 0.2;
  const contacts = Array.from({ length: n(26) }, () => ({ p: key('case'), channel: pick(['PHONE', 'IN_PERSON', 'VIDEO']) }));
  const ref = (side) => Array.from({ length: n(26) }, () => {
    const fam = rnd() < 0.6 ? 'pro' : 'social';
    const outcome = pick(['ACCEPTED', 'DECLINED', 'EXPIRED', 'PENDING']);
    return { p: key(fam === 'pro' ? 'dossier' : 'sref'), fam, side, outcome, rc: pick(['NO_CAPACITY', 'NOT_ELIGIBLE', 'OTHER']),
      answered: outcome === 'ACCEPTED' || outcome === 'DECLINED' || rnd() < 0.3, hours: Math.round(rnd() * 2000) / 10, root: rnd() < 0.8 };
  });
  const out = ref('out'); const inn = ref('in');
  const closed = Array.from({ length: n(26) }, () => {
    const p = key('case'); const eligible = p.startsWith('u:');
    return { p, reason: pick([...INTERRUPTIONS, 'GOALS_MET', 'GOALS_MET', 'GOALS_PARTLY_MET', 'ONE_OFF_DONE']), eligible,
      answer: eligible && rnd() < 0.7 ? pick(['RECEIVED', 'PARTLY_RECEIVED', 'NOT_RECEIVED']) : null };
  });
  const apps = Array.from({ length: n(20) }, () => ({ p: key('case'), code: pick(['SUBMITTED_WITH_HELP', 'AWAITING_RESPONSE', 'SUBMITTED_BY_PERSON']) }));
  const official = Array.from({ length: n(14) }, () => ({ p: key('case'), code: pick(['GRANTED', 'REFUSED', 'PARTLY_GRANTED']) }));
  return { R, real, appts, requests, contacts, out, inn, closed, apps, official };
}

/** the rows computeStructure would produce for this world (same builders, same ids, same hidden people) */
function rowsOf(w) {
  const T = M.tally;
  const fam = (id, list) => { const r = M.trow(id, 'referrals', M.familyTally(T(list.filter((x) => x.fam === 'pro')), T(list.filter((x) => x.fam === 'social')))); hidden(r, '_family', true); return r; };
  const past = T(w.appts);
  const o = (f) => w.out.filter(f); const i = (f) => w.inn.filter(f);
  const answered = o((x) => x.answered);
  return [
    M.trow('req.received', 'requests', T(w.requests)),
    M.trow('req.refused_by_reason', 'requests', T(w.requests.filter((x) => x.refused), (x) => x.refused)),
    M.trow('req.expired', 'requests', T(w.requests.filter((x) => x.expired))),
    M.trow('att.appointments_past', 'attendance', past),
    M.trow('att.attended', 'attendance', T(w.appts.filter((x) => x.st === 'done')), {}, past),
    M.trow('att.no_show', 'attendance', T(w.appts.filter((x) => x.st === 'no_show')), {}, past),
    M.trow('att.not_recorded', 'attendance', T(w.appts.filter((x) => x.st === 'nr')), {}, past),
    M.trow('att.interventions_held', 'attendance', T(w.contacts, (x) => x.channel)),
    fam('ref.out.sent', w.out), fam('ref.out.acknowledged', answered), fam('ref.out.accepted', o((x) => x.outcome === 'ACCEPTED')),
    M.trow('ref.out.declined', 'referrals', T(o((x) => x.outcome === 'DECLINED'), (x) => x.rc)), fam('ref.out.expired', o((x) => x.outcome === 'EXPIRED')),
    M.trow('ref.out.chains', 'referrals', T(o((x) => x.root))),
    fam('ref.in.received', w.inn), M.trow('ref.in.accepted', 'referrals', T(i((x) => x.outcome === 'ACCEPTED'))),
    M.trow('ref.in.declined', 'referrals', T(i((x) => x.outcome === 'DECLINED'), (x) => x.rc)), M.trow('ref.in.expired', 'referrals', T(i((x) => x.outcome === 'EXPIRED'))),
    M.replyHoursRow({ answered: answered.map((x) => x.hours), people: answered.map((x) => ({ p: x.p })), unanswered: w.out.length - answered.length }),
    M.trow('out.episodes_closed', 'outcomes', T(w.closed, (x) => x.reason)),
    M.trow('out.interruptions', 'outcomes', T(w.closed.filter((x) => INTERRUPTIONS.includes(x.reason)), (x) => x.reason, INTERRUPTIONS)),
    M.answersRow('out.citizen_receipt', w.closed.filter((x) => x.eligible).map((x) => ({ p: x.p, code: x.answer })), K),
    M.trow('out.applications', 'outcomes', T(w.apps, (x) => x.code)),
    M.trow('out.official_responses', 'outcomes', T(w.official, (x) => x.code)),
  ];
}

/** the independent oracle: the items behind each indicator (and its code cells), and the never-published rest of each linked group */
function oracle(w) {
  const o = (f) => w.out.filter(f); const i = (f) => w.inn.filter(f);
  const byCode = (list, codeOf) => ({ list, codeOf });
  const ind = {
    'req.received': byCode(w.requests), 'req.refused_by_reason': byCode(w.requests.filter((x) => x.refused), (x) => x.refused), 'req.expired': byCode(w.requests.filter((x) => x.expired)),
    'att.appointments_past': byCode(w.appts), 'att.attended': byCode(w.appts.filter((x) => x.st === 'done')), 'att.no_show': byCode(w.appts.filter((x) => x.st === 'no_show')),
    'att.not_recorded': byCode(w.appts.filter((x) => x.st === 'nr')), 'att.interventions_held': byCode(w.contacts, (x) => x.channel),
    'ref.out.sent': byCode(w.out), 'ref.out.acknowledged': byCode(o((x) => x.answered)), 'ref.out.accepted': byCode(o((x) => x.outcome === 'ACCEPTED')),
    'ref.out.declined': byCode(o((x) => x.outcome === 'DECLINED'), (x) => x.rc), 'ref.out.expired': byCode(o((x) => x.outcome === 'EXPIRED')), 'ref.out.chains': byCode(o((x) => x.root)),
    'ref.in.received': byCode(w.inn), 'ref.in.accepted': byCode(i((x) => x.outcome === 'ACCEPTED')), 'ref.in.declined': byCode(i((x) => x.outcome === 'DECLINED'), (x) => x.rc),
    'ref.in.expired': byCode(i((x) => x.outcome === 'EXPIRED')), 'ref.reply_hours': byCode(o((x) => x.answered)),
    'out.episodes_closed': byCode(w.closed, (x) => x.reason), 'out.interruptions': byCode(w.closed.filter((x) => INTERRUPTIONS.includes(x.reason)), (x) => x.reason),
    'out.citizen_receipt': byCode(w.closed.filter((x) => x.eligible), (x) => x.answer ?? 'SANS_REPONSE'),
    'out.applications': byCode(w.apps, (x) => x.code), 'out.official_responses': byCode(w.official, (x) => x.code),
  };
  const truth = (items) => ({ n: items.length, real: new Set(items.map((x) => w.real.get(x.p))) });
  /** the items of one published line */
  const line = (id, detail) => {
    const d = ind[id];
    if (id === 'out.citizen_receipt') {
      if (detail === 'eligibles') return truth(d.list);
      if (detail === 'repondants') return truth(d.list.filter((x) => x.answer));
      return truth(d.list.filter((x) => x.answer === detail));
    }
    if (['total', 'n'].includes(detail)) return truth(d.list);
    return truth(d.list.filter((x) => String(d.codeOf(x)) === detail));
  };
  /** the never-published rest of a linked group: the total's items in none of its parts */
  const rest = (g) => {
    const parts = new Set(g.parts.flatMap((id) => (id === 'out.citizen_receipt' || id === 'out.citizen_feedback' ? ind['out.citizen_receipt'].list : ind[id]?.list || [])));
    return truth(ind[g.total].list.filter((x) => !parts.has(x)));
  };
  const nonRespondents = truth(ind['out.citizen_receipt'].list.filter((x) => !x.answer));
  return { line, rest, nonRespondents };
}

const table = (w) => M.absTable({ smallCell: K, rows: rowsOf(w) });
const NUMERIC = (x) => !['mediane', 'p90', 'reponses'].includes(x.detail);

/* ------------------------------------------------------------------------------------------------------------------------- the attacker's solver */
/**
 * The subset relations a reader of the dictionary knows — written HERE, independently of the code's LINKED_TOTALS (an attacker does not ask the code
 * which relations it protects). Each part counts a subset of its total's items in the same period.
 */
const KNOWN_SUBSETS = Object.freeze([
  { total: 'att.appointments_past', parts: ['att.attended', 'att.no_show', 'att.not_recorded'], exact: true },
  { total: 'ref.out.sent', parts: ['ref.out.accepted', 'ref.out.declined', 'ref.out.expired'] },
  { total: 'ref.out.sent', parts: ['ref.out.acknowledged'] },
  { total: 'ref.out.sent', parts: ['ref.out.chains'] },
  { total: 'ref.out.sent', parts: ['ref.reply_hours'] },
  { total: 'ref.in.received', parts: ['ref.in.accepted', 'ref.in.declined', 'ref.in.expired'] },
  { total: 'out.episodes_closed', parts: ['out.interruptions'] },
  { total: 'out.episodes_closed', parts: ['out.citizen_receipt'] },
  { total: 'req.received', parts: ['req.refused_by_reason'] },
  { total: 'req.received', parts: ['req.expired'] },
]);
/**
 * What an attacker knows from one published table, as linear equations Σ coef·var = 0 over non-negative integer unknowns: every published value is a
 * constant, every masked line an unknown, and the never-published quantities (the rest of each linked group, the non-respondents, the linked parts that
 * are not exported) unknowns too. The relations are the ones a reader of the dictionary knows: a breakdown sums to its total; a linked group's parts are
 * subsets of its total (exactly: past = attended + no-show + not recorded); the interruption cells ARE the closure cells of the same reasons;
 * eligible = respondents + non-respondents and respondents = Σ answers.
 */
function attackerSystem(tab) {
  const vars = new Map(); const eqs = [];
  const v = (name, lo = 0, hi = Infinity, extra = {}) => { if (!vars.has(name)) vars.set(name, { lo, hi, ...extra }); return name; };
  const lineOf = new Map(tab.filter(NUMERIC).map((x) => [`${x.id}|${x.detail}`, x]));
  for (const [name, x] of lineOf) {
    if (x.status === 'PUBLIE') v(name, Number(x.value), Number(x.value), { line: x });
    else if (x.status === 'MASQUE') v(name, 0, Infinity, { line: x, masked: true });
  }
  const has = (name) => vars.has(name);
  const ids = [...new Set(tab.map((x) => x.id))];
  // a breakdown sums to its total (the codes listed are all the codes of the breakdown, zeros included)
  for (const id of ids) {
    if (id === 'out.citizen_receipt' || id === 'ref.reply_hours' || !has(`${id}|total`)) continue;
    const codes = tab.filter((x) => x.id === id && x.detail !== 'total').map((x) => `${id}|${x.detail}`).filter(has);
    if (codes.length) eqs.push([[1, `${id}|total`], ...codes.map((c) => [-1, c])]);
  }
  // linked groups: total = Σ parts + rest (rest ≥ 0; exactly 0 for the attendance split)
  KNOWN_SUBSETS.forEach((g, gi) => {
    const tot = `${g.total}|total`; if (!has(tot)) return;
    const parts = g.parts.map((id) => (id === 'ref.reply_hours' ? `${id}|n` : id.startsWith('out.citizen_') ? (id === 'out.citizen_receipt' ? `${id}|eligibles` : v(`hidden:${id}`)) : `${id}|total`))
      .map((name) => (has(name) ? name : v(`hidden:${name}`)));
    const rest = g.exact ? v(`rest:${gi}`, 0, 0) : v(`rest:${gi}`, 0, Infinity, { group: g });
    eqs.push([[1, tot], ...parts.map((p) => [-1, p]), [-1, rest]]);
  });
  // the interruption cells are the closure cells of the same reasons (a reason absent from a published closure breakdown is a known zero)
  if (tab.some((x) => x.id === 'out.episodes_closed' && x.detail !== 'total' && x.status !== 'NON_MESURE') || (has('out.episodes_closed|total') && vars.get('out.episodes_closed|total').hi === 0)) {
    const closedCell = (rsn) => (has(`out.episodes_closed|${rsn}`) ? `out.episodes_closed|${rsn}` : v(`zero:${rsn}`, 0, 0));
    for (const rsn of INTERRUPTIONS) if (has(`out.interruptions|${rsn}`)) eqs.push([[1, `out.interruptions|${rsn}`], [-1, closedCell(rsn)]]);
    if (has('out.interruptions|total')) eqs.push([[1, 'out.interruptions|total'], ...INTERRUPTIONS.map((rsn) => [-1, closedCell(rsn)])]);
  }
  // the person's answers: eligible = respondents + non-respondents; respondents = Σ answers
  if (has('out.citizen_receipt|eligibles') && has('out.citizen_receipt|repondants')) {
    eqs.push([[1, 'out.citizen_receipt|eligibles'], [-1, 'out.citizen_receipt|repondants'], [-1, v('hidden:SANS_REPONSE', 0, Infinity, { nonRespondents: true })]]);
    const codes = tab.filter((x) => x.id === 'out.citizen_receipt' && !['eligibles', 'repondants', 'reponses'].includes(x.detail)).map((x) => `out.citizen_receipt|${x.detail}`);
    if (codes.length) eqs.push([[1, 'out.citizen_receipt|repondants'], ...codes.map((c) => [-1, c])]);
  }
  return { vars, eqs };
}
/** interval constraint propagation to a fixpoint (sound: every bound holds for every solution; integers) */
function propagate({ vars, eqs }) {
  for (let it = 0; it < 1000; it += 1) {
    let changed = false;
    for (const eq of eqs) {
      for (const [cj, xj] of eq) {
        let lo = 0; let hi = 0;
        for (const [ci, xi] of eq) {
          if (xi === xj) continue;
          const b = vars.get(xi); const a1 = -ci * b.lo; const a2 = -ci * b.hi;
          lo += Math.min(a1, a2); hi += Math.max(a1, a2);
        }
        const [nlo, nhi] = cj > 0 ? [lo / cj, hi / cj] : [hi / cj, lo / cj];
        const x = vars.get(xj);
        const l = Math.ceil(nlo - 1e-9); const h = Math.floor(nhi + 1e-9);
        if (l > x.lo) { x.lo = l; changed = true; }
        if (h < x.hi) { x.hi = h; changed = true; }
      }
    }
    if (!changed) return vars;
  }
  return vars;
}

/* ------------------------------------------------------------------------------------------------------------------------- 1 + 2 + B: property tests */
describe('attack 1 — primary small cells: every published positive cell has ≥ k REAL distinct people', () => {
  it(`${SEEDS} random worlds: no published cell under k real people; every published value is the true one; masked cells are empty, never « <5 »`, () => {
    let published = 0; let masked = 0;
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const w = world(seed); const tab = table(w); const t = oracle(w);
      for (const x of tab.filter(NUMERIC)) {
        if (x.status === 'MASQUE') { masked += 1; expect(x.value, `${seed} ${x.id} ${x.detail}`).toBe(''); continue; }
        if (x.status !== 'PUBLIE') continue;
        const truth = t.line(x.id, x.detail);
        expect(Number(x.value), `seed ${seed}: ${x.id} ${x.detail} is the true value`).toBe(truth.n);
        if (truth.n > 0) { published += 1; expect(truth.real.size, `seed ${seed}: ${x.id} ${x.detail} = ${x.value} from ${truth.real.size} real people`).toBeGreaterThanOrEqual(K); }
      }
      expect(JSON.stringify(tab)).not.toMatch(/<\s*5|u:|case:|dossier:|sref:|guest:/);
    }
    expect(published).toBeGreaterThan(SEEDS);   // the worlds are not all masked: the property is exercised on published cells
    expect(masked).toBeGreaterThan(SEEDS);
  });

  it('residual risk 3 (same person counted twice): 7 keys of 3 real people — 3 accounts and 4 cases / guests of the SAME people — never publish', () => {
    const items = [{ p: 'u:1' }, { p: 'u:2' }, { p: 'u:3' }, { p: 'case:a' }, { p: 'case:b' }, { p: 'guest:c' }, { p: '?' }];
    const t = M.tally(items);
    expect(t.n).toBe(7); expect(t.set.size).toBe(3);   // only the accounts count toward k
    const tab = M.absTable({ smallCell: K, rows: [M.trow('att.interventions_held', 'attendance', M.tally(items.map((x) => ({ ...x, c: 'PHONE' })), (x) => x.c))] });
    expect(tab.find((x) => x.detail === 'total')).toMatchObject({ value: '', status: 'MASQUE' });
    // five ACCOUNTS (five different people for certain) publish, whatever else is counted beside them
    const five = M.tally([...items, { p: 'u:4' }, { p: 'u:5' }]);
    expect(M.absTable({ smallCell: K, rows: [M.trow('att.interventions_held', 'attendance', five)] })[0]).toMatchObject({ value: 9, status: 'PUBLIE' });
  });

  it('worlds without any account: nothing is published (the conservative rule costs utility, never anonymity)', () => {
    for (let seed = 1; seed <= 50; seed += 1) {
      const tab = table(world(seed, { accountShare: 0 }));
      for (const x of tab.filter((y) => y.status === 'PUBLIE')) expect(Number(x.value), `${seed} ${x.id} ${x.detail}`).toBe(0);
    }
  });
});

describe('attack 2 — recovering a masked cell from row / column totals and linked totals (interval audit)', () => {
  it(`${SEEDS} random worlds: no masked cell, no small never-published rest and no small non-respondent count is determined or bounded narrower than k`, () => {
    let audited = 0; let restsAudited = 0;
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const w = world(seed); const tab = table(w); const t = oracle(w);
      const vars = propagate(attackerSystem(tab));
      for (const [name, x] of vars) {
        let truth = null; let sensitive = false;
        if (x.masked) { truth = t.line(x.line.id, x.line.detail); sensitive = true; }
        else if (x.group) { truth = t.rest(x.group); sensitive = truth.n > 0 && truth.real.size < K; }
        else if (x.nonRespondents) { truth = t.nonRespondents; sensitive = truth.n > 0 && truth.real.size < K; }
        if (!truth) continue;
        // the solver is sound: the truth always lies within the attacker's bounds (else the model of the attacker would be wrong)
        expect(truth.n >= x.lo && truth.n <= x.hi, `seed ${seed}: ${name} truth ${truth.n} outside [${x.lo}, ${x.hi}]`).toBe(true);
        if (!sensitive) continue;
        if (x.masked) audited += 1; else restsAudited += 1;
        expect(x.hi - x.lo, `seed ${seed}: ${name} (truth ${truth.n}, ${truth.real.size} real people) bounded to [${x.lo}, ${x.hi}]`).toBeGreaterThanOrEqual(K);
      }
    }
    expect(audited).toBeGreaterThan(SEEDS);
    expect(restsAudited).toBeGreaterThan(SEEDS / 4);
  });

  it('finding 1 (fixed): « sent − answered » gave the unanswered referrals — the reply-time n is a linked part of ref.out.sent', () => {
    // 12 referrals of 12 account holders, 11 answered: publishing sent = 12 AND n = 11 would name the one unanswered referral
    const out = Array.from({ length: 12 }, (_, i) => ({ p: `u:${i}`, fam: 'pro' }));
    const ans = out.slice(0, 11);
    const sent = M.trow('ref.out.sent', 'referrals', M.familyTally(M.tally(out), null)); hidden(sent, '_family', true);
    const tab = M.absTable({ smallCell: K, rows: [sent, M.replyHoursRow({ answered: ans.map((_, i) => i + 1), people: ans, unanswered: 1 })] });
    expect(tab.find((x) => x.id === 'ref.out.sent')).toMatchObject({ value: 12, status: 'PUBLIE' });
    expect(tab.filter((x) => x.id === 'ref.reply_hours').map((x) => [x.detail, x.status])).toEqual([['n', 'MASQUE'], ['mediane', 'MASQUE'], ['p90', 'MASQUE']]);
    expect(M.LINKED_TOTALS).toContainEqual({ total: 'ref.out.sent', parts: ['ref.reply_hours'] });
  });

  it('every subset relation the attacker knows is protected by the code as a linked total (the attacker model is written independently)', () => {
    for (const g of KNOWN_SUBSETS) expect(M.LINKED_TOTALS, `${g.total} ⊇ ${g.parts}`).toContainEqual({ total: g.total, parts: g.parts });
  });

  it('finding 2 (fixed): « closed − eligible » gave the closures without an account — the eligible people are a linked part of out.episodes_closed', () => {
    const closed = [...Array.from({ length: 9 }, (_, i) => ({ p: `u:${i}`, reason: 'GOALS_MET' })), { p: 'case:x', reason: 'GOALS_MET' }];
    const rows = [M.trow('out.episodes_closed', 'outcomes', M.tally(closed, (x) => x.reason)),
      M.answersRow('out.citizen_receipt', closed.filter((x) => x.p.startsWith('u:')).map((x, i) => ({ p: x.p, code: i < 6 ? 'RECEIVED' : null })), K)];
    const tab = M.absTable({ smallCell: K, rows });
    expect(tab.find((x) => x.id === 'out.episodes_closed' && x.detail === 'total')).toMatchObject({ value: 10, status: 'PUBLIE' });
    expect(tab.find((x) => x.id === 'out.citizen_receipt' && x.detail === 'eligibles')).toMatchObject({ value: '', status: 'MASQUE' });
    expect(tab.filter((x) => x.id === 'out.citizen_receipt')).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------------------------------------------------------------- 4 + 5 */
describe('attack 4 — a rate with a small denominator', () => {
  it(`${SEEDS} worlds: a share's denominator is published only on a published line whose denominator has ≥ k real people`, () => {
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const w = world(seed); const t = oracle(w);
      for (const x of table(w).filter((y) => y.denominator !== '')) {
        expect(x.status, `${seed} ${x.id} ${x.detail}`).toBe('PUBLIE');
        const den = x.id === 'out.citizen_receipt' ? t.line(x.id, 'repondants') : t.line('att.appointments_past', 'total');
        expect(Number(x.denominator)).toBe(den.n);
        if (den.n > 0) expect(den.real.size, `${seed} ${x.id} denominator`).toBeGreaterThanOrEqual(K);
      }
    }
  });
  it(`${SEEDS} worlds, running month JSON: every period figure, denominator and answer block shown has ≥ k certain people; rates need k recorded people`, () => {
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const w = world(seed); const t = oracle(w);
      const rows = rowsOf(w);
      const recorded = M.tally(w.appts.filter((x) => x.st !== 'nr'));
      const done = M.tally(w.appts.filter((x) => x.st === 'done'));
      rows.push({ id: 'att.attendance_rate', section: 'attendance', value: recorded.set.size >= K && recorded.n > 0 ? Math.round((1000 * done.n) / recorded.n) / 10 : null, denominator: recorded.n, unit: 'PERCENT' });
      const p = M.protectStructureJson({ smallCell: K, period: { complete: false }, rows });
      for (const r of p.rows) {
        if (r.respondents) {
          const a = r.respondents;
          if (a.eligible) expect(t.line(r.id, 'eligibles').real.size, `${seed} ${r.id} eligible`).toBeGreaterThanOrEqual(K);
          if (a.respondents !== null && a.eligible !== null && a.eligible - a.respondents > 0) expect(t.nonRespondents.real.size, `${seed} non-respondents`).toBeGreaterThanOrEqual(K);
          if (a.respondents === null) expect(a.shareOfRespondents).toBeNull();
          continue;
        }
        if (r.value === null || r.value === undefined) continue;
        if (r.id === 'att.attendance_rate') { expect(r.value, `${seed} rate`).toBeNull(); continue; }   // no people known for a rate: withheld in the running month
        const truth = r.id === 'ref.reply_hours' ? t.line(r.id, 'n') : t.line(r.id, 'total');
        if (truth.n > 0) expect(truth.real.size, `${seed} ${r.id} = ${JSON.stringify(r.value)}`).toBeGreaterThanOrEqual(K);
        if (r.denominator !== undefined && r.denominator !== null && r.denominator > 0) expect(t.line('att.appointments_past', 'total').real.size).toBeGreaterThanOrEqual(K);
      }
      expect(p.protection).toMatchObject({ runningPeriodProtected: true, certainPeopleOnly: true });
    }
  });
});

describe('attack 5 — a distribution or a median of few values', () => {
  it(`${SEEDS} worlds: the median only from 5 values of ≥ k real people, the p90 only from 10 values`, () => {
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const w = world(seed); const tab = table(w); const t = oracle(w);
      const line = (d) => tab.find((x) => x.id === 'ref.reply_hours' && x.detail === d);
      const truth = t.line('ref.reply_hours', 'n');
      if (line('mediane').status === 'PUBLIE') { expect(truth.n).toBeGreaterThanOrEqual(5); expect(truth.real.size).toBeGreaterThanOrEqual(K); expect(line('n').status).toBe('PUBLIE'); }
      if (line('p90').status === 'PUBLIE') expect(truth.n).toBeGreaterThanOrEqual(10);
    }
  });
  it('RESIDUAL (documented): a median of an odd count IS one actual value (here the third of five reply times, to 0.1 h) — never tied to a person or a code', () => {
    expect(O.distribution([12.3, 40, 7.5, 99, 3])).toEqual({ n: 5, median: 12.3, p90: null });
    expect(O.distribution([1, 2, 3, 4])).toEqual({ n: 4, median: null, p90: null });
  });
});

/* ------------------------------------------------------------------------------------------------------------------------- 3: differencing */
const dialect = new PgDialect();
const ADMIN = { userId: 'me', structureId: 's1', role: 'structure_admin' };
const NOW = new Date('2026-12-01T10:00:00Z');   // last complete quarter: 2026-T3
/** a fake runner: appointments from `state.appts`, the snapshots in a Map, the journal rows kept */
function fakeDb(state) {
  const texts = []; const snapshots = new Map(); const inserts = [];
  return {
    texts, snapshots, inserts,
    async execute(q) {
      const { sql: text, params } = dialect.sqlToQuery(q); texts.push(text);
      if (/SELECT 1 AS ok WHERE EXISTS/.test(text)) return { rows: [{ ok: 1 }] };
      if (/FROM "PilotageAbsSnapshot"/.test(text)) { if (state.noTable) throw new Error('relation "PilotageAbsSnapshot" does not exist'); const s = snapshots.get(`${params[0]}|${params[1]}`); return { rows: s ? [s] : [] }; }
      if (/^INSERT INTO "PilotageAbsSnapshot"/.test(text)) {
        const key = `${params[1]}|${params[2]}`; if (state.raceLines && !snapshots.has(key)) snapshots.set(key, { lines: state.raceLines, frozenAt: new Date('2026-10-02T08:00:00Z') });
        if (snapshots.has(key)) return { rows: [] };
        const s = { lines: JSON.parse(params[5]), frozenAt: params[6] }; snapshots.set(key, s); return { rows: [s] };
      }
      if (/AS past/.test(text)) return { rows: state.appts };
      return { rows: [] };
    },
    insert() { return { values: async (v) => { inserts.push(v); } }; },
  };
}
const people = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ p: `u:${from + i}`, past: 1, done: 1, noShow: 0, cancelled: 0 }));

describe('attack 3 — differencing between two outputs', () => {
  // R12 AIPD review: the export has its own switch (pro.outcome_measurement_export), required with pro.outcome_measurement — both open here
  beforeEach(() => { OPEN.clear(); OPEN.add('pro.agenda'); OPEN.add('pro.outcome_measurement'); OPEN.add('pro.outcome_measurement_export'); });

  it('(a) quarter vs running month or month or year: only the last complete quarter is ever exported (one non-overlapping grain)', async () => {
    const db = fakeDb({ appts: people(6) });
    for (const period of ['month', 'year', 'month_to_date']) {
      expect(await M.exportAbs(ADMIN, { period }, null, { db, env: {}, now: NOW }), period).toMatchObject({ status: 400, code: 'ABS_QUARTER_ONLY' });
    }
    expect(db.texts).toEqual([]); expect(db.inserts).toEqual([]);
  });

  it('(b) two exports of the same quarter — a late appointment and an erasure in between: the second export is the frozen first one, byte for byte, and reads no source', async () => {
    const state = { appts: people(6) };   // 6 appointments of 6 account holders: published
    const db = fakeDb(state);
    const first = await M.exportAbs(ADMIN, {}, '198.51.100.1', { db, env: {}, now: NOW });
    expect(first.ok).toBe(true);
    expect(first.csv).toMatch(/att\.appointments_past,[^\r]*,total,6,,PUBLIE,/);
    state.appts = people(5, 1);                // one person erased …
    state.appts.push(...people(2, 50));        // … and two late appointments recorded with a date in the quarter
    const before = db.texts.length;
    const second = await M.exportAbs(ADMIN, {}, '198.51.100.1', { db, env: {}, now: new Date('2026-12-20T10:00:00Z') });
    expect(second.csv).toBe(first.csv);
    expect(second.frozenAt).toBe(first.frozenAt);
    expect(db.texts.slice(before).some((t) => /ProAppointment|ProCaseEpisode|Referral|OutcomeObservation/.test(t))).toBe(false);   // nothing to compare with
    expect(db.inserts.map((r) => r.details.firstExport)).toEqual([true, false]);
    expect(JSON.stringify(db.inserts)).not.toMatch(/"(value|valeur|csv|lines)"/);   // the journal never carries a figure
    // the live (internal, never routed) computation differs — that difference is exactly what the freeze keeps out of the exports
    expect((await M.absCsv(ADMIN, {}, { db, env: {}, now: NOW })).csv).not.toBe(first.csv);
    // the snapshot holds the anonymous published lines only: no person key, no author, no structure name
    const [snap] = [...db.snapshots.values()];
    expect(JSON.stringify(snap)).not.toMatch(/u:|"me"|s1|198\.51/);
  });

  it('(b) a concurrent first export that won is the frozen one; without the snapshot table the export is refused (fail closed), never sent unfrozen', async () => {
    const raceLines = [['ada.abs-structure.v1', 'att.appointments_past', '1', 'COUNT', 'a', 'b', 'Europe/Paris', 'total', '', '', 'MASQUE', 'ANONYMOUS_AGGREGATE']];
    const won = await M.exportAbs(ADMIN, {}, null, { db: fakeDb({ appts: people(8), raceLines }), env: {}, now: NOW });
    expect(won.csv).toContain('att.appointments_past,1,COUNT,a,b,Europe/Paris,total,,,MASQUE');
    expect(won.rows).toBe(1);
    const db = fakeDb({ appts: people(8), noTable: true });
    expect(await M.exportAbs(ADMIN, {}, null, { db, env: {}, now: NOW })).toMatchObject({ ok: false, status: 503, code: 'PILOTAGE_EXPORT_FREEZE_FAILED' });
    expect(db.inserts).toEqual([]);
  });

  it('(c) units vs the structure: a unit manager never exports (403 before any read) — no unit-level ABS exists to subtract from the structure’s', async () => {
    const db = fakeDb({ appts: people(6) });
    expect(await M.exportAbs({ userId: 'm', structureId: 's1', role: 'pro' }, {}, null, { db, env: {}, now: NOW })).toMatchObject({ status: 403, code: 'PILOTAGE_ABS_ADMINS_ONLY' });
    expect(db.texts).toEqual([]);
  });

  it('(d) RESIDUAL (documented): two polls of the running month are each protected, but their difference is not — one new appointment shows as 6 → 7', async () => {
    const poll = async (n) => (await M.structurePilotage(ADMIN, { period: 'month_to_date' }, { db: fakeDb({ appts: people(n) }), env: {}, now: NOW })).rows.find((r) => r.id === 'att.appointments_past').value;
    expect(await poll(4)).toBeNull();          // under k: withheld
    expect([await poll(6), await poll(7)]).toEqual([6, 7]);   // k is met in each poll; the difference (one appointment) is visible INSIDE the structure
    // the running month is INTERNAL_RESTRICTED and never exported (a); the exported quarter is frozen (b)
  });
});
