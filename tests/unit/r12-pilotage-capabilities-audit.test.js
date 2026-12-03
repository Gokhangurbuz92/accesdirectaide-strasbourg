/**
 * Owner decision 02/12/2026 §1 (Pilotage, R11-2-M / T47) — behaviour that needs no database (a fake runner answers by the SQL text):
 *   - a closed source capability is never bypassed: its SQL never runs, its rows are « non mesuré » (null + status), never a zero, and it is listed;
 *   - the ABS export is journalised BEFORE the file leaves and refused when the journal cannot be written (fail closed);
 *   - structure administrators only for the structure view and the ABS export; a unit manager reads the aggregates of their units;
 *   - categories: a completed démarche / official answer is never « service delivered » nor « help received »; unknown / unconfirmed rows;
 *   - the running month is protected like an export (k distinct people); no e-mail as a display label; JSON classification.
 */
import { PgDialect } from 'drizzle-orm/pg-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const OPEN = new Set();
const ctl = vi.hoisted(() => ({ manager: false, scope: null, stalled: [], indicators: vi.fn(), fairness: vi.fn(), stalledSituations: vi.fn() }));
vi.mock('../../src/db/index.js', () => ({ db: {} }));
vi.mock('../../api/_utils/capabilities.js', async (orig) => ({ ...(await orig()), capabilityOpen: (name) => OPEN.has(name) }));
vi.mock('../../api/_utils/schema-features.js', async (orig) => ({ ...(await orig()), caseworkSchemaInstalled: async () => true, referralChainSchema: async () => ({ chain: true }) }));
vi.mock('../../api/_services/social-referrals.js', () => ({ socialReferralsAvailable: async () => true }));
vi.mock('../../api/_services/referral-lifecycle.js', () => ({ stalledReferralItems: async () => ctl.stalled, backupManagers: async () => [], replyWindowOf: async () => ({ days: 5, declared: false }) }));
vi.mock('../../api/_services/rdv-allocation.js', () => ({ isAllocationManager: async () => ctl.manager, fairnessView: (...a) => ctl.fairness(...a) }));
vi.mock('../../api/_services/rdv-booking-config.js', () => ({ readBookingConfig: async () => ({}) }));
vi.mock('../../api/_services/rdv-allocation-indicators.js', () => ({ allocationIndicators: (...a) => ctl.indicators(...a) }));
vi.mock('../../api/_services/casework-tasks.js', () => ({ stalledSituations: (...a) => ctl.stalledSituations(...a) }));
vi.mock('../../api/_services/pro-org.js', () => ({ managerScope: async () => ctl.scope }));

const M = await import('../../api/_services/outcome-metrics.js');
const dialect = new PgDialect();
const NOW = new Date('2026-12-01T10:00:00Z');
const ADMIN = { userId: 'me', structureId: 's1', role: 'structure_admin' };
const ALL = Object.values(M.SOURCE_CAPABILITIES);

/** a runner that records every SQL text and answers from (regex → rows) rules; the member check always passes; the ABS snapshots live in a Map */
function fakeDb(rules = [], { insert } = {}) {
  const texts = [];
  const snapshots = new Map();
  return {
    texts,
    snapshots,
    inserts: [],
    async execute(q) {
      const { sql: text, params } = dialect.sqlToQuery(q); texts.push(text);
      if (/SELECT 1 AS ok WHERE EXISTS/.test(text)) return { rows: [{ ok: 1 }] };
      if (/FROM "PilotageAbsSnapshot"/.test(text)) { const s = snapshots.get(`${params[0]}|${params[1]}`); return { rows: s ? [s] : [] }; }
      if (/^INSERT INTO "PilotageAbsSnapshot"/.test(text)) {
        const key = `${params[1]}|${params[2]}`; if (snapshots.has(key)) return { rows: [] };
        const s = { lines: JSON.parse(params[5]), frozenAt: params[6] }; snapshots.set(key, s); return { rows: [s] };
      }
      for (const [re, rows] of rules) if (re.test(text)) return { rows: typeof rows === 'function' ? rows(text) : rows };
      return { rows: [] };
    },
    insert() { return { values: async (v) => { this.inserts.push(v); if (insert) await insert(v); } }; },
  };
}
const read = (db, table) => db.texts.filter((t) => t.includes(`"${table}"`));
const rowOf = (p, id) => p.rows.find((r) => r.id === id);

