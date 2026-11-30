/** R10 / B4: « Mes orientations » can be added by name to the narrow accounts scope; it still opens only with its capability listed, HDS and notice v17 */
import { describe, expect, it } from 'vitest';
import { accountsExtraCapabilities, inAccountsExtras } from '../../api/_utils/public-beta.js';
import { ACCOUNTS_EXTRA_SCREENS } from '../../src/lib/publicBeta.js';
import { capabilityState } from '../../api/_utils/capabilities.js';

describe('orientations account extra', () => {
  it('names the route, the capability and the screen', () => {
    const env = { ADA_BETA_ACCOUNTS_EXTRA: 'orientations' };
    expect(inAccountsExtras('citizen/referrals', env)).toBe(true);
    expect(inAccountsExtras('citizen/referrals/abc', env)).toBe(true);
    expect(inAccountsExtras('citizen/shares', env)).toBe(false);
    expect([...accountsExtraCapabilities(env)]).toEqual(['citizen.orientation_records']);
    expect(ACCOUNTS_EXTRA_SCREENS.orientations).toEqual(['/compte/orientations']);
  });
  it('the extra alone opens nothing in production', () => {
    const st = capabilityState('citizen.orientation_records', { VERCEL_ENV: 'production', ADA_PUBLIC_BETA: 'true', ADA_BETA_OPEN_SURFACES: 'accounts', ADA_BETA_ACCOUNTS_EXTRA: 'orientations' });
    expect(st.open).toBe(false);
  });
});
