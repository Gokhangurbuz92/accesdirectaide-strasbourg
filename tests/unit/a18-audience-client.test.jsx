// @vitest-environment jsdom
/**
 * A18 — the hit component inside the router: one POST per route change while the flag is on (template + language only), nothing on an excluded section,
 * nothing with Do Not Track, nothing when the flag is off (the default build).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { render, act, cleanup } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';

const flags = vi.hoisted(() => ({ audienceMeasurement: true }));
const csrfFetch = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock('@/config/env', () => ({ frontendEnv: { flags } }));
vi.mock('@/lib/csrf', () => ({ csrfFetch }));
vi.mock('@/i18n', () => ({ default: { language: 'tr' } }));
// R13: the hit also waits for the server (GET /api/status features.audienceMeasurement); here the server serves it while the flag is on
vi.mock('@/lib/serverFeatures', () => ({ useServerFeature: (_name, enabled) => Boolean(enabled) }));

const { default: AudienceHit } = await import('../../src/components/navigation/AudienceHit.jsx');

let go;
function Nav() { go = useNavigate(); return null; }
const mount = (path) => render(h(MemoryRouter, { initialEntries: [path] }, h(Nav), h(AudienceHit)));
const bodies = () => csrfFetch.mock.calls.map(([url, init]) => [url, JSON.parse(init.body)]);

afterEach(() => { cleanup(); csrfFetch.mockClear(); flags.audienceMeasurement = true; delete navigator.doNotTrack; });

describe('A18 AudienceHit', () => {
  it('one hit per route change, template and language only; a query-string change is not a new page; excluded sections send nothing', async () => {
    mount('/aides/rsa?x=1');
    await act(async () => { go('/aides/rsa?x=2'); });
    await act(async () => { go('/compte/coffre'); });
    await act(async () => { go('/pro/dossiers/42'); });
    await act(async () => { go('/structures/caf-67'); });
    expect(bodies()).toEqual([['/api/public/hit', { p: '/aides/:slug', l: 'tr' }], ['/api/public/hit', { p: '/structures/:slug', l: 'tr' }]]);
  });
  it('the flag off (default build) sends nothing', () => {
    flags.audienceMeasurement = false;
    mount('/aides/rsa');
    expect(csrfFetch).not.toHaveBeenCalled();
  });
  it('Do Not Track sends nothing', () => {
    Object.defineProperty(navigator, 'doNotTrack', { value: '1', configurable: true });
    mount('/aides/rsa');
    expect(csrfFetch).not.toHaveBeenCalled();
  });
});
