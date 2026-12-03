/**
 * R11-M — pure outcome rules (api/lib/outcome-observations.js), periods in Paris time (api/_services/outcome-metrics.js pilotagePeriod), the social
 * referral next action and the declared reply window (api/_services/referral-lifecycle.js), the request contract of the social referral (no free text).
 * D1-§9-05, D1-§9-06, D1-§9-11, D1-§9-12, D1-§11B-08, D1-§11B-09, D3-M09, D3-M10.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/db/index.js', () => ({ db: {} }));

const O = await import('../../api/lib/outcome-observations.js');
const M = await import('../../api/_services/outcome-metrics.js');
const L = await import('../../api/_services/referral-lifecycle.js');
const P = await import('../../api/lib/social-referral-policy.js');

const obs = (id, source, value, at, extra = {}) => ({ id, episodeId: 'e1', goalKey: 'goal-0001', dimension: 'GOAL_ACHIEVEMENT', valueCode: value, source, observedAt: at, correctionOfId: null, ...extra });

describe('R11-M effective observations and disagreement', () => {
  it('a correction of the same source replaces the corrected row; the latest per source wins', () => {
    const rows = [obs('a', 'PROFESSIONAL', 'NOT_ACHIEVED', '2026-11-01'), obs('b', 'PROFESSIONAL', 'ACHIEVED', '2026-11-02', { correctionOfId: 'a' })];
    expect(O.effectiveObservations(rows).map((r) => r.id)).toEqual(['b']);
  });
  it('a professional row pointing at the person’s statement never erases it: the disagreement stays two rows', () => {
    const rows = [obs('c', 'CITIZEN', 'NOT_ACHIEVED', '2026-11-03'), obs('d', 'PROFESSIONAL', 'ACHIEVED', '2026-11-04', { correctionOfId: 'c' })];
    const eff = O.effectiveObservations(rows);
    expect(eff.map((r) => r.id).sort()).toEqual(['c', 'd']);
    const s = O.caseOutcomeSummary(rows);
    expect(s.items[0].bySource).toMatchObject({ CITIZEN: { value: 'NOT_ACHIEVED' }, PROFESSIONAL: { value: 'ACHIEVED' } });
    expect(s.items[0].disagreement).toBe(true);
    expect(s.disagreements).toBe(1);
  });
  it('UNKNOWN and PREFER_NOT_TO_SAY neither agree nor disagree; silence is not a value', () => {
    expect(O.disagree('UNKNOWN', 'ACHIEVED')).toBe(false);
    expect(O.disagree('ACHIEVED', 'PREFER_NOT_TO_SAY')).toBe(false);
    expect(O.disagree('ACHIEVED', null)).toBe(false);
    expect(O.disagree('ACHIEVED', 'PARTLY_ACHIEVED')).toBe(true);
  });
  it('service delivered (professional) vs help received (person) on their common scale only', () => {
    expect(O.serviceVersusReceipt('DELIVERED', 'NOT_RECEIVED')).toBe(true);
    expect(O.serviceVersusReceipt('PARTLY_DELIVERED', 'PARTLY_RECEIVED')).toBe(false);
    expect(O.serviceVersusReceipt('REFERRAL_PREPARED', 'RECEIVED')).toBeNull();
    expect(O.serviceVersusReceipt('DELIVERED', 'PREFER_NOT_TO_SAY')).toBeNull();
    const s = O.caseOutcomeSummary([{ id: 'x', episodeId: 'e9', dimension: 'SERVICE_DELIVERED', valueCode: 'DELIVERED', source: 'PROFESSIONAL', observedAt: '2026-11-01' },
      { id: 'y', episodeId: 'e9', dimension: 'CITIZEN_REPORTED_RECEIPT', valueCode: 'NOT_RECEIVED', source: 'CITIZEN', observedAt: '2026-11-05' }]);
    expect(s.episodes.e9).toEqual({ delivered: 'DELIVERED', received: 'NOT_RECEIVED', disagreement: true });
  });
});

describe('R11-M distributions, suppression and respondents', () => {
  it('median from 5 values, p90 from 10; unanswered items are never given a duration', () => {
    expect(O.distribution([1, 2, 3, 4])).toEqual({ n: 4, median: null, p90: null });
    expect(O.distribution([1, 2, 3, 4, 5])).toEqual({ n: 5, median: 3, p90: null });
    expect(O.distribution([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toEqual({ n: 10, median: 5.5, p90: 9.1 });
    expect(O.distribution([1, NaN, -2, 3, 4, 5, 6])).toMatchObject({ n: 5 });
  });
  it('small cells masked, with a complementary mask when only one is masked; totals are sums of published cells', () => {
    expect(O.suppressBreakdown({ A: 12, B: 3, C: 7 })).toEqual({ cells: { A: 12, B: null, C: null }, masked: 2, publishedTotal: 12, totalMasked: false });
    expect(O.suppressBreakdown({ A: 12, B: 3, C: 2 })).toMatchObject({ cells: { A: 12, B: null, C: null }, masked: 2 });
    expect(O.suppressBreakdown({ A: 12, B: 0, C: 7 })).toMatchObject({ cells: { A: 12, B: 0, C: 7 }, masked: 0 });
  });
  it('the person’s answers: eligible, respondents, non-respondents apart; withheld below 5 respondents; shares of respondents AND of eligible', () => {
    const few = O.respondentView({ eligible: 20, counts: { RECEIVED: 3, NOT_RECEIVED: 1 } });
    expect(few).toMatchObject({ eligible: 20, respondents: 4, nonRespondents: 16, withheld: true, cells: null });
    const v = O.respondentView({ eligible: 20, counts: { RECEIVED: 6, PARTLY_RECEIVED: 5, NOT_RECEIVED: 2 } });
    expect(v.respondents).toBe(13); expect(v.nonRespondents).toBe(7);
    expect(v.cells).toEqual({ RECEIVED: 6, PARTLY_RECEIVED: null, NOT_RECEIVED: null });
    expect(v.shareOfRespondents.RECEIVED).toBe(46.2); expect(v.shareOfEligible.RECEIVED).toBe(30);
  });
  it('CSV cells never run as a formula and keep their separators', () => {
    for (const bad of ['=HYPERLINK("x")', '+1', '-2', '@SUM(A1)', '\tx', '\rx']) expect(O.csvCell(bad).replace(/^"/, '')).toMatch(/^'/);
    expect(O.csvCell('a,b')).toBe('"a,b"'); expect(O.csvCell('a"b')).toBe('"a""b"'); expect(O.csvCell(null)).toBe('');
  });
});

describe('Owner decision 02/12/2026 — disclosure control (k distinct people, complement, zeros, denominators, linked totals)', () => {
  const people = (...ids) => new Set(ids);
  it('k counts DISTINCT people, never events: 9 events of 2 people are masked; the threshold stays configurable (≥ 5)', () => {
    const r = O.protectCells({ A: { n: 9, set: people('p1', 'p2') }, B: { n: 6, set: people('p3', 'p4', 'p5', 'p6', 'p7', 'p8') }, C: { n: 7, set: people('p9', 'q1', 'q2', 'q3', 'q4', 'q5', 'q6') } }, 5);
    expect(r.cells.A).toBeNull();
    expect(r.masked).toHaveLength(2);   // the complement: the smallest published cell (B) goes with it
    expect(r.cells).toEqual({ A: null, B: null, C: 7 });
    expect(O.protectCells({ A: { n: 6, set: people('a', 'b', 'c', 'd', 'e', 'f') } }, 7).cells.A).toBeNull();   // a stricter k applies as configured
  });
  it('complement: the masked cells together must cover k distinct people, else more are masked; when none is left the total is masked too (zeros included)', () => {
    expect(O.suppressBreakdown({ A: 12, B: 2, C: 2 })).toMatchObject({ cells: { A: null, B: null, C: null }, totalMasked: false });   // B + C = 4 < 5: A goes too
    const z = O.protectCells({ A: { n: 3, set: people('a', 'b', 'c') }, Z: { n: 0, set: people() } }, 5);
    expect(z).toEqual({ cells: { A: null, Z: null }, masked: ['A', 'Z'], totalMasked: true });   // a zero next to the only masked cell would give it back
    const shared = O.protectCells({ A: { n: 4, set: people('x', 'y') }, B: { n: 4, set: people('x', 'y') }, C: { n: 9, set: people('1', '2', '3', '4', '5', '6') } }, 5);
    expect(shared.cells).toEqual({ A: null, B: null, C: null });   // A ∪ B is still two people: C has to go as well
    expect(O.protectCells({ A: { n: 7, set: people('a', 'b', 'c', 'd', 'e') }, F: null }, 5)).toEqual({ cells: { A: 7, F: null }, masked: [], totalMasked: false });   // a family not measured stays aside
  });
  it('the person’s answers count distinct respondents: 6 answers of 2 people are withheld', () => {
    expect(O.respondentView({ eligible: 9, counts: { RECEIVED: 6 }, persons: { RECEIVED: people('a', 'b') } })).toMatchObject({ respondents: 6, withheld: true, cells: null });
    const v = O.respondentView({ eligible: 12, counts: { RECEIVED: 6, NOT_RECEIVED: 1 }, persons: { RECEIVED: people('a', 'b', 'c', 'd', 'e', 'f'), NOT_RECEIVED: people('g') } });
    expect(v).toMatchObject({ withheld: false, cells: { RECEIVED: null, NOT_RECEIVED: null } });   // one small cell takes the other with it
    expect(O.respondentView({ eligible: 9, counts: { RECEIVED: 4, NOT_RECEIVED: 2 }, persons: { RECEIVED: people('a', 'b', 'c', 'd'), NOT_RECEIVED: people('a', 'b') } })).toMatchObject({ withheld: true });
  });
  const r = (id, n, ids, extra = {}) => { const x = { id, value: n, ...extra }; Object.defineProperty(x, '_t', { value: { n, set: new Set(ids), cells: null }, enumerable: false }); return x; };
  it('linked totals: sent = accepted + declined + expired + still pending — a small pending rest masks a part, the parts are never all published', () => {
    const P = (n, from = 0) => Array.from({ length: n }, (_, i) => `p${from + i}`);
    const rows = [r('ref.out.sent', 12, P(12)), r('ref.out.accepted', 6, P(6)), r('ref.out.declined', 5, P(5, 6)), r('ref.out.expired', 0, [])];
    const m = M.maskedTotals(rows, 5);
    expect(m.has('ref.out.sent')).toBe(false);
    expect(m.has('ref.out.accepted') || m.has('ref.out.declined')).toBe(true);   // the one pending referral (12 − 6 − 5) cannot be derived
    expect(JSON.stringify(rows)).not.toMatch(/p0|"_t"/);   // the people never serialise
    const big = [r('ref.out.sent', 12, P(12)), r('ref.out.accepted', 7, P(7)), r('ref.out.declined', 5, P(5, 7))];
    expect([...M.maskedTotals(big, 5)]).toEqual([]);
  });
  it('a masked total masks its parts and what is counted over it (zeros included); a figure without known people is never published', () => {
    const rows = [r('att.appointments_past', 7, ['?']), r('att.attended', 4, ['?']), r('att.no_show', 0, []), r('att.not_recorded', 3, ['?'])];
    expect([...M.maskedTotals(rows, 5)].sort()).toEqual(['att.appointments_past', 'att.attended', 'att.no_show', 'att.not_recorded']);
    expect([...M.maskedTotals([{ id: 'req.auto_allocated', value: 9 }], 5)]).toEqual(['req.auto_allocated']);
  });
  it('tallies count events and the CERTAINLY distinct people per code (accounts only: AIPD § 12 risk 3); an unknown, a case or a guest never counts toward k', () => {
    const t = M.tally([{ p: 'u:a', code: 'X' }, { p: 'u:a', code: 'X' }, { p: null, code: 'Y' }, { p: undefined, code: 'Y', n: 3 }, { p: 'case:c1', code: 'Y' }, { p: 'guest:h', code: 'X' }], (x) => x.code, ['Z']);
    expect(t.n).toBe(8); expect(t.set.size).toBe(1);
    expect(Object.fromEntries(Object.entries(t.cells).map(([c, v]) => [c, [v.n, v.set.size]]))).toEqual({ Z: [0, 0], X: [3, 1], Y: [5, 0] });
    for (const p of ['u:x1', 'u:9']) expect(M.certainPerson(p), p).toBe(true);
    for (const p of ['?', 'u:', 'case:1', 'dossier:1', 'sref:1', 'guest:ab', 'x1', null, undefined]) expect(M.certainPerson(p), String(p)).toBe(false);
  });
  it('differencing: one time grain for the export (complete calendar quarters), the dictionary threshold ≥ 5 and its note', () => {
    expect(M.ABS_PERIOD).toBe('quarter');
    expect(M.ABS_COLUMNS.at(-1)).toBe('classification');
    expect(M.CLASSIFICATION).toEqual({ internal: 'INTERNAL_RESTRICTED', anonymous: 'ANONYMOUS_AGGREGATE' });
    expect(M.THRESHOLD_NOTE).toMatch(/ne prouve pas l’anonymat/);
    expect(M.safeLabel('jean.dupont@example.org')).toBe('Membre'); expect(M.safeLabel('Camille')).toBe('Camille');
  });
});

describe('R11-M periods in Europe/Paris', () => {
  it('last complete month across the year end (winter time: UTC+1)', () => {
    const p = M.pilotagePeriod('month', new Date('2026-01-15T10:00:00Z'));
    expect(p).toMatchObject({ label: '2025-12', complete: true });
    expect(p.from.toISOString()).toBe('2025-11-30T23:00:00.000Z'); expect(p.to.toISOString()).toBe('2025-12-31T23:00:00.000Z');
  });
  it('a period across the DST change (summer time: UTC+2) and a quarter', () => {
    const p = M.pilotagePeriod('month', new Date('2026-05-02T00:30:00+02:00'));
    expect(p.label).toBe('2026-04'); expect(p.from.toISOString()).toBe('2026-03-31T22:00:00.000Z'); expect(p.to.toISOString()).toBe('2026-04-30T22:00:00.000Z');
    const q = M.pilotagePeriod('quarter', new Date('2026-04-01T00:30:00+02:00'));   // 31 March 22:30 UTC: already Q2 in Paris
    expect(q.label).toBe('2026-T1'); expect(q.from.toISOString()).toBe('2025-12-31T23:00:00.000Z'); expect(q.to.toISOString()).toBe('2026-03-31T22:00:00.000Z');
    const y = M.pilotagePeriod('year', new Date('2026-12-01T12:00:00Z'));
    expect(y.from.toISOString()).toBe('2024-12-31T23:00:00.000Z'); expect(y.to.toISOString()).toBe('2025-12-31T23:00:00.000Z');
  });
  it('the running month is marked incomplete and ends now', () => {
    const now = new Date('2026-12-01T08:00:00Z');
    const p = M.pilotagePeriod('month_to_date', now);
    expect(p.complete).toBe(false); expect(p.to).toBe(now); expect(p.from.toISOString()).toBe('2026-11-30T23:00:00.000Z');
  });
});

describe('R11-M referral lifecycle (both families kept apart)', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const d = (days) => new Date(now.getTime() + days * 864e5);
  it('social next action: acknowledge, then answer, by the receiver; late = a human follow-up, never a decision', () => {
    expect(L.socialNextActionOf({ status: 'SENT', dueAt: d(3) }, { now })).toEqual({ nextAction: { code: 'RECEIVER_ACKNOWLEDGE', by: 'RECEIVER', dueAt: d(3) }, needsFollowUp: false });
    expect(L.socialNextActionOf({ status: 'SENT', dueAt: d(-1), acknowledgedAt: d(-5) }, { now })).toEqual({ nextAction: { code: 'RECEIVER_ANSWER', by: 'RECEIVER', dueAt: d(-1) }, needsFollowUp: true });
    expect(L.socialNextActionOf({ status: 'ACCEPTED', respondedAt: d(-15) }, { now }).needsFollowUp).toBe(true);
    expect(L.socialNextActionOf({ status: 'DECLINED', respondedAt: d(-20) }, { now })).toEqual({ nextAction: { code: 'SENDER_NEXT', by: 'SENDER' }, needsFollowUp: true });
    expect(L.socialNextActionOf({ status: 'DECLINED', respondedAt: d(-20) }, { now, hasNext: true })).toEqual({ nextAction: null, needsFollowUp: false });
    expect(L.socialNextActionOf({ status: 'PENDING_CITIZEN' }, { now }).nextAction.by).toBe('CITIZEN');
    for (const st of ['COMPLETED', 'WITHDRAWN', 'CANCELLED', 'CLOSED']) expect(L.socialNextActionOf({ status: st }, { now })).toEqual({ nextAction: null, needsFollowUp: false });
  });
  it('the declared reply window: an integer of 2 to 30 days, else the historical defaults (5 pro, 10 social) — never a legal deadline', () => {
    expect(L.cleanReplyWindow({ days: 7 })).toBe(7); expect(L.cleanReplyWindow(30)).toBe(30);
    for (const bad of [1, 31, 7.5, '7 jours', null, { days: 'x' }]) expect(L.cleanReplyWindow(bad), String(bad)).toBeNull();
    expect(L.DEFAULT_REPLY_DAYS).toEqual({ pro: 5, social: 10 });
  });
  it('social request contract: acknowledge and a follow-up link are accepted; any free text still refused', () => {
    expect(P.socialReferralRequestRefusal('pro', { method: 'POST', body: { action: 'acknowledge', id: 'abc' } })).toBeNull();
    expect(P.socialReferralRequestRefusal('pro', { method: 'POST', body: { action: 'propose', toStructureId: 's2', reasonCodes: ['HOUSING'], previousReferralId: 'r-1' } })).toBeNull();
    expect(P.socialReferralRequestRefusal('pro', { method: 'POST', body: { action: 'propose', toStructureId: 's2', reasonCodes: ['HOUSING'], previousReferralId: 'r 1; drop' } })).toMatchObject({ code: 'INVALID_PREVIOUS' });
    expect(P.socialReferralRequestRefusal('pro', { method: 'POST', body: { action: 'acknowledge', id: 'abc', message: 'Mme X est malade' } })).toMatchObject({ code: 'FIELD_NOT_ALLOWED' });
    expect(P.socialReferralRequestRefusal('pro', { method: 'POST', body: { action: 'propose', toStructureId: 's2', reasonCodes: ['HOUSING'], note: 'texte' } })).toMatchObject({ code: 'FIELD_NOT_ALLOWED' });
  });
});