beforeEach(() => {
  OPEN.clear(); ctl.manager = false; ctl.scope = null; ctl.stalled = [];
  ctl.indicators.mockReset().mockResolvedValue({ available: true, counts: { autoAllocated: 0, manuallyHandled: 0 } });
  ctl.fairness.mockReset().mockResolvedValue({ status: 200, body: { members: [{ label: 'x', bookedMinutes: 30, capacityMinutes: 60 }], week: {} } });
  ctl.stalledSituations.mockReset().mockResolvedValue({ items: [] });
});
afterEach(() => vi.clearAllMocks());

describe('a closed source capability is never bypassed and never shown as zero', () => {
  it('all source capabilities closed: no appointment, time-off, waiting-list, unit, case, task, referral or observation read; every such row « non mesuré »', async () => {
    const db = fakeDb([[/AS staff/, [{ staff: 3 }]]]);
    const p = await M.structurePilotage(ADMIN, { period: 'month' }, { db, env: {}, now: NOW });
    expect(p.ok).toBe(true);
    for (const t of ['ProAppointment', 'ProTimeOff', 'ServiceWaitlistEntry', 'OrgUnitMember', 'ProCase', 'ProCaseEpisode', 'ProTask', 'Referral', 'SocialReferral', 'OutcomeObservation', 'AppointmentRequestAction']) {
      expect(read(db, t), t).toEqual([]);
    }
    expect(ctl.indicators).not.toHaveBeenCalled(); expect(ctl.fairness).not.toHaveBeenCalled();
    for (const id of ['ops.requests_pending', 'ops.upcoming_absences', 'ops.waitlist_open', 'ops.upcoming_replacements', 'ops.capacity_week', 'req.received', 'req.refused_by_reason',
      'att.appointments_past', 'att.attended', 'att.attendance_rate', 'att.interventions_held', 'ops.active_accompaniments', 'ops.tasks_open', 'ref.out.sent', 'ref.in.received',
      'out.episodes_closed', 'out.service_delivered', 'q.receipt_unconfirmed', 'q.live_without_next_step']) {
      expect(rowOf(p, id), id).toMatchObject({ value: null, status: 'NOT_MEASURED' });
    }
    expect(p.withheldCapabilities.sort()).toEqual([...ALL].sort());
    expect(rowOf(p, 'ops.active_professionals').value).toBe(3);   // pro.structure_admin (the route's own capability) is read
  });
  it('only pro.agenda closed: appointments, requests, attendance and time off are not read; « no next step » is not measured; cases still are', async () => {
    for (const c of ALL) if (c !== 'pro.agenda') OPEN.add(c);
    const db = fakeDb();
    const p = await M.structurePilotage(ADMIN, { period: 'month' }, { db, env: {}, now: NOW });
    expect(read(db, 'ProAppointment')).toEqual([]); expect(read(db, 'ProTimeOff')).toEqual([]);
    expect(ctl.fairness).not.toHaveBeenCalled(); expect(ctl.indicators).not.toHaveBeenCalled();
    expect(p.withheldCapabilities).toEqual(['pro.agenda']);
    expect(rowOf(p, 'att.attended')).toMatchObject({ value: null, status: 'NOT_MEASURED' });
    expect(rowOf(p, 'q.live_without_next_step')).toMatchObject({ value: null, status: 'NOT_MEASURED' });
    expect(read(db, 'ProTask').length).toBeGreaterThan(0); expect(rowOf(p, 'ops.tasks_open').status).toBeUndefined();
  });
  it('caseload with pro.case_management closed: no ProCase / ProTask read, the stalled list is not computed, the rows are « non mesuré »', async () => {
    OPEN.add('pro.referrals');
    const db = fakeDb([[/count\(\*\)::int FROM "Referral"/, [{ proAwaiting: 2 }]]]);
    const c = await M.caseload({ userId: 'me', structureId: 's1', role: 'pro' }, { db, env: {}, now: NOW });
    expect(read(db, 'ProCase')).toEqual([]); expect(read(db, 'ProTask')).toEqual([]);
    expect(ctl.stalledSituations).not.toHaveBeenCalled();
    for (const id of ['caseload.assigned_live_cases', 'caseload.tasks_open', 'caseload.tasks_overdue', 'caseload.stalled_situations']) expect(rowOf(c, id), id).toMatchObject({ value: null, status: 'NOT_MEASURED' });
    expect(c.classification).toBe('INTERNAL_RESTRICTED');
    expect(c.withheldCapabilities).toContain('pro.case_management');
  });
});

