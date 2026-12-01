/**
 * R12 — B13 (X04 academy / events: waiting list, verified sources, audience, attendance counts, discovery filters, calendar file, the ADA console without
 * the structures' unsubmitted drafts) and B17 (privacy-preserving indicators in the metric dictionary: evt.*, rec.*, col.*, sig.*), offline. Exact
 * synthetic counts and the small-cell suppression; nothing here touches a database (tests/integration/r12-x04-b17-db.test.js does).
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  approvalProblems, AUDIENCES, isStructureDraft, MAX_SOURCES, normaliseDraft, normaliseEventAttendance, normaliseSources, OFFER_HOURS, publicFilters, utcDate,
} from '../../api/_services/academy-events.js';
import { computeEventIndicators, EVENT_METRICS, indicatorPeriod, maskSmall, rateOf } from '../../api/_services/event-indicators.js';
import { COLLECTIVE_METRICS } from '../../api/_services/collective-actions.js';
import { RECEPTION_METRICS } from '../../api/_services/reception.js';
import { INBOX_KINDS } from '../../api/_services/citizen-inbox.js';
import { buildPublicEventIcs } from '../../api/_utils/ics.js';
import { metricDef, metricDictionary, validateMetricDictionary } from '../../api/lib/metric-dictionary.js';
import { FAMILIES } from '../../api/lib/demand-signals.js';
import { CHECK_MARKERS } from '../../scripts/db-migrate-guard.mjs';

const NOW = new Date('2026-12-01T10:00:00Z');
const SRC = { url: 'https://www.service-public.fr/particuliers/vosdroits/F2', title: 'Fiche officielle', sourceDate: '2026-10-01', verifiedAt: '2026-11-20' };
const lesson = (over = {}) => normaliseDraft({ title: 'Comprendre un courrier', summary: 'Les rubriques d’un courrier administratif.', body: 'x'.repeat(220), sources: [SRC], ...over }, 'LESSON');
const clone = () => JSON.parse(JSON.stringify(metricDictionary()));

describe('R12 B13 — academy pages: audience and verified official sources (D-5)', () => {
  it('a page with one official, dated, recently checked source has no problem; without a source it cannot be approved', () => {
    expect(approvalProblems(lesson(), 'LESSON', NOW)).toEqual([]);
    expect(approvalProblems(lesson({ sources: [] }), 'LESSON', NOW)).toEqual(['SOURCE_REQUIRED']);
  });
  it('the address must be https on an official host; title, source date and check date are required; a check older than a year is stale', () => {
    expect(approvalProblems(lesson({ sources: [{ ...SRC, url: 'https://blog.example.com/aides' }] }), 'LESSON', NOW)).toEqual(['SOURCE_NOT_OFFICIAL']);
    expect(approvalProblems(lesson({ sources: [{ ...SRC, url: 'http://www.service-public.fr/x' }] }), 'LESSON', NOW)).toEqual(['SOURCE_NOT_OFFICIAL']);
    expect(approvalProblems(lesson({ sources: [{ ...SRC, url: 'https://evil.example/?gouv.fr' }] }), 'LESSON', NOW)).toEqual(['SOURCE_NOT_OFFICIAL']);
    expect(approvalProblems(lesson({ sources: [{ ...SRC, title: 'x' }] }), 'LESSON', NOW)).toEqual(['SOURCE_TITLE_REQUIRED']);
    expect(approvalProblems(lesson({ sources: [{ ...SRC, sourceDate: '2027-01-01' }] }), 'LESSON', NOW)).toEqual(expect.arrayContaining(['SOURCE_DATE_REQUIRED']));
    expect(approvalProblems(lesson({ sources: [{ ...SRC, verifiedAt: '2026-09-01' }] }), 'LESSON', NOW)).toEqual(['SOURCE_VERIFICATION_DATE_REQUIRED']);   // before the source
    expect(approvalProblems(lesson({ sources: [{ ...SRC, sourceDate: '2025-01-01', verifiedAt: '2025-11-30' }] }), 'LESSON', NOW)).toEqual(['SOURCE_VERIFICATION_STALE']);
    expect(approvalProblems(lesson({ sources: [{ ...SRC, sourceDate: '2025-01-01', verifiedAt: '2025-12-02' }] }), 'LESSON', NOW)).toEqual([]);
  });
  it('sources are normalised (markup removed, dates YYYY-MM-DD only, at most 8) and an unknown audience becomes ALL', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...SRC, url: `${SRC.url}${i}` }));
    expect(normaliseSources(many)).toHaveLength(MAX_SOURCES);
    expect(normaliseSources([{ url: ' https://www.legifrance.gouv.fr/x ', title: '<b>Code</b>', sourceDate: '01/10/2026', verifiedAt: 'hier' }]))
      .toEqual([{ url: 'https://www.legifrance.gouv.fr/x', title: 'Code', sourceDate: null, verifiedAt: null }]);
    expect(normaliseSources('nope')).toEqual([]);
    expect(lesson({ audience: 'PRO' }).audience).toBe('PRO');
    expect(lesson({ audience: 'ROBOTS' }).audience).toBe('ALL');
    expect(AUDIENCES).toEqual(['ALL', 'CITIZEN', 'PRO']);
  });
  it('an event may carry sources (optional) but a given source is checked too', () => {
    const ev = (sources) => normaliseDraft({ title: 'Atelier numérique', summary: 'Un atelier pour faire ses démarches en ligne.', body: 'Atelier collectif gratuit.', organizerName: 'Association X',
      startsAt: '2026-12-10T14:00:00Z', endsAt: '2026-12-10T16:00:00Z', venueName: 'Médiathèque', venueAddress: '1 rue Exemple', venueCommune: 'Strasbourg', capacity: 12,
      accessibilityFeatures: ['STEP_FREE_ACCESS'], sources }, 'EVENT');
    expect(approvalProblems(ev([]), 'EVENT', NOW)).toEqual([]);
    expect(approvalProblems(ev([{ ...SRC, url: 'https://example.org' }]), 'EVENT', NOW)).toEqual(['SOURCE_NOT_OFFICIAL']);
  });
});

describe('R12 B13 — discovery filters, attendance counts, the ADA console scope, calendar file', () => {
  it('public filters keep only known values (anything else is dropped, never an error)', () => {
    expect(publicFilters({ commune: ' Schiltigheim ', feature: 'LSF_INTERPRETATION', from: '2026-12-01', to: '2026-12-31', available: '1', audience: 'PRO' }))
      .toEqual({ commune: 'Schiltigheim', feature: 'LSF_INTERPRETATION', from: '2026-12-01', to: '2026-12-31', available: true, audience: 'PRO' });
    expect(publicFilters({ commune: '<script>', feature: 'TELEPORT', from: '1/12/2026', available: 'yes', audience: 'ALL' })).toEqual({});
    expect(publicFilters({ from: '2026-12-31', to: '2026-12-01' })).toEqual({ from: '2026-12-31' });
    expect(publicFilters()).toEqual({});
  });
  it('attendance is COUNTS only, bounded by the registrations; a list of persons is refused', () => {
    expect(normaliseEventAttendance({ registeredAttended: 7, noShow: 2, walkIn: 3 }, 9)).toEqual({ ok: true, value: { registeredAttended: 7, noShow: 2, walkIn: 3 } });
    expect(normaliseEventAttendance({ registeredAttended: 8, noShow: 2 }, 9)).toEqual({ ok: false, code: 'MORE_THAN_REGISTERED' });
    expect(normaliseEventAttendance({ registeredAttended: -1 }, 9)).toEqual({ ok: false, code: 'INVALID_COUNT' });
    expect(normaliseEventAttendance({ registeredAttended: 1.5 }, 9)).toEqual({ ok: false, code: 'INVALID_COUNT' });
    expect(normaliseEventAttendance({ registeredAttended: 1, names: ['A. B.'] }, 9)).toEqual({ ok: false, code: 'COUNTS_ONLY' });
    expect(normaliseEventAttendance({}, 0)).toEqual({ ok: true, value: { registeredAttended: 0, noShow: 0, walkIn: 0 } });
  });
  it('a structure’s unsubmitted draft is not an ADA editorial item (the R11 cross-cutting note); its submitted or published items are', () => {
    expect(isStructureDraft({ status: 'draft', createdBy: 'pro:u1' })).toBe(true);
    expect(isStructureDraft({ status: 'review', createdBy: 'pro:u1' })).toBe(false);
    expect(isStructureDraft({ status: 'published', createdBy: 'pro:u1' })).toBe(false);
    expect(isStructureDraft({ status: 'draft', createdBy: 'admin@example.test' })).toBe(false);
  });
  it('the calendar file of a public event holds its title, time, place and page only (no METHOD, no attendee); a cancelled event says so', () => {
    const ics = buildPublicEventIcs({ slug: 'atelier-abc123', title: 'Atelier; numérique', startAt: new Date('2026-12-10T14:00:00Z'), endAt: new Date('2026-12-10T16:00:00Z'),
      location: 'Médiathèque, 1 rue Exemple, Strasbourg', url: 'https://accesdirectaide.fr/evenements/atelier-abc123', organizerName: 'Association X' });
    expect(ics).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(ics).toContain('UID:evenement-atelier-abc123@accesdirectaide.fr');
    expect(ics).toContain('DTSTART:20261210T140000Z');
    expect(ics).toContain('SUMMARY:Atelier\\; numérique');
    expect(ics).toContain('STATUS:CONFIRMED');
    expect(ics).not.toMatch(/METHOD:|ATTENDEE|ORGANIZER|mailto:/);
    expect(buildPublicEventIcs({ slug: 's-x', title: 'T', startAt: NOW, endAt: new Date(NOW.getTime() + 36e5), cancelled: true, url: 'javascript:alert(1)' }))
      .toMatch(/STATUS:CANCELLED/);
    expect(buildPublicEventIcs({ slug: 's-x', title: 'T', startAt: NOW, endAt: NOW, url: 'javascript:alert(1)' })).not.toContain('javascript');
  });
  it('waiting list: offers last at most OFFER_HOURS; the centre has the EVENT_PLACE_OFFERED kind; raw timestamps are read as UTC', () => {
    expect(OFFER_HOURS).toBe(24);
    expect(INBOX_KINDS).toContain('EVENT_PLACE_OFFERED');
    expect(utcDate('2026-12-01 10:00:00.000').toISOString()).toBe('2026-12-01T10:00:00.000Z');
    expect(utcDate('2026-12-01T11:00:00+01:00').toISOString()).toBe('2026-12-01T10:00:00.000Z');
    expect(utcDate(null)).toBeNull();
  });
  it('migration 0068 is additive and its two widened CHECKs are supersets recorded for the guard; the rollback refuses to lose a waiting person', () => {
    const up = fs.readFileSync('drizzle/0068_r12_events_waitlist_academy.sql', 'utf8');
    const down = fs.readFileSync('drizzle/rollback/0068_down.sql', 'utf8');
    expect(up).not.toMatch(/DROP TABLE|DROP COLUMN|DELETE FROM|UPDATE "/);
    expect(up).toMatch(/IN \('REGISTERED', 'CANCELLED', 'WAITLISTED', 'OFFERED', 'EXPIRED'\)/);
    expect(CHECK_MARKERS.filter((m) => m.tag === '0068_r12_events_waitlist_academy').map((m) => m.constraint)).toEqual(['EventRegistration_status_check', 'EventRegistration_need_state_check']);
    expect(down).toMatch(/0068_down refused: a registration is on the waiting list/);
    expect(down).toMatch(/DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1795100000000/);
    expect(JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries[68]).toMatchObject({ idx: 68, when: 1795100000000, tag: '0068_r12_events_waitlist_academy' });   // R12 B12: 0069 follows it
    // the 0068 columns are reached by raw SQL behind a presence check, never declared in the Drizzle schema (a database without 0068 keeps working)
    const schema = fs.readFileSync('src/db/schema.ts', 'utf8');
    const block = schema.slice(schema.indexOf("export const AcademyItem = pgTable("), schema.indexOf('export const Testimonial = pgTable('));
    expect(block.length).toBeGreaterThan(1000);
    expect(block).not.toMatch(/'waitlistedAt'|'offerExpiresAt'|'audience'|'sources'|'attendance'/);
  });
});

describe('R12 B17 — events indicators: exact synthetic counts and suppression', () => {
  const t = (iso) => new Date(iso);
  const events = [
    { id: 'e1', status: 'published', capacity: 10, startsAt: t('2026-11-20T10:00:00Z'), attendance: { registeredAttended: 6, noShow: 2, walkIn: 3 } },
    { id: 'e2', status: 'published', capacity: 8, startsAt: t('2026-11-25T10:00:00Z'), attendance: null },
    { id: 'e3', status: 'published', capacity: 12, startsAt: t('2026-12-15T10:00:00Z'), attendance: null },
    { id: 'e4', status: 'cancelled', capacity: 20, startsAt: t('2026-12-20T10:00:00Z'), attendance: null },
    { id: 'e5', status: 'published', capacity: 5, startsAt: t('2026-11-28T10:00:00Z'), attendance: undefined },   // not measurable here
  ];
  const reg = (itemId, status, need = null, fromWaitlist = false) => ({ itemId, status, need, fromWaitlist });
  const regs = [
    ...Array.from({ length: 8 }, (_, i) => reg('e1', 'REGISTERED', i < 5 ? 'FALC_MATERIALS' : null)),
    ...Array.from({ length: 6 }, (_, i) => reg('e2', 'REGISTERED', i < 4 ? 'LSF_INTERPRETATION' : null, i === 5)),
    reg('e2', 'CANCELLED'), reg('e2', 'EXPIRED', null, true), reg('e3', 'WAITLISTED', null, true), reg('e3', 'WAITLISTED', 'QUIET_SPACE', true),
    reg('e4', 'REGISTERED', 'LSF_INTERPRETATION'),   // a cancelled event: its registrations are not counted
  ];
  const lessons = [{ audience: 'ALL' }, { audience: 'PRO' }, { audience: 'PRO' }, { audience: 'CITIZEN' }];

  it('counts every figure exactly from the facts', () => {
    const v = computeEventIndicators({ events, regs, lessons, v2: true, now: NOW });
    expect(v.eventsHeld).toBe(3);   // e1, e2, e5 (started); e3 upcoming; e4 cancelled
    expect(v.eventsUpcoming).toBe(1);
    expect(v.eventsCancelled).toBe(1);
    expect(v.placesOffered).toBe(35);   // 10 + 8 + 12 + 5
    expect(v.registrations).toBe(14);   // 8 + 6 (the cancelled event's registration excluded)
    expect(v.fillRate).toEqual({ numerator: 14, denominator: 35, value: 40 });
    expect(v.waitlistJoined).toBe(4);   // e2 accepted + e2 expired + two waiting on e3
    expect(v.waitlistWaiting).toBe(2);
    expect(v.waitlistAccepted).toBe(1);
    expect(v.waitlistExpired).toBe(1);
    expect(v.attendanceRecorded).toBe(1);
    expect(v.attendanceNotRecorded).toBe(1);   // e2; e5 is not measurable and counted in neither
    expect([v.registeredAttended, v.noShow, v.walkIn]).toEqual([6, 2, 3]);
    expect(v.lessonsPublished).toEqual({ total: 4, byAudience: { ALL: 1, CITIZEN: 1, PRO: 2 } });
  });
  it('accessibility needs: a code below 5 is masked (null), 5 is shown, 0 stays 0; the total is the sum of the PUBLISHED cells only', () => {
    const v = computeEventIndicators({ events, regs, lessons, v2: true, now: NOW });
    expect(v.accessibilityNeeds.byCode.FALC_MATERIALS).toBe(5);
    expect(v.accessibilityNeeds.byCode.LSF_INTERPRETATION).toBeNull();   // 4 (the cancelled event's 5th is not counted)
    expect(v.accessibilityNeeds.byCode.QUIET_SPACE).toBe(0);   // a waiting person's need is not a registration's
    expect(v.accessibilityNeeds.byCode.STEP_FREE_ACCESS).toBe(0);
    expect(v.accessibilityNeeds.publishedTotal).toBe(5);
    expect(v.accessibilityNeeds.masked).toBe(true);
  });
  it('a rate is given only when numerator and denominator are both ≥ 5 (attendance 6 / 8 → shown; 4 / 6 → hidden)', () => {
    expect(computeEventIndicators({ events, regs, lessons, v2: true, now: NOW }).attendanceRate).toEqual({ numerator: 6, denominator: 8, value: 75 });
    expect(rateOf(4, 6)).toEqual({ numerator: 4, denominator: 6, value: null });
    expect(rateOf(5, 4)).toEqual({ numerator: 5, denominator: 4, value: null });
    expect(rateOf(0, 0)).toEqual({ numerator: 0, denominator: 0, value: null });
    expect([maskSmall(0), maskSmall(1), maskSmall(4), maskSmall(5), maskSmall(120)]).toEqual([0, null, null, 5, 120]);
  });
  it('without migration 0068 the waiting-list figures are « not measured » (null), never 0', () => {
    const v = computeEventIndicators({ events, regs: regs.map((r) => ({ ...r, fromWaitlist: false })), lessons: lessons.map(() => ({ audience: 'ALL' })), v2: false, now: NOW });
    expect([v.waitlistJoined, v.waitlistWaiting, v.waitlistAccepted, v.waitlistExpired]).toEqual([null, null, null, null]);
    expect(v.lessonsPublished.byAudience).toBeNull();
  });
  it('the period: Paris days, default −365 / +90, at most 2 years', () => {
    expect(indicatorPeriod({}, NOW)).toEqual({ from: '2025-12-01', to: '2027-03-01' });
    expect(indicatorPeriod({ from: '2026-01-01', to: '2026-03-31' }, NOW)).toEqual({ from: '2026-01-01', to: '2026-03-31' });
    expect(indicatorPeriod({ from: '2026-03-31', to: '2026-01-01' }, NOW)).toBeNull();
    expect(indicatorPeriod({ from: '2020-01-01', to: '2026-01-01' }, NOW)).toBeNull();
    expect(indicatorPeriod({ from: '1/1/2026' }, NOW)).toBeNull();
  });
});

describe('R12 B17 — one dictionary: every indicator defined, demand signals mirrored, no external tracking', () => {
  it('every events, collective-action and walk-in figure is a dictionary metric, internal, with its suppression rule where it applies', () => {
    for (const id of Object.values(EVENT_METRICS)) { const m = metricDef(id); expect(m.level, id).toBe('PLATFORM'); expect(m.status, id).toBe('COMPUTED_INTERNAL'); }
    for (const id of Object.values(COLLECTIVE_METRICS)) { const m = metricDef(id); expect(m.level, id).toBe('STRUCTURE'); expect(m.disclosure.minCell, id).toBe(5); }
    for (const id of Object.values(RECEPTION_METRICS)) expect(metricDef(id).level, id).toBe('STRUCTURE');
    for (const id of ['evt.accessibility_needs', 'evt.fill_rate', 'evt.attendance_rate']) expect(metricDef(id).disclosure.minCell).toBe(5);
    expect(validateMetricDictionary(metricDictionary())).toEqual([]);
    expect(metricDictionary().version).toBe('1.2.0');
  });
  it('every anonymous demand signal of drizzle/0062 is mirrored as sig.<signal>, published only through its frozen grid, never a count of people', () => {
    const signals = Object.values(FAMILIES).flat();
    expect(signals).toHaveLength(6);
    for (const s of signals) {
      const m = metricDef(`sig.${s}`);
      expect(m).toMatchObject({ status: 'PUBLISHED', level: 'TERRITORY', demandSignal: s, unit: 'SIGNALS' });
      expect(m.disclosure.minCell).toBeGreaterThanOrEqual(5);
    }
  });
  it('the validator refuses a missing signal mirror, a forged signal publication and a published internal PLATFORM figure', () => {
    const cases = [
      [(d) => { d.metrics = d.metrics.filter((m) => m.id !== 'sig.situation'); }, /demand signal situation is not in the dictionary/],
      [(d) => { d.metrics.find((m) => m.id === 'sig.situation').demandSignal = 'page_view'; }, /demandSignal must name a known signal/],
      [(d) => { d.metrics.find((m) => m.id === 'evt.registrations').status = 'PUBLISHED'; }, /internal metric cannot be PUBLISHED/],
      [(d) => { d.metrics.find((m) => m.id === 'sig.search_need').disclosure.minCell = 3; }, /minCell/],
    ];
    for (const [mutate, re] of cases) { const d = clone(); mutate(d); expect(validateMetricDictionary(d).join('\n'), String(re)).toMatch(re); }
  });
  it('page views stay NOT_COMPUTED, and the new X04 / indicator code imports no analytics and calls no tracker', () => {
    expect(metricDef('obs.page_view').status).toBe('NOT_COMPUTED');
    for (const f of ['api/_services/event-indicators.js', 'api/_services/academy-events.js', 'src/components/admin/EventIndicatorsPanel.jsx', 'src/pages/AcademyEvents.jsx',
      'src/pages/AcademyEventDetail.jsx', 'src/pages/CompteEvenements.jsx', 'src/pages/admin/AcademyEventsAdmin.jsx']) {
      const text = fs.readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/@vercel\/analytics|trackBusinessEvent|\btrack\(|plausible|matomo|gtag|googletagmanager/);
    }
  });
});
