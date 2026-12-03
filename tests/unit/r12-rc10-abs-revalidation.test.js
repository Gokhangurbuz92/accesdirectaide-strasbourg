/**
 * RC-10 (R12 review, 03/12/2026) — INDEPENDENT re-validation of the anonymisation of the Pilotage ABS export (api/_services/outcome-metrics.js absTable,
 * exportAbs, PilotageAbsSnapshot). Written from a reading of the code, not from tests/unit/r12-pilotage-anonymisation-attacks.test.js. Internal engineering
 * validation, not an external expert opinion. Report: CONTROL/master/completion/DIRECTIVES_2026-12-01/R12_ABS_ANONYMISATION_VALIDATION_2026-12-03.md.
 *   (a) freeze: repeated exports of a quarter are the frozen first one — after late edits, an erasure, in the production path (no injected clock) — and
 *       FINDING 1 (fixed): the first export read the clock twice (exportAbs for the label, computeStructure for the figures): an export straddling the end
 *       of a quarter froze the NEW quarter's figures under the OLD quarter's label, and the new quarter was later computed and frozen a second time;
 *       FINDING 2 (fixed, raised by RC-09): an organisation closure erases the structure's snapshots; a reactivated structure could then export a second,
 *       different file of a quarter already exported before the closure — refused;
 *   (b) differencing: only the last complete quarter (no month / year / running month, no chosen or overlapping quarter; quarters tile the time line);
 *   (c) distinct people: only accounts count toward k; dossier / case / guest / social keys and erased accounts never do; two accounts of one person
 *       count twice (RESIDUAL, stated); person keys never come from a professional;
 *   (d) complementary suppression: one masked cell never stands alone next to a published total; a closure breakdown with a masked cell withholds the
 *       interruptions (same cells); an exhausted breakdown never sits under a published total;
 *   (e) medians and denominators: the reply-time median needs 5 values AND k people; a denominator is never shown under a masked total; no rate is exported;
 *   (f) the snapshot holds the published anonymous lines only: no person key, author, structure, free text or identifier.
 */
import { PgDialect } from 'drizzle-orm/pg-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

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
const K = 5;
const dialect = new PgDialect();
const ADMIN = { userId: 'admin-7f3c', structureId: 'struct-91ab', role: 'structure_admin' };

/** a fake runner: appointments from state.appts, the snapshots by (structure|label), the journal rows; `onSnapshotRead` runs on the snapshot lookup */
function fakeDb(state) {
  const texts = []; const snapshots = new Map(); const inserts = [];
  return {
    texts, snapshots, inserts,
    async execute(q) {
      const { sql: text, params } = dialect.sqlToQuery(q); texts.push(text);
      if (/SELECT 1 AS ok WHERE EXISTS/.test(text)) return { rows: [{ ok: 1 }] };
      if (/FROM "DSRRequest"/.test(text)) { if (state.closureReadFails) throw new Error('read failed'); return { rows: state.closedAfter ? [{ ok: 1 }] : [] }; }
      if (/^SELECT lines, "frozenAt" FROM "PilotageAbsSnapshot"/.test(text)) {
        state.onSnapshotRead?.();
        const s = snapshots.get(`${params[0]}|${params[1]}`); return { rows: s ? [s] : [] };
      }
      if (/^INSERT INTO "PilotageAbsSnapshot"/.test(text)) {
        const key = `${params[1]}|${params[2]}`; if (snapshots.has(key)) return { rows: [] };
        const s = { lines: JSON.parse(params[5]), frozenAt: params[6] }; snapshots.set(key, s); return { rows: [s] };
      }
      if (/AS past/.test(text)) return { rows: state.appts };
      return { rows: [] };
    },
    insert() { return { values: async (v) => { inserts.push(v); } }; },
  };
}
const people = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ p: `u:${from + i}`, past: 1, done: 1, noShow: 0, cancelled: 0 }));
const linesOfCsv = (csv) => csv.replace(/^\uFEFF/, '').trim().split('\r\n').slice(1).map((l) => l.split(','));
const T = (items, codeOf = null, codes = []) => M.tally(items, codeOf, codes);

