/**
 * R12 S2 (support AIPD risk S2) — the deadlines of requests made to a single-operator platform: thresholds, the extended date, the digest (no personal
 * content), the absence conflicts, the idempotent watchdog, the art. 12(3) extension rules, and the operator's address. Database paths: integration test
 * tests/integration/r12-s2-request-deadlines-db.test.js.
 */
import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  absenceConflicts, calendarDaysLeft, deadlineCounts, deadlineOf, digestMail, extensionNoticeText, operatorAddress, OPERATOR_FALLBACK_ADDRESS, runDeadlineWatch,
  thresholdOf, extendDeadline, setAbsence, WATCH_FROM_HOUR_UTC,
} from '../../api/_services/request-deadlines.js';

const at = (s) => new Date(s);

describe('R12 S2 deadlines: dates and thresholds', () => {
  it('calendar days to the due date: 0 on the day, negative after', () => {
    const due = at('2026-12-20T23:59:59.999Z');
    expect(calendarDaysLeft(due, at('2026-12-10T07:07:00Z'))).toBe(10);
    expect(calendarDaysLeft(due, at('2026-12-18T23:00:00Z'))).toBe(2);
    expect(calendarDaysLeft(due, at('2026-12-20T06:00:00Z'))).toBe(0);
    expect(calendarDaysLeft(due, at('2026-12-21T06:00:00Z'))).toBe(-1);
  });
  it('D-10, D-5, D-2 then OVERDUE; nothing before D-10', () => {
    const item = { dueAt: '2026-12-20T23:59:59.999Z' };
    expect(thresholdOf(item, at('2026-12-09T07:00:00Z'))).toBe(null);
    expect(thresholdOf(item, at('2026-12-10T07:00:00Z'))).toBe('D10');
    expect(thresholdOf(item, at('2026-12-14T07:00:00Z'))).toBe('D10');
    expect(thresholdOf(item, at('2026-12-15T07:00:00Z'))).toBe('D5');
    expect(thresholdOf(item, at('2026-12-18T07:00:00Z'))).toBe('D2');
    expect(thresholdOf(item, at('2026-12-20T22:00:00Z'))).toBe('D2');
    expect(thresholdOf(item, at('2026-12-21T00:00:01Z'))).toBe('OVERDUE');
  });
  it('one month from receipt; the recorded extension replaces it (never computed automatically)', () => {
    expect(deadlineOf('2026-01-31T10:00:00Z', undefined, at('2026-02-01T00:00:00Z'))).toMatchObject({ firstDueAt: '2026-02-28T23:59:59.999Z', dueAt: '2026-02-28T23:59:59.999Z', extended: false, overdue: false });
    expect(deadlineOf('2026-01-31T10:00:00Z', { dueAt: '2026-04-30T23:59:59.999Z' }, at('2026-03-05T00:00:00Z'))).toMatchObject({ firstDueAt: '2026-02-28T23:59:59.999Z', dueAt: '2026-04-30T23:59:59.999Z', extended: true, overdue: false });
  });
  it('counts: due soon, overdue, statutory apart', () => {
    const c = deadlineCounts([{ statutory: true, overdue: true, threshold: 'OVERDUE' }, { statutory: false, overdue: false, threshold: 'D5' }, { statutory: true, overdue: false, threshold: null, extended: true }]);
    expect(c).toEqual({ open: 3, statutoryOpen: 2, dueSoon: 1, statutoryDueSoon: 0, overdue: 1, statutoryOverdue: 1, extended: 1 });
  });
});

const ITEM = (o) => ({ kind: 'DSR', id: 'd-1', reference: 'd-1', category: 'DELETE', statutory: true, receivedAt: '2026-11-25T09:00:00.000Z', firstDueAt: '2026-12-25T23:59:59.999Z',
  dueAt: '2026-12-25T23:59:59.999Z', extended: false, extendedMonths: 0, canExtend: true, threshold: 'D10', overdue: false, ...o });

