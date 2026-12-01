/**
 * R11 phase D — the pure allocation rules (api/lib/rdv-allocation-rules.js): transparent eligibility with reason codes, capacity-relative load,
 * deterministic and NON-STARVING choice (no id / alphabetical bias), continuity, replacement windows. Register D2-§3-01…04, D2-§3-08, D2-§5-04.
 */
import { describe, expect, it } from 'vitest';
import { CODES, RULE_VERSION, capacityState, chooseMember, insideWindows, parisWeek, rankByLoad, staticEligibility, weeklyMinutes } from '../../api/lib/rdv-allocation-rules.js';

const member = (extra = {}) => ({ bookable: true, selectable: false, serviceIds: ['s1'], ...extra });

describe('static eligibility', () => {
  it('records why a member is not eligible, one transparent code each', () => {
    expect(staticEligibility({ member: undefined, scopeRefusal: null, mode: 'IN_PERSON' }).codes).toEqual([CODES.NOT_BOOKABLE]);
    expect(staticEligibility({ member: member({ bookable: false }), scopeRefusal: null, mode: 'IN_PERSON' }).codes).toEqual([CODES.NOT_BOOKABLE]);
    expect(staticEligibility({ member: member(), scopeRefusal: 'SERVICE_SCOPE_UNCONFIRMED', mode: 'IN_PERSON' }).codes).toEqual(['SERVICE_SCOPE_UNCONFIRMED']);
    expect(staticEligibility({ member: member({ modes: ['IN_PERSON'] }), scopeRefusal: null, mode: 'VIDEO' }).codes).toEqual([CODES.MODE_NOT_OFFERED]);
    expect(staticEligibility({ member: member(), scopeRefusal: null, mode: 'IN_PERSON' })).toEqual({ ok: true, codes: [CODES.ELIGIBLE], windows: null });
  });

  it('functions are a filter of CONFIRMED functions only — never inferred (no job title enters the rules)', () => {
    const base = { member: member(), scopeRefusal: null, mode: 'IN_PERSON', requiredFunctions: ['social.worker'] };
    expect(staticEligibility({ ...base, confirmedFunctions: new Set() }).codes).toEqual([CODES.FUNCTION_NOT_CONFIRMED]);
    expect(staticEligibility({ ...base, confirmedFunctions: new Set(['admin.staff']) }).ok).toBe(false);
    expect(staticEligibility({ ...base, confirmedFunctions: new Set(['social.worker', 'cesf']) }).ok).toBe(true);
    // a multi-function professional qualifies through any one of the required functions
    expect(staticEligibility({ ...base, requiredFunctions: ['cesf', 'educator'], confirmedFunctions: new Set(['social.worker', 'cesf']) }).ok).toBe(true);
  });

  it('a replacement covers a colleague’s service only inside its window', () => {
    const w = { start: new Date('2027-01-04T08:00:00Z'), end: new Date('2027-01-09T00:00:00Z') };
    const v = staticEligibility({ member: member({ serviceIds: ['s2'] }), scopeRefusal: 'SERVICE_NOT_AUTHORISED', mode: 'IN_PERSON', replacementWindows: [w] });
    expect(v.ok).toBe(true);
    expect(v.codes).toEqual([CODES.REPLACEMENT_COVER, CODES.ELIGIBLE]);
    expect(insideWindows(v.windows, new Date('2027-01-05T09:00:00Z'), new Date('2027-01-05T09:30:00Z'))).toBe(true);
    expect(insideWindows(v.windows, new Date('2027-01-10T09:00:00Z'), new Date('2027-01-10T09:30:00Z'))).toBe(false);
    expect(insideWindows(null, new Date(), new Date())).toBe(true);
  });
});

describe('capacity relative to declared working time', () => {
  const usage = { dayCount: 2, weekCount: 5, weekMinutes: 300 };
  it('basis: declared minutes, else the member’s own weekly hours, else the structure’s opening hours (NONE)', () => {
    expect(capacityState({ capacity: { minutesPerWeek: 600 }, usage, durationMinutes: 30, memberWeeklyMinutes: 1200, structureWeeklyMinutes: 2400 })).toMatchObject({ basis: 'DECLARED_CAPACITY', ratio: 0.5, code: null });
    expect(capacityState({ capacity: undefined, usage, durationMinutes: 30, memberWeeklyMinutes: 1200, structureWeeklyMinutes: 2400 })).toMatchObject({ basis: 'MEMBER_HOURS', ratio: 0.25 });
    expect(capacityState({ capacity: undefined, usage, durationMinutes: 30, memberWeeklyMinutes: null, structureWeeklyMinutes: 2400 })).toMatchObject({ basis: 'NONE', ratio: 0.125 });
  });
  it('a full member is not eligible (per day, per week, minutes)', () => {
    expect(capacityState({ capacity: { appointmentsPerDay: 2 }, usage, durationMinutes: 30, memberWeeklyMinutes: null, structureWeeklyMinutes: 600 }).code).toBe(CODES.CAPACITY_DAY_FULL);
    expect(capacityState({ capacity: { appointmentsPerWeek: 5 }, usage, durationMinutes: 30, memberWeeklyMinutes: null, structureWeeklyMinutes: 600 }).code).toBe(CODES.CAPACITY_WEEK_FULL);
    expect(capacityState({ capacity: { minutesPerWeek: 320 }, usage, durationMinutes: 30, memberWeeklyMinutes: null, structureWeeklyMinutes: 600 }).code).toBe(CODES.CAPACITY_MINUTES_FULL);
    expect(capacityState({ capacity: { minutesPerWeek: 330 }, usage, durationMinutes: 30, memberWeeklyMinutes: null, structureWeeklyMinutes: 600 }).code).toBeNull();
  });
  it('weekly minutes of ranges (duplicates across modalities counted once); the Paris week starts on Monday 00:00', () => {
    expect(weeklyMinutes([{ weekday: 1, startTime: '09:00', endTime: '12:00' }, { weekday: 1, startTime: '09:00', endTime: '12:00' }, { weekday: 2, startTime: '14:00', endTime: '15:30' }])).toBe(270);
    const w = parisWeek(new Date('2027-01-07T10:00:00Z'));   // a Thursday
    expect(w.from.toISOString()).toBe('2027-01-03T23:00:00.000Z');   // Monday 4 January 00:00 in Paris (UTC+1)
    expect(w.to.getTime() - w.from.getTime()).toBe(7 * 86_400_000);
  });
});

