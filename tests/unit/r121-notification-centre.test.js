/**
 * R12.1 D1-§6-09 / D3-M07 — smart notification centre: quiet hours for the nudge channels, grouping and dedup of the citizen centre, dedup of the
 * professional notices for every record kind (not only appointments), the « night nudges » choice, and the cron schedules that send nudges.
 */
import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/db/index.js', () => ({ db: { insert: () => ({ values: async () => undefined }) } }));

import { QUIET_HOURS, NUDGE_CHANNELS, groupNotifications, inQuietHours, nudgeDeferred, dedupKeyOf } from '../../api/lib/notification-centre.js';
import { notify } from '../../api/_services/pro-notifications.js';
import { PRIVACY_KEYS } from '../../api/_services/citizen-privacy-prefs.js';

// 2026-12-07 is winter time (UTC+1); 2026-07-07 is summer time (UTC+2)
const paris = (iso) => new Date(iso);

describe('quiet hours (21:00–08:00 Paris) apply to the nudge channels only', () => {
  it('the window is 21 → 8 Paris time, in winter and in summer', () => {
    expect(QUIET_HOURS).toMatchObject({ startHour: 21, endHour: 8, timeZone: 'Europe/Paris' });
    expect(inQuietHours(paris('2026-12-07T19:59:00Z'))).toBe(false);   // 20:59 Paris
    expect(inQuietHours(paris('2026-12-07T20:00:00Z'))).toBe(true);    // 21:00 Paris
    expect(inQuietHours(paris('2026-12-08T06:59:00Z'))).toBe(true);    // 07:59 Paris
    expect(inQuietHours(paris('2026-12-08T07:00:00Z'))).toBe(false);   // 08:00 Paris
    expect(inQuietHours(paris('2026-07-07T19:00:00Z'))).toBe(true);    // 21:00 Paris (summer)
    expect(inQuietHours(paris('2026-07-07T06:00:00Z'))).toBe(false);   // 08:00 Paris (summer)
  });

  it('push and Telegram are deferred at night unless the person allowed night nudges; e-mail and in-app (the record) never are', () => {
    const night = paris('2026-12-07T22:30:00Z');
    const day = paris('2026-12-07T10:00:00Z');
    expect(NUDGE_CHANNELS).toEqual(['push', 'telegram', 'sms']);
    expect(nudgeDeferred('push', night, false)).toBe(true);
    expect(nudgeDeferred('telegram', night, false)).toBe(true);
    expect(nudgeDeferred('push', night, true)).toBe(false);
    expect(nudgeDeferred('push', day, false)).toBe(false);
    expect(nudgeDeferred('email', night, false)).toBe(false);
    expect(nudgeDeferred('inapp', night, false)).toBe(false);
    // an invalid date never sends at night by mistake: it counts as quiet
    expect(nudgeDeferred('push', new Date('x'), false)).toBe(true);
  });

  it('the « night nudges » choice is a privacy key of the account (off by default: quiet hours apply)', () => {
    expect(PRIVACY_KEYS).toContain('night_nudges');
  });

  it('the crons that send push / Telegram nudges without a quiet-hours check run outside the window (winter and summer)', () => {
    const crons = JSON.parse(fs.readFileSync('vercel.json', 'utf8')).crons;
    for (const path of ['/api/cron/rdv-reminder']) {
      const c = crons.find((x) => x.path === path);
      const [min, hour] = c.schedule.split(' ').map(Number);
      for (const d of ['2026-12-07', '2026-07-07']) {
        const at = new Date(`${d}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:00Z`);
        expect(inQuietHours(at), `${path} at ${at.toISOString()}`).toBe(false);
      }
    }
  });
});

describe('the citizen centre: grouping and dedup (no overload)', () => {
  const item = (id, kind, link, at, unread = true) => ({ id, kind, link, at, unread });

  it('groups by kind and link, newest first, counts unread, and drops a repeated id', () => {
    const groups = groupNotifications([
      item('a', 'MESSAGE_FROM_STRUCTURE', '/compte/messages/c1', '2026-12-07T10:00:00.000Z'),
      item('b', 'MESSAGE_FROM_STRUCTURE', '/compte/messages/c1', '2026-12-07T09:00:00.000Z', false),
      item('a', 'MESSAGE_FROM_STRUCTURE', '/compte/messages/c1', '2026-12-07T10:00:00.000Z'),
      item('c', 'DOCUMENT_EXPIRING', '/compte/coffre', '2026-12-07T11:00:00.000Z'),
    ]);
    expect(groups).toEqual([
      { kind: 'DOCUMENT_EXPIRING', link: '/compte/coffre', count: 1, unread: 1, latestAt: '2026-12-07T11:00:00.000Z', ids: ['c'] },
      { kind: 'MESSAGE_FROM_STRUCTURE', link: '/compte/messages/c1', count: 2, unread: 1, latestAt: '2026-12-07T10:00:00.000Z', ids: ['a', 'b'] },
    ]);
  });

  it('a group carries only kind, link, counts, time and opaque ids — never content', () => {
    const [g] = groupNotifications([{ id: 'x', kind: 'DOSSIER_MESSAGE', link: '/compte/partages/s1', at: '2026-12-07T10:00:00.000Z', unread: true, body: 'secret' }]);
    expect(Object.keys(g).sort()).toEqual(['count', 'ids', 'kind', 'latestAt', 'link', 'unread']);
  });

  it('nothing in → nothing out', () => {
    expect(groupNotifications([])).toEqual([]);
    expect(groupNotifications(null)).toEqual([]);
  });
});

