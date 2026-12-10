/** R13 A04 (D06, programme A11): the strasbourg.eu reuse path stays closed until a written authorisation and a named FSL reviewer are recorded. */
import { describe, expect, it } from 'vitest';
import { isReuseOpen, reuseOf, strasbourgAuthorisedTerms } from '../../api/_services/verification/reuse.js';

const URL_ = 'https://www.strasbourg.eu/fonds-de-solidarite-logement';
const OPEN = { ADA_STRASBOURG_CONNECTOR: 'on', ADA_STRASBOURG_REUSE_AUTHORISATION: 'VES-DGS-2027-001|2027-01-15', ADA_STRASBOURG_FSL_REVIEWER_SET: 'true' };

describe('A04: strasbourg.eu connector closed by default', () => {
  it('default: authorisation required, words never republished', () => {
    expect(reuseOf(URL_, {})).toMatchObject({ status: 'authorisation-required' });
    expect(strasbourgAuthorisedTerms({})).toBeNull();
    expect(isReuseOpen(URL_)).toBe(false);   // the test environment sets none of the three values
  });
  it('each of the three values is required; a malformed authorisation keeps it closed', () => {
    for (const k of Object.keys(OPEN)) expect(strasbourgAuthorisedTerms({ ...OPEN, [k]: '' }), k).toBeNull();
    for (const v of ['VES-1', 'VES-DGS-2027-001', 'x|2027-01-15', 'VES-DGS|15/01/2027', 'VES-DGS|2027-13-45']) expect(strasbourgAuthorisedTerms({ ...OPEN, ADA_STRASBOURG_REUSE_AUTHORISATION: v }), v).toBeNull();
  });
  it('with the written authorisation recorded: open terms naming it; other hosts unchanged', () => {
    expect(reuseOf(URL_, OPEN)).toMatchObject({ status: 'open', licence: 'Autorisation écrite de réutilisation VES-DGS-2027-001 du 2027-01-15', checkedAt: '2027-01-15' });
    expect(reuseOf('https://www.alsace.eu/x', OPEN)).toMatchObject({ status: 'authorisation-required' });
    expect(reuseOf('https://strasbourg.eu/x', OPEN)).toBeNull();   // only the registered host
  });
});