describe('choice: deterministic, capacity-relative, non-starving', () => {
  it('lowest ratio wins; ties → least recently allocated; then a rotation that is not the id order', () => {
    expect(rankByLoad([{ id: 'a', ratio: 0.5, lastAllocatedAt: null }, { id: 'b', ratio: 0.2, lastAllocatedAt: null }], 'x')).toEqual({ order: ['b', 'a'], reason: CODES.LOWEST_LOAD_RATIO });
    expect(rankByLoad([{ id: 'a', ratio: 0.2, lastAllocatedAt: new Date(2) }, { id: 'b', ratio: 0.2, lastAllocatedAt: new Date(1) }], 'x').order[0]).toBe('b');
    expect(rankByLoad([{ id: 'a', ratio: 0.2, lastAllocatedAt: new Date(1) }, { id: 'b', ratio: 0.2, lastAllocatedAt: null }], 'x').order[0]).toBe('b');   // never allocated first
    // all equal: the rotation decides, and over many slots every member wins some (no alphabetical / id bias)
    const wins = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 300; i += 1) {
      const r = rankByLoad([{ id: 'a', ratio: 0, lastAllocatedAt: null }, { id: 'b', ratio: 0, lastAllocatedAt: null }, { id: 'c', ratio: 0, lastAllocatedAt: null }], `slot-${i}`);
      expect(r.reason).toBe(CODES.TIE_ROTATION);
      wins[/** @type {'a'|'b'|'c'} */ (r.order[0])] += 1;
    }
    for (const n of Object.values(wins)) expect(n).toBeGreaterThan(60);
    // same inputs → same answer
    const free = [{ id: 'a', ratio: 0.1, lastAllocatedAt: null }, { id: 'b', ratio: 0.1, lastAllocatedAt: null }];
    expect(rankByLoad(free, 's')).toEqual(rankByLoad([...free].reverse(), 's'));
  });

  it('over a long run, allocations follow declared capacity (part-time gets its share, nobody starves)', () => {
    const cap = { full1: 2100, full2: 2100, half: 1050 };
    /** @type {Record<string, { minutes: number, last: Date | null, count: number }>} */
    const state = Object.fromEntries(Object.keys(cap).map((id) => [id, { minutes: 0, last: null, count: 0 }]));
    for (let i = 0; i < 100; i += 1) {
      const free = Object.keys(cap).map((id) => ({ id, ratio: state[id].minutes / cap[/** @type {keyof typeof cap} */ (id)], lastAllocatedAt: state[id].last }));
      const d = chooseMember({ free, choiceKind: 'ANY', previousIds: [], replacing: new Map(), continuity: false, seed: `slot-${i}` });
      const s = state[/** @type {string} */ (d.chosenId)];
      s.minutes += 30; s.count += 1; s.last = new Date(1_800_000_000_000 + i * 1000);
    }
    expect(state.full1.count + state.full2.count + state.half.count).toBe(100);
    expect(state.half.count).toBeGreaterThanOrEqual(18); expect(state.half.count).toBeLessThanOrEqual(22);   // 1050 / 5250 = 20 %
    expect(Math.abs(state.full1.count - state.full2.count)).toBeLessThanOrEqual(1);
  });

  it('continuity first when enabled (previous professional, else the colleague replacing them); never when disabled; explicit choices kept', () => {
    const free = [{ id: 'a', ratio: 0.9, lastAllocatedAt: null }, { id: 'b', ratio: 0.1, lastAllocatedAt: null }];
    expect(chooseMember({ free, choiceKind: 'ANY', previousIds: ['a'], replacing: new Map(), continuity: true, seed: 's' })).toEqual({ chosenId: 'a', mode: 'AUTO', reasonCodes: [CODES.CONTINUITY_PREVIOUS], continuity: true });
    expect(chooseMember({ free, choiceKind: 'ANY', previousIds: ['a'], replacing: new Map(), continuity: false, seed: 's' }).chosenId).toBe('b');
    expect(chooseMember({ free: [free[1]], choiceKind: 'ANY', previousIds: ['gone'], replacing: new Map([['b', 'gone']]), continuity: true, seed: 's' }).reasonCodes).toEqual([CODES.CONTINUITY_REPLACEMENT]);
    expect(chooseMember({ free: [free[0]], choiceKind: 'ONE', previousIds: [], replacing: new Map(), continuity: true, seed: 's' })).toMatchObject({ chosenId: 'a', mode: 'CHOSEN' });
    expect(chooseMember({ free: [], choiceKind: 'ANY', previousIds: [], replacing: new Map(), continuity: true, seed: 's' }).chosenId).toBeNull();
  });

  it('the record format fits the ledger CHECKs (rule version, reason codes)', () => {
    expect(RULE_VERSION).toMatch(/^[a-z][a-z0-9_.-]{0,31}\/[0-9]{1,4}$/);
    for (const c of Object.values(CODES)) expect(c).toMatch(/^[A-Z][A-Z0-9_]{1,47}$/);
  });
});