describe('the ABS export: administrators only, one quarter, journalised before it leaves (fail closed)', () => {
  // R12 AIPD review: the export has its own switch (pro.outcome_measurement_export), required with pro.outcome_measurement — both open here
  // (closed: tests/unit/r12-dedicated-switches.test.js)
  beforeEach(() => { OPEN.add('pro.outcome_measurement'); OPEN.add('pro.outcome_measurement_export'); });
  it('the journal cannot be written → 503 PILOTAGE_EXPORT_AUDIT_FAILED and no file', async () => {
    const db = fakeDb([], { insert: async () => { throw new Error('db down'); } });
    const out = await M.exportAbs(ADMIN, {}, '203.0.113.9', { db, env: {}, now: NOW });
    expect(out).toMatchObject({ ok: false, status: 503, code: 'PILOTAGE_EXPORT_AUDIT_FAILED' });
    expect(out.csv).toBeUndefined();
  });
  it('the journal row (who, which quarter, how many lines — never a figure; only the hash of the IP, never the raw address) is written, then the file is returned with its classification', async () => {
    const db = fakeDb();
    const out = await M.exportAbs(ADMIN, { period: 'quarter' }, '203.0.113.9', { db, env: {}, now: NOW });
    expect(out.ok).toBe(true);
    expect(db.inserts).toHaveLength(1);
    expect(db.inserts[0]).toMatchObject({ action: 'PILOTAGE_ABS_EXPORTED', actor_id: 'me', details: { period: '2026-T3', rows: out.rows, classification: 'ANONYMOUS_AGGREGATE', structureId: 's1' } });
    expect(db.inserts[0].ip_hash).toMatch(/^[0-9a-f]{16}$/);
    expect(db.inserts[0].ip).toBeNull();
    expect(JSON.stringify(db.inserts[0])).not.toContain('203.0.113.9');
    const lines = out.csv.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(lines[0].split(',').at(-1)).toBe('classification');
    for (const l of lines.slice(1)) expect(l.endsWith(',ANONYMOUS_AGGREGATE')).toBe(true);
    expect(out.csv).toMatch(/,NON_MESURE,/);   // closed sources are « non mesuré », never 0
  });
  it('a unit manager never exports (403 before any read); a month, a year or the running month is refused (one time grain)', async () => {
    ctl.manager = true;
    const db = fakeDb();
    expect(await M.exportAbs({ userId: 'me', structureId: 's1', role: 'pro' }, {}, null, { db, env: {}, now: NOW })).toMatchObject({ status: 403, code: 'PILOTAGE_ABS_ADMINS_ONLY' });
    expect(db.texts).toEqual([]); expect(db.inserts).toEqual([]);
    for (const period of ['month', 'year', 'month_to_date']) expect(await M.absCsv(ADMIN, { period }, { db, env: {}, now: NOW }), period).toMatchObject({ status: 400, code: 'ABS_QUARTER_ONLY' });
  });
});