describe('R12 S2 digest: references, kinds, dates and counts only', () => {
  it('names the reference, the kind, the category, the step and the due date; says whether an extension is still possible', () => {
    const fresh = [ITEM({}), ITEM({ kind: 'SUPPORT', id: 's-1', reference: 'S-ABCDEFGHJK', category: 'COMPLAINT', statutory: false, threshold: 'OVERDUE', overdue: true })];
    const m = digestMail(fresh, deadlineCounts(fresh), { active: true, until: '2026-12-30', planned: true }, at('2026-12-15T07:07:00Z'));
    expect(m.subject).toBe('[AccesDirectAide] Délais des demandes : 1 en retard, 1 à échéance proche');
    expect(m.subject).not.toMatch(/S-|d-1/);
    expect(m.text).toContain('J-10 · d-1 · demande de droits (RGPD) · DELETE · délai légal (RGPD art. 12)');
    expect(m.text).toContain('prolongation encore possible');
    expect(m.text).toContain('ÉCHÉANCE DÉPASSÉE · S-ABCDEFGHJK · demande d’aide · COMPLAINT · objectif interne');
    expect(m.text).toContain('Absence enregistrée jusqu’au 30 décembre 2026 (prévue)');
    expect(m.text).not.toMatch(/@|contact :|e-mail :/i);
  });
  it('the art. 12(3) notice: extension, months, new date, reason, CNIL', () => {
    const t = extensionNoticeText({ reference: 'S-ABCDEFGHJK', receivedAt: '2026-11-25T09:00:00Z', months: 2, dueAt: '2027-02-25T23:59:59.999Z', reason: 'Votre demande porte sur des données détenues par plusieurs structures.' });
    expect(t).toContain('référence S-ABCDEFGHJK');
    expect(t).toContain('reçue le 25 novembre 2026');
    expect(t).toContain('article 12, paragraphe 3');
    expect(t).toContain('prolongé de 2 mois');
    expect(t).toContain('au plus tard le 25 février 2027');
    expect(t).toContain('Raison de cette prolongation : Votre demande porte');
    expect(t).toContain('CNIL');
  });
});

describe('R12 S2 absence', () => {
  it('a statutory request due before the return (+2 days) blocks a planned absence; an internal target is a warning', () => {
    const items = [ITEM({ id: 'a', dueAt: '2026-12-22T23:59:59.999Z' }), ITEM({ id: 'b', dueAt: '2026-12-23T23:59:59.999Z' }), ITEM({ id: 'c', dueAt: '2027-01-15T23:59:59.999Z' }),
      ITEM({ id: 'd', kind: 'SUPPORT', statutory: false, dueAt: '2026-12-21T23:59:59.999Z' })];
    const c = absenceConflicts(items, '2026-12-21');
    expect(c.blocking.map((x) => x.id)).toEqual(['a', 'b']);
    expect(c.internal.map((x) => x.id)).toEqual(['d']);
    expect(Object.keys(c.blocking[0]).sort()).toEqual(['canExtend', 'category', 'dueAt', 'extended', 'id', 'kind', 'reference']);
  });
  it('input checks before any read', async () => {
    const db = { execute: vi.fn(), insert: vi.fn() };
    const now = at('2026-12-10T10:00:00Z');
    expect((await setAbsence({ from: '2026-12-12', until: '2026-12-20', planned: true }, '', { db, now })).code).toBe('NO_ACTOR');
    expect((await setAbsence({ from: '12/12/2026', until: '2026-12-20', planned: true }, 'a@x.test', { db, now })).code).toBe('INVALID_DATES');
    expect((await setAbsence({ from: '2026-12-12', until: '2026-12-20' }, 'a@x.test', { db, now })).code).toBe('PLANNED_REQUIRED');
    expect((await setAbsence({ from: '2026-12-20', until: '2026-12-12', planned: true }, 'a@x.test', { db, now })).code).toBe('INVALID_RANGE');
    expect((await setAbsence({ from: '2026-12-01', until: '2026-12-05', planned: false }, 'a@x.test', { db, now })).code).toBe('ALREADY_ENDED');
    expect((await setAbsence({ from: '2026-12-12', until: '2027-04-20', planned: true }, 'a@x.test', { db, now })).code).toBe('TOO_LONG');
    expect((await setAbsence({ from: '2026-12-08', until: '2026-12-20', planned: true }, 'a@x.test', { db, now })).code).toBe('PLANNED_IN_PAST');
    expect(db.execute).not.toHaveBeenCalled(); expect(db.insert).not.toHaveBeenCalled();
  });
});