beforeEach(() => { OPEN.clear(); for (const c of ['pro.agenda', 'pro.outcome_measurement', 'pro.outcome_measurement_export']) OPEN.add(c); });
afterEach(() => { vi.useRealTimers(); });

describe('(a) the freeze', () => {
  it('FINDING 1: an export straddling the end of a quarter freezes the figures of the quarter it is labelled with (one clock reading)', async () => {
    // 30/09/2026 23:59:59.990 in Paris (CEST): the last complete quarter is 2026-T2; 20 ms later it is 2026-T3
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-30T21:59:59.990Z'));
    const state = { appts: people(6), onSnapshotRead: () => vi.setSystemTime(new Date('2026-09-30T22:00:00.010Z')) };
    const db = fakeDb(state);
    const out = await M.exportAbs(ADMIN, {}, null, { db, env: {} });   // the production path: no injected clock
    expect(out.ok).toBe(true);
    expect(out.period.label).toBe('2026-T2');
    const [[key, snap]] = [...db.snapshots.entries()];
    expect(key).toBe(`${ADMIN.structureId}|2026-T2`);
    // every frozen line is bounded by the quarter of its label (debut / fin = columns 4 and 5)
    for (const l of snap.lines) expect([l[4], l[5]]).toEqual([out.period.from, out.period.to]);
    expect(out.period).toMatchObject({ from: '2026-03-31T22:00:00.000Z', to: '2026-06-30T22:00:00.000Z' });
  });

  it('repeated exports in the production path (no injected clock): late edits and an art. 17 erasure in between never change the file', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-02T09:00:00Z'));
    const state = { appts: people(7) };
    const db = fakeDb(state);
    const first = await M.exportAbs(ADMIN, {}, null, { db, env: {} });
    expect(first.csv).toMatch(/att\.appointments_past,[^\r]*,total,7,,PUBLIE,/);
    const files = [first.csv];
    state.appts = people(9, 100); vi.setSystemTime(new Date('2026-11-20T09:00:00Z'));   // late appointments recorded in the quarter
    files.push((await M.exportAbs(ADMIN, {}, null, { db, env: {} })).csv);
    state.appts = people(5, 1); vi.setSystemTime(new Date('2026-12-30T22:59:00Z'));       // two people erased (art. 17) — last minute of the quarter after
    files.push((await M.exportAbs(ADMIN, {}, null, { db, env: {} })).csv);
    expect(new Set(files).size).toBe(1);
    expect(db.snapshots.size).toBe(1);
    expect(db.inserts.map((r) => r.details.firstExport)).toEqual([true, false, false]);
  });

  it('FINDING 2: a quarter whose snapshot may have been erased by an organisation closure (closure completed after the quarter ended) is not exported again', async () => {
    const NOW = new Date('2026-12-01T10:00:00Z');
    const db = fakeDb({ appts: people(6), closedAfter: true });
    expect(await M.exportAbs(ADMIN, {}, null, { db, env: {}, now: NOW })).toMatchObject({ ok: false, status: 409, code: 'PILOTAGE_EXPORT_AFTER_CLOSURE' });
    expect(db.snapshots.size).toBe(0); expect(db.inserts).toEqual([]);
    expect(db.texts.some((t) => /ProAppointment/.test(t))).toBe(false);   // nothing computed
    const closureQuery = db.texts.find((t) => /FROM "DSRRequest"/.test(t));
    expect(closureQuery).toMatch(/"requestType" = \$\d/); expect(closureQuery).toMatch(/status = 'COMPLETED'/); expect(closureQuery).toMatch(/"completedAt" >= \$\d/);
    // the closure check cannot be read → refused, never exported unchecked (fail closed)
    const broken = fakeDb({ appts: people(6), closureReadFails: true });
    expect(await M.exportAbs(ADMIN, {}, null, { db: broken, env: {}, now: NOW })).toMatchObject({ ok: false, status: 503, code: 'PILOTAGE_EXPORT_FREEZE_FAILED' });
    expect(broken.snapshots.size).toBe(0);
    // no closure: exported and frozen as usual
    expect((await M.exportAbs(ADMIN, {}, null, { db: fakeDb({ appts: people(6) }), env: {}, now: NOW })).ok).toBe(true);
  });

  it('an already frozen quarter is returned even after a closure (the frozen file is the only version)', async () => {
    const NOW = new Date('2026-12-01T10:00:00Z');
    const state = { appts: people(6) };
    const db = fakeDb(state);
    const first = await M.exportAbs(ADMIN, {}, null, { db, env: {}, now: NOW });
    state.closedAfter = true;
    expect((await M.exportAbs(ADMIN, {}, null, { db, env: {}, now: NOW })).csv).toBe(first.csv);
  });
});

