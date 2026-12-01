import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { runCaseworkSweeps } from '../../api/_handlers/cron/referral-timeouts.js';

// AUD-021 / AUD-022 — the due-task reminders and the acknowledgement expiry run inside the existing referral-timeouts job (no new cron entry)
describe('R11-H case-work sweeps in the referral-timeouts cron', () => {
  it('does nothing while pro.case_management is closed', async () => {
    const tasks = { sendDueTaskReminders: vi.fn() }; const acks = { expireDue: vi.fn() };
    expect(await runCaseworkSweeps({ open: false, deps: { tasks, acks } })).toEqual({ caseworkSkipped: 'CAPABILITY_CLOSED' });
    expect(tasks.sendDueTaskReminders).not.toHaveBeenCalled(); expect(acks.expireDue).not.toHaveBeenCalled();
  });
  it('sends due-task reminders and expires overdue acknowledgement requests when open — counts only', async () => {
    const db = {};
    const tasks = { sendDueTaskReminders: vi.fn(async () => ({ due: 3, sent: 2 })) }; const acks = { expireDue: vi.fn(async () => 4) };
    const out = await runCaseworkSweeps({ open: true, deps: { db, tasks, acks } });
    expect(out).toEqual({ dueTasks: 3, dueTaskReminders: 2, dueTaskReminderFailed: 1, acknowledgementsExpired: 4 });
    expect(tasks.sendDueTaskReminders.mock.calls[0][0]).toBe(db); expect(acks.expireDue).toHaveBeenCalledWith(db);
  });
  it('a database without the R11 tables is skipped, never failed; one failing sweep does not stop the other', async () => {
    const missing = Object.assign(new Error('relation "ProTask" does not exist'), { code: '42P01' });
    const out = await runCaseworkSweeps({ open: true, deps: { db: {}, tasks: { sendDueTaskReminders: async () => { throw missing; } }, acks: { expireDue: async () => { throw new Error('x'); } } } });
    expect(out).toEqual({ dueTasksSkipped: 'NO_TABLE', acknowledgementsSkipped: 'FAILED' });
  });
  it('the cron budget is unchanged (twelve entries) and no case-work cron path was added', () => {
    const crons = JSON.parse(fs.readFileSync('vercel.json', 'utf8')).crons;
    expect(crons).toHaveLength(12);
    expect(crons.map((c) => c.path).filter((p) => /task|acknowledg|casework/.test(p))).toEqual([]);
    expect(fs.readFileSync('api/_handlers/cron/referral-timeouts.js', 'utf8')).toMatch(/runCaseworkSweeps\(\)/);
  });
});