describe('R12 S2 extension: input rules', () => {
  it('one or two months, a reason of at least 20 characters, a known kind — checked before any read', async () => {
    const db = { execute: vi.fn(), insert: vi.fn(), transaction: vi.fn() };
    expect((await extendDeadline({ kind: 'DSR', id: 'x', months: 3, reason: 'x'.repeat(30) }, 'a@x.test', { db })).code).toBe('INVALID_MONTHS');
    expect((await extendDeadline({ kind: 'DSR', id: 'x', months: 2, reason: 'trop court' }, 'a@x.test', { db })).code).toBe('REASON_REQUIRED');
    expect((await extendDeadline({ kind: 'OTHER', id: 'x', months: 2, reason: 'x'.repeat(30) }, 'a@x.test', { db })).code).toBe('INVALID_ITEM');
    expect((await extendDeadline({ kind: 'DSR', id: 'x', months: 2, reason: 'x'.repeat(30) }, '', { db })).code).toBe('NO_ACTOR');
    expect(db.execute).not.toHaveBeenCalled();
  });
});

describe('R12 S2 watchdog', () => {
  it('waits for the morning (UTC) before the first digest of the day', async () => {
    const db = { execute: vi.fn() };
    expect(await runDeadlineWatch({ db, now: at(`2026-12-10T0${WATCH_FROM_HOUR_UTC - 1}:07:00Z`), tickets: false })).toEqual({ deadlineWatch: 'NOT_YET_TODAY' });
    expect(db.execute).not.toHaveBeenCalled();
  });
  it('the operator address is the existing alert address, else the contact mailbox of the contact form', () => {
    expect(operatorAddress({ ALERT_EMAIL: ' ops@example.test ' })).toBe('ops@example.test');
    expect(operatorAddress({})).toBe(OPERATOR_FALLBACK_ADDRESS);
    expect(fs.readFileSync('api/_handlers/contact.js', 'utf8')).toContain(`const ADMIN_EMAIL = '${OPERATOR_FALLBACK_ADDRESS}'`);
  });
});

describe('R12 S2 ops overview: request deadlines', () => {
  it('UNKNOWN when unread; DEGRADED when overdue or a rights request is two days or less away; counts only', async () => {
    const { summarizeDeadlines } = await import('../../api/_services/ops-overview.js');
    expect(summarizeDeadlines(null)).toMatchObject({ state: 'UNKNOWN', reason: 'NOT_READ' });
    expect(summarizeDeadlines([])).toMatchObject({ state: 'HEALTHY', reason: 'NO_OPEN_REQUEST' });
    expect(summarizeDeadlines([ITEM({ threshold: 'D10' })])).toMatchObject({ state: 'HEALTHY', reason: 'DUE_WITHIN_10_DAYS', counts: { dueSoon: 1 } });
    expect(summarizeDeadlines([ITEM({ threshold: 'D2' })])).toMatchObject({ state: 'DEGRADED', reason: 'RIGHTS_REQUEST_DUE_WITHIN_2_DAYS' });
    const s = summarizeDeadlines([ITEM({ threshold: 'OVERDUE', overdue: true })], { from: '2026-12-01', until: '2026-12-20', planned: true, active: true, setAt: 'x' });
    expect(s).toMatchObject({ state: 'DEGRADED', reason: 'OVERDUE', counts: { overdue: 1, statutoryOverdue: 1 }, absence: { until: '2026-12-20', planned: true, active: true } });
    expect(JSON.stringify(s)).not.toMatch(/d-1/);
  });
});
