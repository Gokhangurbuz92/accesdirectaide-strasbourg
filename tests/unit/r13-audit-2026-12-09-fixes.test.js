/**
 * R13 full audit 09/12/2026 (CONTROL/master/audit_2026-12-09/FULL_AUDIT_2026-12-09.md) — engineering findings, each pinned:
 *   T   § 3.2.10: strict TypeScript of the route wrapper chain (api/routes.js) and of src/lib/historyPrivacy.js (CI step « Strict TypeScript »)
 *   S   § 2 / 3.2.1 / 4.4: C12 « Partager sans compte » is CLOSED by default — browser-only surface « local_share » (VITE_PUBLIC_BETA_OPEN_SURFACES)
 *   E1  AIPD C08 condition E1: the Mon Parcours reminder job has no SMS channel, even with Twilio configured and a verified number
 *   M   § 4.9: the beta refusal text does not say that appointments are closed where they are open
 *   C   A6 / B11-A: the recovery notice comment no longer calls the approved text a draft
 */
import fs from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { publicBetaMessage } from '../../api/_utils/public-beta.js';
import { SCREEN_SURFACES, isBetaRestrictedPath, localShareOpened, LOCAL_SHARE_SCREEN } from '../../src/lib/publicBeta.js';
import { LOCAL_SHARE_PATH } from '../../src/lib/localShare.js';
import { BROWSER_ONLY_SURFACES, buildItems, finalConfig, simulate, without, evaluate } from '../../scripts/activation-simulator.mjs';