describe('(b) differencing between exportable periods', () => {
  it('only the last complete quarter: every other period value is refused before any read; extra query keys cannot choose another quarter', async () => {
    const NOW = new Date('2026-12-01T10:00:00Z');
    for (const period of ['month', 'year', 'month_to_date', 'Quarter', 'quarter ', 'quarter,month', '2026-T2', '']) {
      const db = fakeDb({ appts: people(6) });
      expect(await M.exportAbs(ADMIN, { period }, null, { db, env: {}, now: NOW }), JSON.stringify(period)).toMatchObject({ status: 400, code: 'ABS_QUARTER_ONLY' });
      expect(await M.absCsv(ADMIN, { period }, { db, env: {}, now: NOW })).toMatchObject({ status: 400 });
      expect(db.texts).toEqual([]);
    }
    const db = fakeDb({ appts: people(6) });
    const out = await M.exportAbs(ADMIN, /** @type {any} */ ({ period: 'quarter', from: '2026-01-01', to: '2026-12-01', label: '2026-T1' }), null, { db, env: {}, now: NOW });
    expect(out.period).toMatchObject({ label: '2026-T3', from: '2026-06-30T22:00:00.000Z', to: '2026-09-30T22:00:00.000Z' });
    for (const l of linesOfCsv(out.csv)) expect([l[4], l[5]]).toEqual([out.period.from, out.period.to]);
  });

  it('the exportable quarters tile the time line: contiguous, never overlapping, across DST changes and years (no quarter − month or year − quarters)', () => {
    let prev = null;
    for (let t = Date.parse('2025-01-15T12:00:00Z'); t < Date.parse('2028-01-15T12:00:00Z'); t += 86400000 * 7) {
      const q = M.pilotagePeriod('quarter', new Date(t));
      expect(q.complete).toBe(true);
      expect(q.to.getTime()).toBeLessThanOrEqual(t);
      if (prev && prev.label !== q.label) expect(q.from.getTime()).toBe(prev.to.getTime());
      if (prev && prev.label === q.label) expect([q.from.getTime(), q.to.getTime()]).toEqual([prev.from.getTime(), prev.to.getTime()]);
      prev = q;
    }
  });

  it('the export route serves only format=abs → exportAbs; the JSON views (any period) are classified internal, never anonymous', () => {
    const handler = readFileSync('api/_handlers/pro/pilotage.js', 'utf8');
    expect(handler.match(/exportAbs\(/g)).toHaveLength(1);
    expect(handler).not.toMatch(/\babsCsv\(|\babsTable\(/);
    expect(M.CLASSIFICATION).toEqual({ internal: 'INTERNAL_RESTRICTED', anonymous: 'ANONYMOUS_AGGREGATE' });
    expect(M.ABS_PERIOD).toBe('quarter');
  });
});

describe('(c) distinct people', () => {
  const att = (items) => {
    const past = T(items);
    return { smallCell: K, rows: [M.trow('att.appointments_past', 'attendance', past), M.trow('att.attended', 'attendance', past, {}, past),
      M.trow('att.no_show', 'attendance', T([]), {}, past), M.trow('att.not_recorded', 'attendance', T([]), {}, past)] };
  };
  const total = (p) => M.absTable(p).find((l) => l.id === 'att.appointments_past');
  it('4 accounts + the same people again through their dossier, case, social referral, guest address and the unknown bucket never reach k', () => {
    const items = ['u:a', 'u:b', 'u:c', 'u:d', 'dossier:1', 'case:2', 'sref:3', 'guest:4', '?', 'case:5', 'dossier:6'].map((p) => ({ p }));
    expect(total(att(items))).toMatchObject({ value: '', status: 'MASQUE' });
  });
  it('an erased account (the dossier owner set to null → « case: » key) stops counting: 5 accounts, one erased → masked', () => {
    expect(total(att(['u:a', 'u:b', 'u:c', 'u:d', 'u:e'].map((p) => ({ p }))))).toMatchObject({ value: 5, status: 'PUBLIE' });
    expect(total(att(['u:a', 'u:b', 'u:c', 'u:d', 'case:e'].map((p) => ({ p }))))).toMatchObject({ value: '', status: 'MASQUE' });
  });
  it('many events of 4 people never reach k (k counts people, never events)', () => {
    expect(total(att(Array.from({ length: 40 }, (_, i) => ({ p: `u:${i % 4}` }))))).toMatchObject({ status: 'MASQUE' });
  });
  it('RESIDUAL (stated): one real person holding two accounts counts twice — 4 real people with 5 accounts publish', () => {
    expect(total(att(['u:a', 'u:b', 'u:c', 'u:d', 'u:d-second-account'].map((p) => ({ p }))))).toMatchObject({ value: 5, status: 'PUBLIE' });
  });
  it('the person keys are built from citizen accounts, dossiers, cases, social referrals and guest hashes only — never from a professional', () => {
    const src = readFileSync('api/_services/outcome-metrics.js', 'utf8');
    const keyExprs = [...src.matchAll(/coalesce\('u:' \|\| ([^,]+),/g)].map((m) => m[1].trim());
    expect(keyExprs.length).toBeGreaterThanOrEqual(3);
    for (const e of keyExprs) expect(e, e).toMatch(/ownerCol|"citizenUserId"|"ownerCitizenId"|"citizenId"/);
    expect(src).not.toMatch(/'u:' \|\| [^,)]*(ProUser|proUserId|assignee|createdByProUserId|actorProUserId)/i);
    expect(M.certainPerson('u:')).toBe(false); expect(M.certainPerson('case:u:1')).toBe(false); expect(M.certainPerson('u:1')).toBe(true);
  });
});

describe('(d) complementary suppression', () => {
  /** the people of `n` distinct accounts, prefixed */
  const acc = (prefix, n) => Array.from({ length: n }, (_, i) => `u:${prefix}${i}`);
  const items = (code, ps) => ps.map((p) => ({ p, code }));
  it('a single small cell next to a published total is never alone: a second cell is masked and the masked cells cover ≥ k people (exhaustive small worlds)', () => {
    for (let a = 0; a <= 7; a += 1) for (let b = 0; b <= 7; b += 1) for (let c = 0; c <= 7; c += 1) {
      const cells = { IN_PERSON: acc('a', a), PHONE: acc('b', b), VIDEO: acc('c', c) };
      const t = T(Object.entries(cells).flatMap(([code, ps]) => items(code, ps)), (x) => x.code);
      const lines = M.absTable({ smallCell: K, rows: [M.trow('att.interventions_held', 'attendance', t)] }).filter((l) => l.id === 'att.interventions_held');
      const tot = lines.find((l) => l.detail === 'total');
      if (tot.status !== 'PUBLIE') { expect(lines).toHaveLength(1); continue; }
      const masked = lines.filter((l) => l.detail !== 'total' && l.status === 'MASQUE');
      const covered = new Set(masked.flatMap((l) => cells[l.detail]));
      expect(masked.length === 0 || (masked.length >= 2 && covered.size >= K), JSON.stringify({ a, b, c, lines })).toBe(true);
      // what the reader can compute: total − published cells = the masked sum, which then covers ≥ k people
      const pub = lines.filter((l) => l.detail !== 'total' && l.status === 'PUBLIE').reduce((x, l) => x + Number(l.value), 0);
      if (masked.length) expect(Number(tot.value) - pub).toBe(masked.reduce((x, l) => x + cells[l.detail].length, 0));
    }
  });
  it('a closure breakdown with a masked cell withholds the interruption lines (the same cells under another total)', () => {
    const closed = [...items('GOALS_MET', acc('g', 12)), ...items('NO_RESPONSE', acc('n', 2)), ...items('MOVED_AWAY', acc('m', 6)), ...items('CITIZEN_WITHDREW', acc('w', 6))];
    const I = M.INTERRUPTION_REASONS;
    const rows = [M.trow('out.episodes_closed', 'outcomes', T(closed, (x) => x.code)),
      M.trow('out.interruptions', 'outcomes', T(closed.filter((x) => I.includes(x.code)), (x) => x.code, [...I]))];
    const lines = M.absTable({ smallCell: K, rows });
    const maskedClosures = lines.filter((l) => l.id === 'out.episodes_closed' && l.status === 'MASQUE').map((l) => l.detail);
    expect(maskedClosures).toHaveLength(2); expect(maskedClosures).toContain('NO_RESPONSE');   // the primary cell and its complement (an interruption cell)
    expect(lines.filter((l) => l.id === 'out.interruptions')).toEqual([{ id: 'out.interruptions', detail: 'total', value: '', denominator: '', status: 'MASQUE' }]);
  });
  it('an exhausted breakdown (no published cell left to mask) never sits under a published total', () => {
    for (const ps of [[['A', 3]], [['A', 4], ['B', 0]], [['A', 2], ['B', 2]]]) {
      const t = T(ps.flatMap(([code, n]) => items(code, acc(code, n))), (x) => x.code, ps.map(([c]) => c));
      const lines = M.absTable({ smallCell: K, rows: [M.trow('out.applications', 'outcomes', t)] });
      expect(lines, JSON.stringify(ps)).toEqual([{ id: 'out.applications', detail: 'total', value: '', denominator: '', status: 'MASQUE' }]);
    }
  });
  it('linked totals: a masked appointments total masks its parts and their denominators (no « attended / past » left to subtract)', () => {
    const past = T([...acc('x', 3), 'case:1', 'case:2', 'case:3'].map((p) => ({ p })));
    const done = T(acc('x', 3).map((p) => ({ p })));
    const rows = [M.trow('att.appointments_past', 'attendance', past), M.trow('att.attended', 'attendance', done, {}, past),
      M.trow('att.no_show', 'attendance', T([]), {}, past), M.trow('att.not_recorded', 'attendance', T(['case:1', 'case:2', 'case:3'].map((p) => ({ p }))), {}, past)];
    const lines = M.absTable({ smallCell: K, rows });
    for (const l of lines) expect(l, l.id).toMatchObject({ value: '', denominator: '', status: 'MASQUE' });
  });
});

describe('(e) medians, rates and small denominators', () => {
  const reply = (people, hours) => M.absTable({ smallCell: K, rows: [M.replyHoursRow({ answered: hours, people: people.map((p) => ({ p })), unanswered: 0 })] });
  it('5 reply times of 4 accounts: n, median and p90 all masked (the median needs k people, not only 5 values)', () => {
    expect(reply(['u:a', 'u:b', 'u:c', 'u:d', 'u:d'], [1, 2, 3, 4, 50]).map((l) => l.status)).toEqual(['MASQUE', 'MASQUE', 'MASQUE']);
  });
  it('5 reply times of 5 accounts: median published, p90 « too few » (10 values); 4 values of 5 people: no median', () => {
    expect(reply(['u:a', 'u:b', 'u:c', 'u:d', 'u:e'], [1, 2, 3, 4, 50]).map((l) => [l.detail, l.value, l.status])).toEqual([['n', 5, 'PUBLIE'], ['mediane', 3, 'PUBLIE'], ['p90', '', 'TROP_PEU']]);
    expect(reply(['u:a', 'u:b', 'u:c', 'u:d', 'u:e'], [1, 2, 3, 4]).map((l) => l.status)).toEqual(['PUBLIE', 'TROP_PEU', 'TROP_PEU']);
  });
  it('no rate or percentage is exported; a denominator is published only on a published line whose denominator has ≥ k people', () => {
    expect(M.ABS_INDICATORS.filter((id) => /rate|share|pct|percent/i.test(id))).toEqual([]);
    const past = T([...['u:a', 'u:b', 'u:c', 'u:d'], 'case:1', 'case:2'].map((p) => ({ p })));   // 6 appointments, 4 certain people
    const all = T(['u:a', 'u:b', 'u:c', 'u:d', 'u:e', 'u:f'].map((p) => ({ p })));
    const lines = M.absTable({ smallCell: K, rows: [M.trow('att.appointments_past', 'attendance', all), M.trow('att.attended', 'attendance', all, {}, past),
      M.trow('att.no_show', 'attendance', T([]), {}, all), M.trow('att.not_recorded', 'attendance', T([]), {}, all)] });
    expect(lines.find((l) => l.id === 'att.attended')).toMatchObject({ status: 'MASQUE', denominator: '' });
  });
});

describe('(f) the snapshot holds the anonymous published lines only', () => {
  it('no person key, author, structure, address, free text or identifier — each line is the 12 fixed columns of closed vocabularies', async () => {
    const NOW = new Date('2026-12-01T10:00:00Z');
    const appts = [...people(9), { p: 'guest:9f86d081884c7d659a2feaa0c55ad015', past: 2, done: 1, noShow: 1, cancelled: 0 }, { p: 'case:3b1c-uuid-like-0000', past: 1, done: 0, noShow: 0, cancelled: 1 }];
    const db = fakeDb({ appts });
    const out = await M.exportAbs(ADMIN, {}, '203.0.113.9', { db, env: {}, now: NOW });
    expect(out.ok).toBe(true);
    const [snap] = [...db.snapshots.values()];
    const json = JSON.stringify(snap.lines);
    expect(json).not.toMatch(/u:|guest:|case:|dossier:|sref:|@|203\.0\.113|admin-7f3c|struct-91ab|[0-9a-f]{8}-[0-9a-f]{4}-|[0-9a-f]{32}/i);
    const STATUSES = ['PUBLIE', 'MASQUE', 'NON_MESURE', 'TROP_PEU', 'TROP_PEU_DE_REPONDANTS'];
    for (const l of snap.lines) {
      expect(l).toHaveLength(M.ABS_COLUMNS.length);
      const [schema, id, version, unit, debut, fin, tz, detail, value, den, status, cls] = l;
      expect([schema, tz, cls]).toEqual([M.ABS_SCHEMA, M.TIME_ZONE, 'ANONYMOUS_AGGREGATE']);
      expect(M.ABS_INDICATORS).toContain(id);
      expect(String(version)).toMatch(/^\d+$/); expect(unit).toMatch(/^[A-Z_]+$/);
      expect([debut, fin]).toEqual([out.period.from, out.period.to]);
      expect(detail).toMatch(/^([A-Z][A-Z0-9_]{1,63}|total|n|mediane|p90|eligibles|repondants|reponses|[A-Za-z]+·[A-Z]+)$/);
      for (const v of [value, den]) expect(v === '' || typeof v === 'number', JSON.stringify(l)).toBe(true);
      expect(STATUSES).toContain(status);
    }
    expect(Object.keys(snap).sort()).toEqual(['frozenAt', 'lines']);
  });
});
