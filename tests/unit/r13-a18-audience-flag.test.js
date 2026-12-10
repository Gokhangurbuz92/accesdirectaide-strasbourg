// R13 A18 defect: audience measurement governed by its own flag + capability + surface (no longer forced off by VITE_PUBLIC_BETA); still off by default
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { audienceMeasurementAvailable } from '../../api/_utils/capabilities.js';

const BETA = { ADA_PUBLIC_BETA_RESTRICTED: '1', VERCEL_ENV: 'production', ADA_BETA_OPEN_SURFACES: 'admin' };

describe('R13 A18 audience measurement availability', () => {
  it('closed by default (production, preview, restricted beta)', () => {
    expect(audienceMeasurementAvailable({ VERCEL_ENV: 'production' })).toBe(false);
    expect(audienceMeasurementAvailable({ VERCEL_ENV: 'preview' })).toBe(false);
    expect(audienceMeasurementAvailable(BETA)).toBe(false);
  });
  it('in the beta, the capability alone or the surface alone does not open it; both do', () => {
    expect(audienceMeasurementAvailable({ ...BETA, ADA_CAPABILITIES_OPEN: 'public.audience_measurement' })).toBe(false);
    expect(audienceMeasurementAvailable({ ...BETA, ADA_BETA_OPEN_SURFACES: 'admin,audience' })).toBe(false);
    expect(audienceMeasurementAvailable({ ...BETA, ADA_BETA_OPEN_SURFACES: 'admin,audience', ADA_CAPABILITIES_OPEN: 'public.audience_measurement' })).toBe(true);
  });
  it('outside the beta the capability decides', () => {
    expect(audienceMeasurementAvailable({ VERCEL_ENV: 'production', ADA_CAPABILITIES_OPEN: 'public.audience_measurement' })).toBe(true);
  });
  it('the browser flag is its own build flag, no longer tied to VITE_PUBLIC_BETA, and the hit also waits for the server', () => {
    const env = fs.readFileSync('src/config/env.js', 'utf8');
    expect(env).toMatch(/audienceMeasurement: import\.meta\.env\.VITE_AUDIENCE_MEASUREMENT === 'on' && import\.meta\.env\.VITE_USE_MOCKS !== 'true',/);
    const hit = fs.readFileSync('src/components/navigation/AudienceHit.jsx', 'utf8');
    expect(hit).toMatch(/useServerFeature\('audienceMeasurement', frontendEnv\.flags\.audienceMeasurement\)/);
    expect(hit).toMatch(/if \(!served\) return;/);
    expect(fs.readFileSync('api/_handlers/public-status.js', 'utf8')).toMatch(/audienceMeasurement: audienceMeasurementAvailable\(\)/);
  });
});
