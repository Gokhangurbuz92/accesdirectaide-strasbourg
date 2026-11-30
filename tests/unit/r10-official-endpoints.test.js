/** R10 (01/12/2026): official endpoints still in use — the BAN geocoder on the Géoplateforme, FINESS detail pages on finess.esante.gouv.fr (the old host is dead) */
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GEOCODER_BASE, geocodeAddress } from '../../api/_utils/geocoder.js';

afterEach(() => vi.unstubAllGlobals());

describe('official endpoints', () => {
  it('geocodes through data.geopf.fr and reads the BAN answer', async () => {
    const seen = [];
    vi.stubGlobal('fetch', async (url) => { seen.push(String(url)); return new Response(JSON.stringify({ features: [{ geometry: { coordinates: [7.75, 48.58] }, properties: { score: 0.9 } }] }), { status: 200 }); });
    expect(GEOCODER_BASE).toBe('https://data.geopf.fr/geocodage');
    expect(await geocodeAddress('1 place de l’Étoile, Strasbourg')).toEqual({ lat: 48.58, lng: 7.75, score: 0.9 });
    expect(new URL(seen[0]).hostname).toBe('data.geopf.fr');
  });
  it('no runtime code points at the retired hosts', () => {
    for (const f of ['api/_utils/geocoder.js', 'api/_handlers/cron/ingest-annuaire.js']) {
      const s = fs.readFileSync(f, 'utf8');
      expect(s).not.toMatch(/https:\/\/api-adresse\.data\.gouv\.fr/);
      expect(s).not.toMatch(/finess\.sante\.gouv\.fr/);
    }
  });
});