describe('roles and scope', () => {
  it('a member who is neither administrator nor unit manager: 403', async () => {
    expect(await M.structurePilotage({ userId: 'me', structureId: 's1', role: 'pro' }, {}, { db: fakeDb(), env: {}, now: NOW })).toMatchObject({ status: 403, code: 'PILOTAGE_MANAGERS_ONLY' });
  });
  it('a unit manager: aggregates of the units’ members only (scoped SQL), received referrals and requests not measured at unit scope, no ABS', async () => {
    for (const c of ALL) OPEN.add(c);
    ctl.manager = true; ctl.scope = { unitIds: new Set(['u1']), memberIds: new Set(['me', 'm2']) };
    const db = fakeDb();
    const p = await M.structurePilotage({ userId: 'me', structureId: 's1', role: 'pro' }, { period: 'month' }, { db, env: {}, now: NOW });
    expect(p).toMatchObject({ ok: true, scope: 'UNITS', absExport: false, stalledScope: 'UNITS', classification: 'INTERNAL_RESTRICTED' });
    expect(db.texts.find((t) => /FROM "ProTask" WHERE .*"assigneeProUserId" IN \(\$\d+, \$\d+\)/.test(t))).toBeTruthy();
    expect(db.texts.find((t) => /"ProAppointment" a WHERE .*a\."createdByProUserId" IN \(/s.test(t))).toBeTruthy();
    for (const id of ['ref.in.received', 'req.received', 'ops.waitlist_open']) expect(rowOf(p, id), id).toMatchObject({ value: null, status: 'NOT_MEASURED_IN_SCOPE' });
    expect(ctl.indicators).not.toHaveBeenCalled();
    expect(ctl.fairness.mock.calls[0][0].role).toBe('PRO');   // the capacity total is the units' (fairnessView applies managerScope)
  });
  it('the stalled list never labels a member by an e-mail address', async () => {
    OPEN.add('pro.referrals');
    ctl.stalled = [{ family: 'pro', referralId: 'r1', why: 'ACCEPTED_NO_STEP', responsible: { kind: 'MEMBER', id: 'me', label: 'camille@example.org' } }];
    const p = await M.structurePilotage(ADMIN, { period: 'month' }, { db: fakeDb(), env: {}, now: NOW });
    expect(p.stalledReferrals[0].responsible).toEqual({ kind: 'MEMBER', label: 'Membre' });
    expect(JSON.stringify(p)).not.toContain('@');
  });
});

describe('categories and protection', () => {
  const closedEpisode = [/"closedAt" >= /, [{ id: 'e1', kind: 'FOLLOW_UP', reason: 'GOALS_MET', caseId: 'c1', owner: 'u1' }]];
  const admin = [
    { id: 'o1', episodeId: 'e1', dimension: 'APPLICATION', valueCode: 'SUBMITTED_WITH_HELP', source: 'PROFESSIONAL', sourceRef: 'aide:x', observedAt: '2026-11-10T10:00:00Z', caseId: 'c1', p: 'u1' },
    { id: 'o2', episodeId: 'e1', dimension: 'OFFICIAL_RESPONSE', valueCode: 'GRANTED', source: 'OFFICIAL', sourceRef: 'aide:x', observedAt: '2026-11-20T10:00:00Z', caseId: 'c1', p: 'u1' },
  ];
  it('a completed démarche or an official answer is never a service delivered nor help received: both stay « inconnu / non confirmé »', async () => {
    OPEN.add('pro.case_management');
    const db = fakeDb([closedEpisode, [/"episodeId" IN \(/, admin], [/dimension IN \('SERVICE_DELIVERED'/, admin]]);
    const p = await M.structurePilotage(ADMIN, { period: 'month' }, { db, env: {}, now: NOW });
    expect(rowOf(p, 'out.applications').value).toBe(1);
    expect(rowOf(p, 'out.official_responses').value).toBe(1);
    expect(rowOf(p, 'out.service_delivered').value).toBe(0);
    expect(rowOf(p, 'out.citizen_receipt').respondents).toMatchObject({ eligible: 1, respondents: 0, withheld: true });
    expect(rowOf(p, 'q.receipt_unconfirmed')).toMatchObject({ value: 1, denominator: 1 });
    expect(rowOf(p, 'q.service_unknown')).toMatchObject({ value: 1, denominator: 1 });
    expect(rowOf(p, 'q.outcome_unknown')).toMatchObject({ value: 0, denominator: 0 });
  });
  it('the observation reads are bounded and ordered; reaching the cap makes the rows « non mesuré » (TRUNCATED), never a partial count', async () => {
    OPEN.add('pro.case_management');
    const many = Array.from({ length: M.OBS_CAP + 1 }, (_, i) => ({ id: `o${i}`, episodeId: 'e1', dimension: 'SERVICE_DELIVERED', valueCode: 'DELIVERED', source: 'PROFESSIONAL', observedAt: '2026-11-10T10:00:00Z', caseId: 'c1', p: 'u1' }));
    const db = fakeDb([closedEpisode, [/"episodeId" IN \(/, []], [/dimension IN \('SERVICE_DELIVERED'/, many]]);
    const p = await M.structurePilotage(ADMIN, { period: 'month' }, { db, env: {}, now: NOW });
    const q = db.texts.find((t) => /dimension IN \('SERVICE_DELIVERED'/.test(t));
    expect(q).toMatch(/o\."observedAt" >= \$\d+ AND o\."observedAt" < \$\d+/);
    expect(q).toMatch(/ORDER BY o\."observedAt", o\.id LIMIT \$\d+/);
    expect(rowOf(p, 'out.service_delivered')).toMatchObject({ value: null, status: 'TRUNCATED' });
  });
  it('the running month is protected like an export: 7 appointments of one unidentified person are withheld; a complete month keeps its internal total', async () => {
    OPEN.add('pro.agenda');
    const rules = [[/AS past/, [{ p: '?', past: 7, done: 7, noShow: 0, cancelled: 0 }]]];
    const mtd = await M.structurePilotage(ADMIN, { period: 'month_to_date' }, { db: fakeDb(rules), env: {}, now: NOW });
    expect(rowOf(mtd, 'att.appointments_past')).toMatchObject({ value: null, withheldBelow: 5 });
    expect(rowOf(mtd, 'att.attended')).toMatchObject({ value: null, withheldBelow: 5 });
    expect(mtd.protection).toMatchObject({ runningPeriodProtected: true, smallCellDistinctPeople: 5 });
    const month = await M.structurePilotage(ADMIN, { period: 'month' }, { db: fakeDb(rules), env: {}, now: NOW });
    expect(rowOf(month, 'att.appointments_past').value).toBe(7);
    expect(rowOf(month, 'att.attendance_rate')).toMatchObject({ value: null, withheldBelow: 5 });   // one person recorded: the rate is withheld
    expect(month.classification).toBe('INTERNAL_RESTRICTED');
  });
  it('JSON breakdowns are protected by distinct people (here 6 interventions of 2 people by channel)', async () => {
    OPEN.add('pro.case_management');
    const db = fakeDb([[/FROM "ProCaseContact"/, [{ channel: 'PHONE', p: 'a', n: 3 }, { channel: 'PHONE', p: 'b', n: 2 }, { channel: 'IN_PERSON', p: 'a', n: 1 }]]]);
    const p = await M.structurePilotage(ADMIN, { period: 'month' }, { db, env: {}, now: NOW });
    expect(rowOf(p, 'att.interventions_held')).toMatchObject({ value: 6, breakdown: { PHONE: null, IN_PERSON: null } });
    expect(JSON.stringify(p)).not.toMatch(/"_t"|"_d"|"_r"/);
  });
});
