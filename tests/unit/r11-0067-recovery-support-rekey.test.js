/**
 * R11 / 0067 — units without a database: recovery-code format and hashing, the recovery-session route list, no HTTP path that resets MFA (route inventory),
 * the support.tickets capability (closed in Production, open in the LAB), the retention lines « à approuver » (no invented duration), the notice-ledger
 * kinds, the migration's rollback / guard bookkeeping.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hashRecoveryCode, normaliseRecoveryCode, RECOVERY_CODE_COUNT, RECOVERY_SESSION_ROUTES, RECOVERY_SESSION_SECONDS, recoveryCodeStatus, recoverySessionRouteAllowed } from '../../api/_services/admin-mfa-recovery.js';
import { CAPABILITIES, capabilityState } from '../../api/_utils/capabilities.js';
import { RETENTION_POLICY, policyDays, stepApprovalProblem } from '../../api/_services/retention-policy.js';
import { NOTICE_KINDS_0045, NOTICE_KINDS_0067 } from '../../api/_utils/schema-features.js';
import { CHECK_MARKERS } from '../../scripts/db-migrate-guard.mjs';
import { ASSIGNEE_ROLES, CATEGORIES, TICKET_CATEGORIES, TICKET_STATUSES, defaultRole, newReference } from '../../api/_services/support.js';

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

describe('B11 part B — recovery codes', () => {
  it('a code is 16 Crockford characters (80 bits); typing variants normalise; anything else is no code', () => {
    expect(normaliseRecoveryCode('abcd-efgh-jkmn-pqrs')).toBe('ABCDEFGHJKMNPQRS');
    expect(normaliseRecoveryCode(' 0O1I L234 5678 9ABC ')).toBe('0011123456789ABC');
    expect(normaliseRecoveryCode('ABCD-EFGH-JKMN-PQR')).toBe('');
    expect(normaliseRecoveryCode('ABCD-EFGH-JKMN-PQRU')).toBe('');   // U is not in the alphabet
    expect(normaliseRecoveryCode(null)).toBe('');
    expect(RECOVERY_CODE_COUNT).toBe(10); expect(RECOVERY_SESSION_SECONDS).toBe(600);
  });
  it('hashes are keyed per administrator (a code of one never matches another) and never contain the code', () => {
    const a = hashRecoveryCode('admin-a', 'ABCDEFGHJKMNPQRS'); const b = hashRecoveryCode('admin-b', 'ABCDEFGHJKMNPQRS');
    expect(a).toMatch(/^r1\$[0-9a-f]{64}$/); expect(a).not.toBe(b); expect(a).not.toContain('ABCD');
    expect(hashRecoveryCode('admin-a', 'ABCDEFGHJKMNPQRS')).toBe(a);
  });
  it('the status never carries a code or a hash', () => {
    const s = recoveryCodeStatus({ mfaRecoveryCodes: ['r1$aa', 'r1$bb'], mfaRecoveryCodesIssuedAt: new Date('2026-12-01T10:00:00Z') });
    expect(s).toEqual({ issued: true, remaining: 2, issuedAt: '2026-12-01T10:00:00.000Z' });
    expect(recoveryCodeStatus({ mfaRecoveryCodes: null })).toEqual({ issued: false, remaining: 0, issuedAt: null });
  });
  it('a recovery session serves only mfa-setup and mfa-verify (exact paths, no prefix, no other route)', () => {
    expect([...RECOVERY_SESSION_ROUTES]).toEqual(['/api/admin/mfa-setup', '/api/admin/mfa-verify']);
    expect(recoverySessionRouteAllowed('/api/admin/mfa-verify')).toBe(true);
    expect(recoverySessionRouteAllowed('/api/admin/mfa-setup?x=1')).toBe(true);
    for (const u of ['/api/admin/mfa-recovery-codes', '/api/admin/support', '/api/auth/me', '/api/admin/mfa-setup/x', '/api/admin/sessions', '', null]) expect(recoverySessionRouteAllowed(u), String(u)).toBe(false);
  });
  it('route inventory: no HTTP path resets or disables administrator MFA (only the first enrolment writes mfaEnabled: false, before any secret is active)', () => {
    const handlers = walk('api/_handlers').filter((f) => f.endsWith('.js') && !f.endsWith('.test.js'));
    const writers = handlers.filter((f) => /mfaEnabled:\s*false|"mfaEnabled"\s*=\s*false|mfaSecret:\s*null|"mfaSecret"\s*=\s*NULL/.test(fs.readFileSync(f, 'utf8')));
    expect(writers.map((f) => f.split(path.sep).join('/'))).toEqual(['api/_handlers/admin/mfa-setup.js']);
    const setup = fs.readFileSync('api/_handlers/admin/mfa-setup.js', 'utf8');
    expect(setup).toMatch(/admin\.mfaEnabled && !recovering/);   // an active secret is replaced only by a recovery session
    const src = fs.readFileSync('api/routes.js', 'utf8');
    expect(src).not.toMatch(/mfa-reset|mfa-disable|reset-mfa|disable-mfa/);
    expect([...src.matchAll(/path: '(admin\/mfa[^']*)'/g)].map((m) => m[1]).sort()).toEqual(['admin/mfa-recovery-codes', 'admin/mfa-setup', 'admin/mfa-verify']);
  });
});

describe('support tickets — capability and vocabulary', () => {
  it('support.tickets is outside the AIPD (OD-10): closed in Production unless listed, open in the LAB (enforcement off)', () => {
    expect(CAPABILITIES['support.tickets']).toMatchObject({ aipd: 'out', requiresHds: false, surface: 'communications' });
    expect(capabilityState('support.tickets', { VERCEL_ENV: 'production' }).open).toBe(false);
    expect(capabilityState('support.tickets', {}).open).toBe(true);
  });
  it('the public form keeps its six categories; tickets add complaint, correction, security, technical; queues are roles', () => {
    expect(CATEGORIES).toEqual(['ACCOUNT', 'BOOKING', 'CONTENT', 'PRIVACY', 'ACCESSIBILITY', 'OTHER']);
    expect(TICKET_CATEGORIES).toEqual([...CATEGORIES, 'COMPLAINT', 'CORRECTION', 'SECURITY', 'TECHNICAL']);
    expect(TICKET_STATUSES).toEqual(['OPEN', 'IN_PROGRESS', 'AWAITING_REQUESTER', 'ESCALATED', 'ANSWERED', 'CLOSED']);
    expect(ASSIGNEE_ROLES).toEqual(['SUPPORT', 'PRIVACY', 'SECURITY', 'ACCESSIBILITY', 'CONTENT']);
    expect([defaultRole('PRIVACY'), defaultRole('CORRECTION'), defaultRole('COMPLAINT'), defaultRole('SECURITY')]).toEqual(['PRIVACY', 'CONTENT', 'SUPPORT', 'SECURITY']);
    for (let i = 0; i < 50; i += 1) expect(newReference()).toMatch(/^S-[0-9A-HJKMNP-TV-Z]{10}$/);
  });
  it('the migration CHECKs match the code vocabulary', () => {
    const up = fs.readFileSync('drizzle/0067_r11_recovery_support_rekey.sql', 'utf8');
    for (const c of TICKET_CATEGORIES) expect(up).toContain(`'${c}'`);
    for (const s of TICKET_STATUSES) expect(up).toContain(`'${s}'`);
    for (const r of ASSIGNEE_ROLES) expect(up).toContain(`'${r}'`);
  });
});

describe('retention: no invented duration', () => {
  it('waiting-list entries, allocation records and support ticket threads: decided by CR-01 (01/12/2026) — a figure, but a step runs only once approved', () => {
    for (const [k, days] of [['WAITLIST_ENTRY_ENDED_DAYS', 90], ['APPOINTMENT_ALLOCATION_RECORD_DAYS', 365], ['SUPPORT_TICKET_THREAD_DAYS', 365]]) {
      const d = RETENTION_POLICY.durations[k];
      expect(d.days, k).toBe(days); expect(d.pendingApproval, k).toBeUndefined(); expect(d.decidedOn, k).toBe('2026-12-01');
      expect(policyDays(RETENTION_POLICY, k), k).toBe(days);
      expect(stepApprovalProblem(RETENTION_POLICY, { id: `x-${k}`, durationKey: k })).toBe('STEP_NOT_APPROVED_IN_POLICY');
    }
    expect(policyDays(RETENTION_POLICY, 'SUPPORT_REQUEST_DAYS')).toBe(365);   // the decided E9b line is unchanged
  });
});

describe('notice ledger and migration bookkeeping', () => {
  it('the 0067 kinds are new (not 0045 ones) and the guard records the three widened CHECKs', () => {
    expect([...NOTICE_KINDS_0067]).toEqual(['REQUEST_UPDATE', 'WAITLIST_OFFER', 'WAITLIST_UPDATE']);
    for (const k of NOTICE_KINDS_0067) expect(NOTICE_KINDS_0045).not.toContain(k);
    const mine = CHECK_MARKERS.filter((m) => m.tag === '0067_r11_recovery_support_rekey').map((m) => `${m.table}.${m.constraint}:${m.token}`);
    expect(mine).toEqual(["SupportRequest.SupportRequest_category_check:'COMPLAINT'", "SupportRequest.SupportRequest_status_check:'AWAITING_REQUESTER'", "AppointmentNotice.AppointmentNotice_kind_check:'WAITLIST_OFFER'"]);
  });
  it('the code calls these kinds and the migration admits them', () => {
    const up = fs.readFileSync('drizzle/0067_r11_recovery_support_rekey.sql', 'utf8');
    for (const k of NOTICE_KINDS_0067) expect(up).toContain(`'${k}'`);
    expect(fs.readFileSync('api/_services/rdv-request-actions.js', 'utf8')).toContain("'REQUEST_UPDATE'");
    expect(fs.readFileSync('api/_services/rdv-waitlist.js', 'utf8')).toContain("'WAITLIST_OFFER'");
  });
  it('the rollback refuses while records exist, restores the 0066 triggers and forgets its journal row', () => {
    const down = fs.readFileSync('drizzle/rollback/0067_down.sql', 'utf8');
    const journal = JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries;
    const e67 = journal.find((e) => e.tag === '0067_r11_recovery_support_rekey');   // R12: 0068 follows it
    expect(e67).toMatchObject({ idx: 67, tag: '0067_r11_recovery_support_rekey' });
    expect(down).toContain(`DELETE FROM drizzle.__drizzle_migrations WHERE created_at = ${e67.when};`);
    for (const r of ['rows exist in SupportMessage', 'a support request uses a 0067', 'an administrator holds MFA recovery codes']) expect(down).toContain(r);
    for (const t of ['AppointmentRequestAction', 'ProCaseGoal', 'ProCaseContact']) expect(down).toContain(`CREATE TRIGGER "${t}_append_only" BEFORE UPDATE ON "${t}" FOR EACH ROW EXECUTE FUNCTION "ada_append_only"();`);
  });
});
