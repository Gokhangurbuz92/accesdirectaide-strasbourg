/**
 * B11-A — assisted recovery of a citizen account (rules without a database; the database proofs are in tests/integration/b11-recovery-hold-db.test.js):
 * the hold (default 72 h, clamped 24–168 h), the closed list of evidence methods, the identifiers refused in the note, the « pending » e-mail in six
 * languages, the objection route and page, the purge step (a proposal: never executable as is), and the refusals made before any database access.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('../../src/db/index.js', () => ({ db: {} }));

const pc = await import('../../api/_services/privacy-console.js');

describe('B11-A — hold length', () => {
  it('72 h by default; the environment chooses within 24–168 h (clamped); anything else is the default', () => {
    expect(pc.recoveryHoldHours({})).toBe(72);
    expect(pc.RECOVERY_HOLD_HOURS).toEqual({ default: 72, min: 24, max: 168 });
    for (const [v, h] of [['24', 24], ['48', 48], ['168', 168], ['1', 24], ['0', 24], ['500', 168], [' 96 ', 96]]) expect(pc.recoveryHoldHours({ ADA_RECOVERY_HOLD_HOURS: v }), v).toBe(h);
    for (const v of ['', 'abc', '-5', '72h', '1e3', '12.5']) expect(pc.recoveryHoldHours({ ADA_RECOVERY_HOLD_HOURS: v }), v).toBe(72);
  });
});

describe('B11-A — evidence', () => {
  it('the closed list is exactly the design’s (knowledge alone is not a method)', () => {
    expect(pc.RECOVERY_EVIDENCE_METHODS).toEqual(['FRANCECONNECT_LINKED', 'IN_PERSON_PARTNER_CALLBACK']);
  });
  it('refuses a note carrying a NIR, passport, identity card (old and 2021), IBAN, card, e-mail or phone; accepts a plain description with a date', () => {
    const refused = ['NIR 1 85 05 78 006 084 36', 'nir 185057800608436', 'passeport 12AB34567', 'passeport 12 ab 34567', 'CNI 880692310285', 'CNI X4RTBPFW4',
      'IBAN FR76 3000 6000 0112 3456 7890 189', 'IBAN DE89370400440532013000', 'carte 4970 1012 3456 7890', 'mail jean.dupont@example.test', 'tél. 06 12 34 56 78',
      'numéro 123456789'];
    for (const n of refused) expect(pc.recoveryNoteHasIdentifier(`Vérifié au guichet partenaire — ${n}`), n).toBe(true);
    const fine = ['Vérifié en personne le 30/11/2026 au CCAS de Strasbourg, rappelé au numéro publié ; aucune copie de pièce.',
      'FranceConnect lié au compte, connexion faite devant l’agent le 01.12.2026 à 10 h.', 'Structure partenaire B11 : rappel effectué, identité confirmée oralement.'];
    for (const n of fine) expect(pc.recoveryNoteHasIdentifier(n), n).toBe(false);
  });
  it('refusals made before any database access: method, address, note', async () => {
    const db = { execute: vi.fn(), transaction: vi.fn() };
    const base = { currentEmail: 'a@example.test', newEmail: 'b@example.test', evidenceMethod: 'FRANCECONNECT_LINKED', evidenceNote: 'Vérifié en personne au guichet partenaire, rappel au numéro publié.' };
    for (const evidenceMethod of [undefined, 'KNOWLEDGE', 'KNOWS_EMAIL']) expect((await pc.proposeRecovery({ ...base, evidenceMethod }, 'adm', db)).code).toBe('EVIDENCE_METHOD_REQUIRED');
    expect((await pc.proposeRecovery({ ...base, newEmail: 'nope' }, 'adm', db)).code).toBe('INVALID_EMAIL');
    expect((await pc.proposeRecovery({ ...base, newEmail: 'A@example.test' }, 'adm', db)).code).toBe('SAME_EMAIL');
    expect((await pc.proposeRecovery({ ...base, evidenceNote: 'trop court' }, 'adm', db)).code).toBe('EVIDENCE_REQUIRED');
    expect((await pc.proposeRecovery({ ...base, evidenceNote: `${base.evidenceNote} NIR 185057800608436` }, 'adm', db)).code).toBe('EVIDENCE_NOTE_IDENTIFIER');
    expect(db.execute).not.toHaveBeenCalled();
    expect((await pc.objectToRecovery('not-a-token', db)).code).toBe('INVALID_OR_EXPIRED');
    expect(db.transaction).not.toHaveBeenCalled();
  });
});

describe('B11-A — e-mail, route, page, purge', () => {
  it('the « pending » e-mail exists in the six languages, with a « Ce n’est pas moi » button and no placeholder', async () => {
    const { MAIL_KINDS, mailText } = await import('../../api/_utils/mail-catalogue.js');
    expect(MAIL_KINDS).toContain('account_recovery_pending');
    expect(mailText('account_recovery_pending', 'fr')).toMatchObject({ subject: 'Demande de récupération de votre compte Accès Direct Aide', cta: 'Ce n’est pas moi' });
    const subjects = new Set();
    for (const l of ['fr', 'en', 'tr', 'ar', 'de', 'uk']) { const m = mailText('account_recovery_pending', l); expect(m.lang).toBe(l); subjects.add(m.subject); expect(JSON.stringify(m)).not.toMatch(/\{\{/); }
    expect(subjects.size).toBe(6);
  });
  it('the objection is a public auth route (POST only), its page is routed, and it is documented', () => {
    expect(readFileSync('api/routes.js', 'utf8')).toMatch(/path: 'auth\/recovery-object', match: 'exact', handler: \(\) => import\('\.\/_handlers\/auth\/recovery-object\.js'\)/);
    expect(readFileSync('src/pages/index.jsx', 'utf8')).toMatch(/<Route path="\/auth\/recovery-object" element={<AuthRecoveryObject \/>} \/>/);
    expect(JSON.parse(readFileSync('docs/openapi.json', 'utf8')).paths['/auth/recovery-object'].post).toBeTruthy();
    const h = readFileSync('api/_handlers/auth/recovery-object.js', 'utf8');
    expect(h).toMatch(/checkRateLimit\('RECOVERY_OBJECT'/); expect(h).toMatch(/req\.method !== 'POST'/);
  });
  it('the purge step deletes decided cases 12 months after the decision; the duration is decided (CR-01, 01/12/2026) but the step executes only once approved', async () => {
    const { PURGE_STEPS } = await import('../../api/_handlers/cron/gdpr-purge.js');
    const { RETENTION_POLICY, stepApprovalProblem } = await import('../../api/_services/retention-policy.js');
    const step = PURGE_STEPS.find((s) => s.id === 'ownershipRecoveryCasesDeleted');
    expect(step).toMatchObject({ kind: 'delete', table: 'OwnershipRecoveryCase', durationKey: 'OWNERSHIP_RECOVERY_DECIDED_DAYS' });
    expect(RETENTION_POLICY.durations.OWNERSHIP_RECOVERY_DECIDED_DAYS).toMatchObject({ days: 365 });
    expect(RETENTION_POLICY.durations.OWNERSHIP_RECOVERY_DECIDED_DAYS).toMatchObject({ decidedOn: '2026-12-01' });
    expect(RETENTION_POLICY.durations.OWNERSHIP_RECOVERY_DECIDED_DAYS.pendingApproval).toBeUndefined();
    expect(stepApprovalProblem(RETENTION_POLICY, step)).toBe('STEP_NOT_APPROVED_IN_POLICY');
    expect(RETENTION_POLICY.approvedSteps.ownershipRecoveryCasesDeleted).toBeUndefined();
  });
});
