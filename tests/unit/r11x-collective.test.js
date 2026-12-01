/**
 * R11-X M03 — collective actions: the pure rules of api/_services/collective-actions.js (metadata, on-site sessions, attendance counts, report maths with
 * denominators, export masking, staff labels without e-mail, period) and the fail-closed answer without migration 0053.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/db/index.js', () => ({ db: { execute: vi.fn() } }));
vi.mock('../../api/_utils/auth.js', () => ({ logProAudit: vi.fn() }));

const C = await import('../../api/_services/collective-actions.js');
const NOW = new Date('2026-12-01T10:00:00Z');

describe('collective actions — rules', () => {
  it('metadata: closed programme and mode lists; responsible members must be active members; the creator by default', () => {
    expect(C.normaliseMeta({ programmeCode: 'X' }, ['u1'], 'u1')).toEqual({ ok: false, code: 'INVALID_PROGRAMME' });
    expect(C.normaliseMeta({ programmeCode: 'BUDGET', registrationMode: 'PAPER' }, ['u1'], 'u1')).toEqual({ ok: false, code: 'INVALID_REGISTRATION_MODE' });
    expect(C.normaliseMeta({ programmeCode: 'BUDGET', responsibleProUserIds: ['other'] }, ['u1'], 'u1')).toEqual({ ok: false, code: 'RESPONSIBLE_NOT_MEMBER' });
    const ok = C.normaliseMeta({ programmeCode: 'LANGUAGE', seriesLabel: '<b>Cycle</b> FLE' }, ['u1', 'u2'], 'u1');
    expect(ok).toEqual({ ok: true, meta: { programmeCode: 'LANGUAGE', registrationMode: 'ONLINE', responsibleProUserIds: ['u1'], seriesLabel: 'Cycle FLE' } });
    expect(C.normaliseMeta({ programmeCode: 'OTHER', responsibleProUserIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }, ['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'a').code).toBe('TOO_MANY_RESPONSIBLES');
  });

  it('an on-site-only session may be recorded after it took place; an online one may not be submitted in the past', () => {
    const d = { title: 'Atelier', summary: 'Un atelier collectif de vingt caractères', body: 'Programme détaillé de la séance.', translations: {}, organizerName: 'Centre',
      startsAt: new Date('2026-11-20T10:00:00Z'), endsAt: new Date('2026-11-20T12:00:00Z'), registrationClosesAt: null, venueName: 'Salle', venueAddress: '1 rue X', venueCommune: 'Strasbourg',
      capacity: 10, accessibilityFeatures: ['STEP_FREE_ACCESS'], accessibilityNote: null };
    expect(C.activityProblems(d, 'ONLINE', NOW)).toContain('START_IN_THE_PAST');
    expect(C.activityProblems(d, 'ON_SITE_ONLY', NOW)).toEqual([]);
    expect(C.activityProblems({ ...d, accessibilityFeatures: [] }, 'ON_SITE_ONLY', NOW)).toContain('ACCESSIBILITY_INFORMATION_REQUIRED');
  });

  it('attendance is counts only, bounded by the registrations; no registered counts for an on-site-only session', () => {
    expect(C.normaliseAttendance({ names: ['A'] }, { registered: 3, mode: 'ONLINE' })).toEqual({ ok: false, code: 'COUNTS_ONLY' });
    expect(C.normaliseAttendance({ registeredAttended: -1 }, { registered: 3, mode: 'ONLINE' }).code).toBe('INVALID_COUNT');
    expect(C.normaliseAttendance({ registeredAttended: 1.5 }, { registered: 3, mode: 'ONLINE' }).code).toBe('INVALID_COUNT');
    expect(C.normaliseAttendance({ registeredAttended: 3, noShow: 1 }, { registered: 3, mode: 'ONLINE' }).code).toBe('MORE_THAN_REGISTERED');
    expect(C.normaliseAttendance({ registeredAttended: 1 }, { registered: 0, mode: 'ON_SITE_ONLY' }).code).toBe('NO_ONLINE_REGISTRATION');
    expect(C.normaliseAttendance({ walkIn: 12 }, { registered: 0, mode: 'ON_SITE_ONLY' })).toEqual({ ok: true, value: { registeredAttended: 0, noShow: 0, walkIn: 12 } });
  });

  it('report: denominators, cancelled sessions apart, non-recorded attendance never counted as zero', () => {
    const past = '2026-11-25T10:00:00Z'; const fut = '2026-12-20T10:00:00Z';
    const items = [
      { id: 'a', status: 'published', capacity: 10, startsAt: past, programmeCode: 'BUDGET', registrationMode: 'ONLINE', accessibilityFeatures: ['FALC_MATERIALS'], attendance: { registeredAttended: 6, noShow: 2, walkIn: 1 } },
      { id: 'b', status: 'published', capacity: 10, startsAt: past, programmeCode: 'BUDGET', registrationMode: 'ONLINE', accessibilityFeatures: [], attendance: null },
      { id: 'c', status: 'published', capacity: 20, startsAt: fut, programmeCode: 'RIGHTS', registrationMode: 'ONLINE', accessibilityFeatures: [] },
      { id: 'd', status: 'cancelled', capacity: 30, startsAt: past, programmeCode: 'RIGHTS', registrationMode: 'ONLINE', accessibilityFeatures: [] },
      { id: 'e', status: 'draft', capacity: 15, startsAt: past, programmeCode: 'DIGITAL_INCLUSION', registrationMode: 'ON_SITE_ONLY', accessibilityFeatures: [], attendance: { registeredAttended: 0, noShow: 0, walkIn: 9 } },
    ];
    const counts = new Map([['a', { registered: 8, needs: { FALC_MATERIALS: 2, LSF_INTERPRETATION: 1 } }], ['b', { registered: 4, needs: {} }], ['c', { registered: 3, needs: {} }], ['d', { registered: 9, needs: {} }]]);
    const r = C.buildReport(items, counts, NOW);
    expect(r.sessions).toEqual({ planned: 4, held: 3, upcoming: 1, cancelled: 1, onSiteOnly: 1 });
    expect(r.places.offeredOnline).toBe(40);
    expect(r.registrations.fillRate).toEqual({ numerator: 15, denominator: 40, value: 37.5 });
    expect(r.attendance).toMatchObject({ sessionsRecorded: 2, sessionsNotRecorded: 1, registeredAttended: 6, noShow: 2, walkIn: 10, total: 16 });
    expect(r.attendance.attendanceRate).toEqual({ numerator: 6, denominator: 8, value: 75 });
    expect(r.accessibility).toMatchObject({ needs: { FALC_MATERIALS: 2, LSF_INTERPRETATION: 1 }, needsTotal: 3 });
    expect(r.accessibility.matchedByAnnouncedArrangement).toEqual({ numerator: 2, denominator: 3, value: 66.7 });
    expect(r.byProgramme.BUDGET).toEqual({ sessions: 2, places: 20, registrations: 12, attended: 7 });
    expect(C.buildReport([], new Map(), NOW).registrations.fillRate.value).toBeNull();
  });

  it('export masks cells 1–4 and rates built on small numbers; formula starters are neutralised', () => {
    expect([0, 1, 4, 5, 12].map(C.maskCell)).toEqual(['0', '<5', '<5', '5', '12']);
    const r = C.buildReport([{ id: 'a', status: 'published', capacity: 3, startsAt: '2026-11-25T10:00:00Z', programmeCode: 'BUDGET', registrationMode: 'ONLINE', accessibilityFeatures: [], attendance: { registeredAttended: 2, noShow: 1, walkIn: 0 } }],
      new Map([['a', { registered: 3, needs: { QUIET_SPACE: 1 } }]]), NOW);
    const csv = C.reportCsv(r, { from: '2026-11-01', to: '2026-11-30' });
    expect(csv).toContain('"presents_inscrits";"<5"');
    expect(csv).toContain('"taux_presence";"masque"');
    expect(csv).toContain('"besoin_QUIET_SPACE";"<5"');
    expect(csv.split('\r\n')[0]).toBe('"indicateur";"valeur";"denominateur"');
  });

  it('staff labels never carry an e-mail; periods are bounded', () => {
    expect(C.staffLabel({ id: 'u-abcd1234', displayName: 'Camille Dupont-Martin' })).toBe('Camille D.');
    expect(C.staffLabel({ id: 'u-abcd1234', displayName: '' })).toBe('Membre 1234');
    expect(C.staffLabel({ id: 'x', displayName: 'Sam' })).toBe('Sam');
    expect(C.periodOf({ from: '2026-01-01', to: '2025-01-01' })).toBeNull();
    expect(C.periodOf({ from: '2020-01-01', to: '2026-01-01' })).toBeNull();
    expect(C.periodOf({ from: 'x' })).toBeNull();
    expect(C.periodOf({}, NOW)).toEqual({ from: '2026-09-02', to: '2027-03-01' });
  });

  it('fail-closed: without migration 0053 every call answers 503 and nothing else is queried', async () => {
    const execute = vi.fn(async () => ({ rows: [{ ok: false }] }));
    const svc = C.collectiveActions({ db: { execute }, audit: vi.fn() });
    const ctx = { structureId: 's', userId: 'u', role: 'structure_admin' };
    for (const out of [await svc.list(ctx), await svc.create(ctx, { programmeCode: 'BUDGET' }), await svc.report(ctx, {}), await svc.attendance(ctx, 'abcdefgh-1', { walkIn: 1 })]) {
      expect(out).toMatchObject({ ok: false, status: 503, code: 'ACADEMY_NOT_AVAILABLE' });
    }
    expect(execute).toHaveBeenCalledTimes(1);   // the schema presence is read once per minute per client, nothing else
  });
});
