/**
 * R46 / A18 — the privacy-safe audience pipeline (ADR-022) is OFF by default and, when the owner switches it on, needs NO widening of the Content Security
 * Policy: with mode « production » and no DSN, both Vercel components load their script from the SAME origin (/_vercel/insights/script.js,
 * /_vercel/speed-insights/script.js) and report to the same origin (connect-src 'self'). The former ADR text asked to add va.vercel-scripts.com back to
 * script-src: that host serves only the debug scripts (development) or a DSN set-up (non-Vercel hosting), neither of which this product uses.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

describe('A18: audience measurement activation keeps the CSP closed', () => {
  // R13 closure (10/12/2026): @vercel/analytics and @vercel/speed-insights are no longer dependencies (nothing imports them since ADR-024), so the
  // check of their installed script choice is gone; the CSP checks below stay.
  it('A18 / ADR-024 (09/12/2026): the app mounts no Vercel component any more; the first-party sender stays behind the OFF-by-default flag', () => {
    const app = read('src/App.jsx');
    expect(app).not.toMatch(/<Analytics|<SpeedInsights|@vercel\/analytics|@vercel\/speed-insights/);
    expect(read('src/lib/audienceMeasurement.js')).toMatch(/export const HIT_API = '\/api\/public\/hit';/);   // same origin: connect-src 'self' suffices
    expect(read('src/config/env.js')).toMatch(/audienceMeasurement: import\.meta\.env\.VITE_AUDIENCE_MEASUREMENT === 'on' && import\.meta\.env\.VITE_USE_MOCKS !== 'true',/);
    expect(read('src/config/env.js')).not.toMatch(/audienceMeasurement:[^\n]*VITE_PUBLIC_BETA/);   // R13: the beta flag no longer forces it off
  });

  it('the shipped CSP needs no change: script-src and connect-src stay self-only, the third-party host is not allowed', () => {
    const v = JSON.parse(read('vercel.json'));
    const csps = v.headers.flatMap((h) => h.headers).filter((h) => h.key === 'Content-Security-Policy').map((h) => h.value);
    expect(csps.length).toBeGreaterThan(0);
    for (const c of csps) {
      expect(c).toMatch(/script-src 'self'/);
      expect(c).toMatch(/connect-src 'self'/);
      expect(c).not.toContain('va.vercel-scripts.com');
    }
  });
});
