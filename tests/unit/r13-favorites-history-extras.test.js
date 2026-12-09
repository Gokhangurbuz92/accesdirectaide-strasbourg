/**
 * R13 (owner 09/12/2026, D-2026-12-09-01): favourites (C10) and opt-in history (C11) can be added BY NAME to the narrow accounts scope
 * (ADA_BETA_ACCOUNTS_EXTRA=favorites / history) instead of the full scope, which would also open shares, reception code and the optional profile fields.
 * Each still needs its capability in ADA_CAPABILITIES_OPEN. The browser offers the favourite button / records history only when its screen is open.
 */
import { describe, expect, it } from 'vitest';
import { isAllowedInPublicBeta } from '../../api/_utils/public-beta.js';
import { capabilityOpen } from '../../api/_utils/capabilities.js';
import { isBetaRestrictedPath, favoritesOpened, historyOpened } from '../../src/lib/publicBeta.js';

const beta = (extra = {}) => ({ ADA_PUBLIC_BETA_RESTRICTED: '1', ADA_BETA_OPEN_SURFACES: 'accounts,pro', ...extra });
const sub = (extras) => ({ accountsScope: 'booking', proSelfRegistration: false, accountsExtras: extras });

describe('R13 — « favorites » and « history » narrow-scope extras', () => {
  it('serve their route only when named, and open nothing else of the full scope', () => {
    for (const [name, route, methods] of [['favorites', 'citizen/favorites', ['GET', 'POST', 'DELETE']], ['history', 'citizen/history', ['GET', 'POST', 'PUT', 'DELETE']]]) {
      expect(isAllowedInPublicBeta('GET', route, beta())).toBe(false);
      const env = beta({ ADA_BETA_ACCOUNTS_EXTRA: name });
      for (const m of methods) expect(isAllowedInPublicBeta(m, route, env), `${name} ${m}`).toBe(true);
      for (const p of ['citizen/reception-code', 'citizen/accompaniments', 'citizen/case-documents', 'citizen/shares', 'citizen/entraide'])
        expect(isAllowedInPublicBeta('GET', p, env), `${name} → ${p}`).toBe(false);
    }
    expect(isAllowedInPublicBeta('GET', 'citizen/history', beta({ ADA_BETA_ACCOUNTS_EXTRA: 'favorites' }))).toBe(false);
    expect(isAllowedInPublicBeta('GET', 'citizen/favorites', beta({ ADA_BETA_ACCOUNTS_EXTRA: 'history' }))).toBe(false);
  });

  it('the capability passes only with the extra AND its name in ADA_CAPABILITIES_OPEN', () => {
    for (const [name, cap] of [['favorites', 'citizen.favorites'], ['history', 'citizen.history']]) {
      expect(capabilityOpen(cap, beta({ ADA_CAPABILITIES_OPEN: cap }))).toBe(false);
      expect(capabilityOpen(cap, beta({ ADA_BETA_ACCOUNTS_EXTRA: name }))).toBe(false);
      expect(capabilityOpen(cap, beta({ ADA_CAPABILITIES_OPEN: cap, ADA_BETA_ACCOUNTS_EXTRA: name }))).toBe(true);
    }
  });

  it('the browser opens /compte/favoris and /compte/historique with their extra only', () => {
    expect(isBetaRestrictedPath('/compte/favoris', ['accounts'], sub([]), false)).toBe(true);
    expect(isBetaRestrictedPath('/compte/favoris', ['accounts'], sub(['favorites']), false)).toBe(false);
    expect(isBetaRestrictedPath('/compte/historique', ['accounts'], sub(['favorites']), false)).toBe(true);
    expect(isBetaRestrictedPath('/compte/historique', ['accounts'], sub(['history']), false)).toBe(false);
  });

  it('favoritesOpened / historyOpened: always outside the beta, by extra inside it', () => {
    expect(favoritesOpened(false, [], sub([]))).toBe(true);
    expect(historyOpened(false, [], sub([]))).toBe(true);
    expect(favoritesOpened(true, ['accounts'], sub([]))).toBe(false);
    expect(historyOpened(true, ['accounts'], sub(['favorites']))).toBe(false);
    expect(favoritesOpened(true, ['accounts'], sub(['favorites']))).toBe(true);
    expect(historyOpened(true, ['accounts'], sub(['history']))).toBe(true);
    expect(favoritesOpened(true, ['accounts'], { ...sub([]), accountsScope: 'full' })).toBe(true);
  });
});