describe('T strict TypeScript of the audited files', () => {
  it('api/routes.js (gateRoute ∘ assistGateRoute ∘ inputGuardRoute), api/_utils/input-guard.js and src/lib/historyPrivacy.js have no strict error', () => {
    const cfg = ts.getParsedCommandLineOfConfigFile('tsconfig.strict.json', {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
    const prog = ts.createProgram({ rootNames: ['api/routes.js', 'src/lib/historyPrivacy.js'], options: cfg.options });
    const diags = ['api/routes.js', 'api/_utils/input-guard.js', 'src/lib/historyPrivacy.js'].flatMap((f) => {
      const sf = prog.getSourceFile(f);
      expect(sf, f).toBeTruthy();
      return [...prog.getSyntacticDiagnostics(sf), ...prog.getSemanticDiagnostics(sf)]
        .map((d) => `${f}: TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
    });
    expect(diags).toEqual([]);
  }, 120000);
});

describe('S C12 « Partager sans compte » closed by default', () => {
  const sub = { accountsScope: 'full', proSelfRegistration: false, accountsExtras: [] };
  const every = Object.keys(SCREEN_SURFACES).filter((s) => s !== 'local_share');

  it('/partage is a beta-closed screen that ONLY « local_share » opens (every other surface, full accounts included, leaves it closed)', () => {
    expect(LOCAL_SHARE_SCREEN).toBe(LOCAL_SHARE_PATH);
    expect(SCREEN_SURFACES.local_share).toEqual(['/partage']);
    for (const p of ['/partage', '/partage/']) {
      expect(isBetaRestrictedPath(p, [], sub, false), p).toBe(true);
      expect(isBetaRestrictedPath(p, every, sub, true), p).toBe(true);
      expect(isBetaRestrictedPath(p, ['local_share'], sub, false), p).toBe(false);
    }
    // the look-alike screens keep their own surfaces
    expect(isBetaRestrictedPath('/compte/partages', ['local_share'], sub, false)).toBe(true);
    expect(isBetaRestrictedPath('/pro/partages-chiffres', ['local_share'], sub, false)).toBe(true);
  });

  it('the share button follows the same switch; the diagnostic component passes the build beta flag', () => {
    expect(localShareOpened(true, every, sub)).toBe(false);
    expect(localShareOpened(true, ['local_share'], sub)).toBe(true);
    expect(localShareOpened(false, [], sub)).toBe(true);
    expect(fs.readFileSync('src/components/diagnostic/DiagnosticOutcome.jsx', 'utf8')).toMatch(/localShareOpened\(frontendEnv\.flags\.publicBeta\)/);
    expect(fs.readFileSync('src/lib/publicBeta.js', 'utf8')).not.toMatch(/export function localShareOpened\(\) \{\s*return true;/);
  });

  it('the activation simulator lists surface.local_share: VITE_PUBLIC_BETA_OPEN_SURFACES necessary, legal approval named, closed when removed', () => {
    expect(Object.keys(BROWSER_ONLY_SURFACES)).toEqual(['local_share']);
    const env = finalConfig({ profile: 'production' });
    const rep = simulate({ env });
    const r = rep.results.find((x) => x.id === 'surface.local_share');
    expect(r).toBeTruthy();
    expect(r.features).toEqual(['C12']);
    expect(r.env).toEqual([{ name: 'VITE_PUBLIC_BETA_OPEN_SURFACES', value: 'local_share' }]);
    expect(r.expected).toBe('open');
    expect(r.removals.every((x) => x.closed)).toBe(true);
    expect(r.other.map((o) => o.type)).toContain('legal_approval');
    expect(env.ADA_BETA_OPEN_SURFACES.split(',')).not.toContain('local_share');   // no server switch: nothing to serve
    const byId = new Map(buildItems().map((i) => [i.id, i]));
    expect(evaluate(byId.get('surface.local_share'), env, byId)).toMatchObject({ open: true });
    expect(evaluate(byId.get('surface.local_share'), without(env, { name: 'VITE_PUBLIC_BETA_OPEN_SURFACES', token: 'local_share' }), byId))
      .toMatchObject({ open: false, code: 'SCREEN_BETA_NOTICE' });
    // the Production-like beta build without the token (today's configuration) keeps it closed
    expect(evaluate(byId.get('surface.local_share'), { VITE_PUBLIC_BETA: 'true', VITE_PUBLIC_BETA_OPEN_SURFACES: 'accounts,appointments,pro' }, byId)).toMatchObject({ open: false });
  });
});

describe('E1 Mon Parcours reminders: no SMS channel', () => {
  it('reminderChannels never names « sms »; the job imports no SMS sender', async () => {
    const { reminderChannels } = await import('../../api/_handlers/cron/parcours-reminder.js');
    expect(reminderChannels(false)).toEqual(['email', 'push']);
    expect(reminderChannels(true)).toEqual(['email', 'push', 'telegram']);
    const src = fs.readFileSync('api/_handlers/cron/parcours-reminder.js', 'utf8');
    expect(src).not.toMatch(/twilio-sms|sendTwilioSms|sms-policy|withOptOut|'sms'/);
  });

  it('with Twilio configured, a verified number and every consent given, a run claims and sends no SMS (e-mail and push only)', async () => {
    vi.resetModules();
    vi.stubEnv('TWILIO_SID', 'AC-SYNTHETIC-TEST-ONLY'); vi.stubEnv('TWILIO_AUTH_TOKEN', 'synthetic'); vi.stubEnv('TWILIO_FROM', '+33000000000');
    vi.stubEnv('SMS_INBOUND_URL', 'https://example.test/api/monitor/sms-inbound/twilio');
    const twilio = vi.fn(async () => ({ ok: true }));
    vi.doMock('../../api/_utils/twilio-sms.js', () => ({ sendTwilioSms: twilio }));
    const inserted = [];
    const now = new Date('2026-12-09T10:00:00Z');   // 11:00 Paris: inside every send window
    const rows = [{ id: 'i1', userId: 'u1', dueDate: new Date(now.getTime() + 7 * 864e5 - 3600e3), email: 'p@example.test', phone: '+33612345678' }];
    vi.doMock('../../src/db/index.js', () => ({ db: { execute: async (q) => {
      const { PgDialect } = await import('drizzle-orm/pg-core'); const query = new PgDialect().sqlToQuery(q);
      if (/FROM "ParcoursItem" i JOIN "CitizenUser"/.test(query.sql)) { expect(query.sql).not.toMatch(/phone/i); return { rows: rows.splice(0, rows.length) }; }
      if (/INSERT INTO "ParcoursReminder"/.test(query.sql)) { inserted.push(query.params.find((v) => ['email', 'sms', 'push', 'telegram'].includes(v))); return { rows: [{ itemId: 'i1', retaken: false }] }; }
      return { rows: [] };
    } } }));
    try {
      const { runParcoursReminders } = await import('../../api/_handlers/cron/parcours-reminder.js');
      const sendSms = vi.fn(async () => 'PROVIDER_ACCEPTED');
      const summary = await runParcoursReminders({ now, deps: {
        telegramOpen: () => false, canNotify: async () => true, mailLanguage: async () => 'fr', allowsNightNudges: async () => true, sendSms,
        sendMail: async () => ({ ok: true, status: 'TEST_RECORDED', provider: 'test' }), sendToUser: async () => ({ status: 'ACCEPTED' }) } });
      expect(inserted.sort()).toEqual(['email', 'push']);
      expect(sendSms).not.toHaveBeenCalled();
      expect(twilio).not.toHaveBeenCalled();
      expect(summary.considered).toBe(2);
    } finally {
      vi.doUnmock('../../src/db/index.js'); vi.doUnmock('../../api/_utils/twilio-sms.js'); vi.unstubAllEnvs(); vi.resetModules();
    }
  });
});

describe('M beta refusal text', () => {
  const beta = (open) => ({ ADA_PUBLIC_BETA_RESTRICTED: '1', ADA_BETA_OPEN_SURFACES: open });
  it('with accounts AND appointments open (Production since R12) it says appointments can be requested, never that they are closed', () => {
    const m = publicBetaMessage(beta('accounts,appointments,pro'));
    expect(m).toMatch(/demander un rendez-vous en ligne/);
    expect(m).not.toMatch(/rendez-vous[^;]*ne sont pas encore ouverts/);
    expect(m).toMatch(/les messages et les documents ne sont pas encore ouverts/);
  });
  it('accounts without appointments, and the read-only beta, keep their texts', () => {
    expect(publicBetaMessage(beta('accounts'))).toMatch(/les rendez-vous, les messages et les documents ne sont pas encore ouverts/);
    expect(publicBetaMessage(beta('appointments'))).toMatch(/aucun compte, rendez-vous ni document ne peut être créé/);
  });
});

describe('C mail catalogue comment', () => {
  it('account_recovery_pending is described as approved (D-2026-12-01-02), not as a draft', () => {
    const src = fs.readFileSync('api/_utils/mail-catalogue.js', 'utf8');
    expect(src).not.toMatch(/draft text, owner approval pending/);
    expect(src).toMatch(/approved by the owner 01\/12\/2026, D-2026-12-01-02/);
  });
});
