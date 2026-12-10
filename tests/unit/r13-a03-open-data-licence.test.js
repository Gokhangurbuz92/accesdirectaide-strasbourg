/** R13 A03 (programme A10, I03): the territorial export is published under Licence Ouverte 2.0 only once DECLARED (fail closed otherwise). */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { OPEN_DATA_LICENCE, declaredExportLicence, LICENCE_STATUS } from '../../api/_services/territorial-stats.js';

describe('A03: the open-data licence of the institutional export', () => {
  it('only the exact SPDX value etalab-2.0 declares it; anything else keeps the export closed', () => {
    expect(OPEN_DATA_LICENCE).toMatchObject({ spdx: 'etalab-2.0', url: 'https://www.etalab.gouv.fr/licence-ouverte-open-licence/' });
    expect(declaredExportLicence({ OPEN_DATA_EXPORT_LICENCE: 'etalab-2.0' })).toBe('etalab-2.0');
    for (const v of [undefined, '', 'true', 'CC-BY-4.0', 'ODbL']) expect(declaredExportLicence({ OPEN_DATA_EXPORT_LICENCE: v }), String(v)).toBeNull();
    expect(LICENCE_STATUS).toBe('PENDING_OWNER_DECISION');
  });
  it('the handler refuses the export without the declared licence and names the licence on the file', () => {
    const src = fs.readFileSync('api/_handlers/institution.js', 'utf8');
    expect(src).toMatch(/if \(!licence\) return res\.status\(503\)\.json\(\{ error: 'EXPORT_LICENCE_NOT_DECLARED'/);
    expect(src).toMatch(/rel="license"/);
  });
});
