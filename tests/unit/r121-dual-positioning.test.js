/**
 * R12.1 D1-§11B-01 — dual positioning: ADA Pro standalone AND an integration-first layer. Checks the elements the requirement lists, on the existing
 * adapter contract (api/lib/partner-adapter/contract.js) and its completion (integration-profile.js), with synthetic data only:
 *   deep links, stable IDs, idempotent retry, signed webhooks (contract) · exports (ADA Pro workspace export, exit package) · source of truth ·
 *   semantic mapping (validated, never guessed) · role mapping (never an administrator) · reconciliation (a report, never an automatic fix) · exit path.
 * Imports of partner cases are outside v1 (stated in the module); the adapter stays closed (partner.referral_adapter, HDS-bound).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EVENT_TYPES, IDEMPOTENCY_KEY, OUTBOUND_KEYS, PARTNER_CONTRACT, buildOutboundEvent, signHeader, verifySignature } from '../../api/lib/partner-adapter/contract.js';
import { DELIVERY } from '../../api/lib/partner-adapter/config.js';
import { INTEGRATION_PROFILE, MAPPABLE_ROLES, SOURCE_OF_TRUTH, exitPackage, mapRole, mayWrite, reconcile, translateCode, validateSemanticMap } from '../../api/lib/partner-adapter/integration-profile.js';
import { CAPABILITIES, capabilityState } from '../../api/_utils/capabilities.js';

const SECRET = 's'.repeat(40);

describe('integration-first layer already in the contract', () => {
  it('stable ids + deep link, signed webhooks, idempotent retry', () => {
    const ev = buildOutboundEvent({ id: 'evt-0001-abcdef01', toStatus: 'SENT', createdAt: '2026-12-01T10:00:00Z' }, { id: 'ref-0001-abcdef', reasonCode: 'HOUSING', dueAt: null }, 'https://pro.example.test/pro/orientations/ref-0001-abcdef');
    expect(ev).toMatchObject({ contract: PARTNER_CONTRACT, eventId: 'evt-0001-abcdef01', type: EVENT_TYPES.SENT, referral: { id: 'ref-0001-abcdef', proUrl: expect.stringContaining('ref-0001-abcdef') } });
    expect(Object.keys(ev)).toEqual(OUTBOUND_KEYS.top);
    const header = signHeader(SECRET, ev, 1_800_000_000);
    expect(verifySignature({ header, body: ev, secret: SECRET, nowSeconds: 1_800_000_010 }).ok).toBe(true);
    expect(verifySignature({ header, body: { ...ev, type: 'x' }, secret: SECRET, nowSeconds: 1_800_000_010 }).ok).toBe(false);
    expect(IDEMPOTENCY_KEY.test(ev.eventId)).toBe(true);
    expect(DELIVERY.attempts).toBeGreaterThan(1);
  });
  it('standalone ADA Pro keeps its own export, and the adapter stays closed in Production', () => {
    const routes = readFileSync('api/routes.js', 'utf8');
    for (const r of ["'pro/reports'", "'pro/pilotage'", "'pro/workspace'"]) expect(routes).toContain(r);   // standalone exports: reports CSV, ABS aggregate, own data
    expect(CAPABILITIES['partner.referral_adapter']).toMatchObject({ aipd: 'out', requiresHds: true });
    expect(capabilityState('partner.referral_adapter', { VERCEL_ENV: 'production', ADA_CAPABILITIES_OPEN: 'partner.referral_adapter' }).open).toBe(false);
  });
});

describe('integration profile', () => {
  it('source of truth: ADA owns the consented status, the partner its answer, the person her consent and identity', () => {
    expect(INTEGRATION_PROFILE).toBe('ada.integration-profile/1');
    expect(mayWrite('referral.status', 'PARTNER')).toBe(false);
    expect(mayWrite('referral.receiverAnswer', 'PARTNER')).toBe(true);
    expect(mayWrite('referral.consent', 'ADA')).toBe(false);
    expect(mayWrite('person.identity', 'PARTNER')).toBe(false);
    expect(Object.values(SOURCE_OF_TRUTH).every((w) => ['ADA', 'PARTNER', 'PERSON'].includes(w))).toBe(true);
  });
  it('semantic mapping is validated and never guessed', () => {
    const ok = validateSemanticMap('responseCode', { HORS_CHAMP: 'OUT_OF_SCOPE', COMPLET: 'NO_CAPACITY' });
    expect(ok.ok).toBe(true);
    expect(translateCode('COMPLET', ok.map)).toBe('NO_CAPACITY');
    expect(translateCode('INCONNU', ok.map)).toBeNull();
    expect(validateSemanticMap('responseCode', { X: 'GRANTED' })).toMatchObject({ ok: false });
    expect(validateSemanticMap('outcome', {})).toMatchObject({ ok: false, problems: ['empty'] });
    expect(validateSemanticMap('diagnosis', { a: 'b' })).toMatchObject({ ok: false, problems: ['vocabulary'] });
  });
  it('role mapping gives at most PRO; an administrator or unknown role is never granted', () => {
    const map = { travailleur_social: 'PRO', chef_service: 'STRUCTURE_ADMIN' };
    expect(MAPPABLE_ROLES).toEqual(['PRO']);
    expect(mapRole('travailleur_social', map)).toBe('PRO');
    expect(mapRole('chef_service', map)).toBeNull();
    expect(mapRole('stagiaire', map)).toBeNull();
    expect(mapRole('__proto__', map)).toBeNull();
  });
  it('reconciliation is a report: nothing fixed automatically, ADA prevails for the status', () => {
    const r = reconcile([{ id: 'r1', status: 'SENT' }, { id: 'r2', status: 'ACCEPTED' }, { id: 'r3', status: 'CANCELLED' }], [{ id: 'r1', status: 'SENT' }, { id: 'r2', status: 'DECLINED' }, { id: 'r9', status: 'SENT' }]);
    expect(r).toEqual({ inSync: ['r1'], diverging: [{ id: 'r2', ada: 'ACCEPTED', partner: 'DECLINED', prevails: 'ADA' }], onlyInAda: ['r3'], onlyInPartner: ['r9'], autoFixed: 0 });
  });
  it('exit path: the partner’s events, minimised (no message, summary or person)', () => {
    const pkg = exitPackage([{ eventId: 'e1', type: 'referral.received', occurredAt: '2026-12-01T10:00:00Z', referral: { id: 'r1', status: 'SENT', reasonCode: 'HOUSING', dueAt: null, proUrl: 'https://x', message: 'secret', citizenId: 'u1' } }], 'partner-a', '2026-12-07T00:00:00Z');
    expect(pkg).toMatchObject({ profile: INTEGRATION_PROFILE, contract: PARTNER_CONTRACT, partnerId: 'partner-a' });
    expect(JSON.stringify(pkg)).not.toMatch(/secret|u1|proUrl/);
  });
});