describe('professional notices: coalescing works for every record kind', () => {
  it('dedupKeyOf picks the record identifier in a fixed order', () => {
    expect(dedupKeyOf({ appointmentId: 'a1', conversationId: 'c' })).toEqual(['appointmentId', 'a1']);
    expect(dedupKeyOf({ referralId: 'r1' })).toEqual(['referralId', 'r1']);
    expect(dedupKeyOf({ caseId: 'k1' })).toEqual(['caseId', 'k1']);
    expect(dedupKeyOf({ basketId: 'b1' })).toEqual(['basketId', 'b1']);
    expect(dedupKeyOf({ count: 3 })).toBeNull();
    expect(dedupKeyOf(null)).toBeNull();
  });

  /** a database double: `unread` = user ids already holding an unread notice of the same type for the record */
  function fakeDb(members, unread = []) {
    const inserted = []; let page = 0; let unreadAsked = 0;
    const memberQuery = () => { const q = { where: () => q, orderBy: () => q, limit: async (n) => { const out = members.slice(page * n, (page + 1) * n); page += 1; return out; } }; return q; };
    return { inserted, get unreadAsked() { return unreadAsked; },
      select: (fields) => ({ from: () => (fields && 'email' in fields ? memberQuery() : { where: async () => { unreadAsked += 1; return unread.map((userId) => ({ userId })); } }) }),
      insert: () => ({ values: async (v) => { inserted.push(v); } }) };
  }
  const member = (id) => ({ id, email: `${id}@example.test`, notificationEmailEnabled: true, notificationPrefs: {} });

  it('a task-due notice for a case is not repeated while the previous one is unread (casework-tasks asks for it)', async () => {
    const db = fakeDb([member('m1'), member('m2')], ['m2']);
    const sum = await notify({ structureId: 's', to: ['m1', 'm2'], type: 'case_task_due', metadata: { caseId: 'k1' }, coalesceUnread: true }, { db, sendMail: vi.fn() });
    expect(db.unreadAsked).toBe(1);
    expect(sum.recipients).toBe(2);
    expect(db.inserted.map((r) => r.userId)).toEqual(['m1']);
  });

  it('without a record identifier nothing is coalesced (no false merge)', async () => {
    const db = fakeDb([member('m1')], ['m1']);
    await notify({ structureId: 's', to: ['m1'], type: 'case_handover', metadata: { count: 2 }, coalesceUnread: true }, { db, sendMail: vi.fn() });
    expect(db.unreadAsked).toBe(0);
    expect(db.inserted.map((r) => r.userId)).toEqual(['m1']);
  });
});

describe('Mon Parcours reminders: push and Telegram wait for the end of the quiet hours', () => {
  const run = async (now, deps = {}) => {
    vi.resetModules();
    const inserted = []; const pushed = []; const tg = [];
    const rows = [{ id: 'i1', userId: 'u1', dueDate: new Date(now.getTime() + 7 * 864e5 - 3600e3), email: 'p@example.test', phone: null }];
    vi.doMock('../../src/db/index.js', () => ({ db: { execute: async (q) => {
      const { PgDialect } = await import('drizzle-orm/pg-core'); const query = new PgDialect().sqlToQuery(q);
      if (/FROM "ParcoursItem" i JOIN "CitizenUser"/.test(query.sql)) return { rows: rows.splice(0, rows.length) };
      if (/INSERT INTO "ParcoursReminder"/.test(query.sql)) { inserted.push(query.params.find((v) => ['email', 'sms', 'push', 'telegram'].includes(v))); return { rows: [{ itemId: 'i1', retaken: false }] }; }
      return { rows: [] };
    } } }));
    const { runParcoursReminders } = await import('../../api/_handlers/cron/parcours-reminder.js');
    const summary = await runParcoursReminders({ now, deps: {
      telegramOpen: () => true, telegramInstalled: async () => true, telegramLinked: async () => true, canNotify: async (_u, ch) => ch !== 'sms', mailLanguage: async () => 'fr',
      sendMail: async () => ({ ok: true, status: 'TEST_RECORDED', provider: 'test' }),
      sendToUser: async (u) => { pushed.push(u); return { status: 'ACCEPTED' }; }, sendTelegram: async (u) => { tg.push(u); return { status: 'ACCEPTED' }; }, ...deps } });
    vi.doUnmock('../../src/db/index.js'); vi.resetModules();
    return { inserted, pushed, tg, summary };
  };

  it('at 23:00 Paris: the e-mail goes, push and Telegram are not claimed (a later run sends them)', async () => {
    const out = await run(new Date('2026-12-07T22:00:00Z'), { allowsNightNudges: async () => false });
    expect(out.inserted).toContain('email');
    expect(out.inserted).not.toContain('push'); expect(out.inserted).not.toContain('telegram');
    expect(out.pushed).toEqual([]); expect(out.tg).toEqual([]);
    expect(out.summary.deferredQuietHours).toBe(2);
  });

  it('a person who allowed night nudges gets them at night; a read failure keeps them quiet', async () => {
    let out = await run(new Date('2026-12-07T22:00:00Z'), { allowsNightNudges: async () => true });
    expect(out.pushed).toEqual(['u1']); expect(out.tg).toEqual(['u1']);
    out = await run(new Date('2026-12-07T22:00:00Z'), { allowsNightNudges: async () => { throw new Error('db down'); } });
    expect(out.pushed).toEqual([]); expect(out.summary.deferredQuietHours).toBe(2);
  });

  it('in the daytime nothing changes', async () => {
    const out = await run(new Date('2026-12-07T10:00:00Z'), { allowsNightNudges: async () => false });
    expect(out.pushed).toEqual(['u1']); expect(out.tg).toEqual(['u1']); expect(out.summary.deferredQuietHours).toBe(0);
  });
});
