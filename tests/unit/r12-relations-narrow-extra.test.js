/**
 * R12 (owner signature 03/12/2026, D-2026-12-03-03): citizen.relations is opened in the narrow accounts scope BY NAME (ADA_BETA_ACCOUNTS_EXTRA=relations),
 * without the full scope; the « Code de passage » tile of Mon Espace appears only where its route is served and the identified visit exists (pro.case_management).
 */
import { describe, expect, it } from 'vitest';
import { isAllowedInPublicBeta } from '../../api/_utils/public-beta.js';
import { capabilityOpen } from '../../api/_utils/capabilities.js';
import { isBetaRestrictedPath } from '../../src/lib/publicBeta.js';
import { espaceSummary } from '../../api/_services/mon-espace.js';

const beta = (extra = {}) => ({ ADA_PUBLIC_BETA_RESTRICTED: '1', ADA_BETA_OPEN_SURFACES: 'accounts,pro', ...extra });

describe('R12 — « relations » narrow-scope extra', () => {
  it('serves citizen/relations only when named, and opens nothing else of the full scope', () => {
    expect(isAllowedInPublicBeta('GET', 'citizen/relations', beta())).toBe(false);
    const env = beta({ ADA_BETA_ACCOUNTS_EXTRA: 'relations' });
    for (const m of ['GET', 'POST']) expect(isAllowedInPublicBeta(m, 'citizen/relations', env), m).toBe(true);
    for (const p of ['citizen/reception-code', 'citizen/favorites', 'citizen/history', 'citizen/accompaniments', 'citizen/case-documents', 'citizen/shares'])
      expect(isAllowedInPublicBeta('GET', p, env), p).toBe(false);
  });

  it('the capability passes its surface condition only with the extra and its name in ADA_CAPABILITIES_OPEN', () => {
    const caps = { ADA_CAPABILITIES_OPEN: 'citizen.relations' };
    expect(capabilityOpen('citizen.relations', beta(caps))).toBe(false);
    expect(capabilityOpen('citizen.relations', beta({ ...caps, ADA_BETA_ACCOUNTS_EXTRA: 'relations' }))).toBe(true);
    expect(capabilityOpen('citizen.relations', beta({ ADA_BETA_ACCOUNTS_EXTRA: 'relations' }))).toBe(false);
  });

  it('the browser opens /compte/proches with the extra, never /compte/code-passage', () => {
    const sub = (extras) => ({ accountsScope: 'booking', proSelfRegistration: false, accountsExtras: extras });
    expect(isBetaRestrictedPath('/compte/proches', ['accounts'], sub([]), false)).toBe(true);
    expect(isBetaRestrictedPath('/compte/proches', ['accounts'], sub(['relations']), false)).toBe(false);
    expect(isBetaRestrictedPath('/compte/code-passage', ['accounts'], sub(['relations']), false)).toBe(true);
  });
});

describe('R12 — Mon Espace tiles follow the served route', () => {
  const run = (open, served) => espaceSummary('u', /** @type {any} */ ({ execute: async () => ({ rows: [] }) }), { isOpen: (c) => open.includes(c), routeServed: (p) => served.includes(p) });
  it('« Code de passage » needs pro.reception AND pro.case_management AND its route served', async () => {
    expect((await run(['pro.reception'], ['citizen/reception-code'])).summary.receptionCode).toBeUndefined();
    expect((await run(['pro.reception', 'pro.case_management'], [])).summary.receptionCode).toBeUndefined();
    expect((await run(['pro.reception', 'pro.case_management'], ['citizen/reception-code'])).summary.receptionCode).toEqual({});
  });
  it('« Mes proches » needs citizen.relations AND its route served', async () => {
    expect((await run(['citizen.relations'], [])).summary.relations).toBeUndefined();
    expect((await run(['citizen.relations'], ['citizen/relations'])).summary.relations).toEqual({});
  });
});
