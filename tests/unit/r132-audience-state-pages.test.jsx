// @vitest-environment jsdom
/**
 * R13.2 (A18) — the privacy page (/politique-confidentialite) and the cookie page (/cookies) read the audience-measurement state from the build flag
 * AND the server (GET /api/status features.audienceMeasurement), i.e. exactly when src/components/navigation/AudienceHit.jsx sends a hit. Before, the
 * build flag alone decided: with the flag on and the capability closed on the server, the pages said « active » while nothing was measured (and, in the
 * beta, « not measured » even when the server served the measurement). Unknown, an error or an old server → « not active ».
 */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ACTIVE = "La mesure d'audience est active sur cet appareil.";
const OFF = "La mesure d'audience n'est pas activée sur ce site.";
const PRIVACY_MEASURED = "Nous utilisons une mesure d'audience et un journal d'erreurs";
const PRIVACY_VERCEL_OFF = "Cette mesure n'est pas activée";

/** @param {'ok-true' | 'ok-false' | 'http-500' | 'reject' | 'no-field'} mode */
function stubStatus(mode) {
  const fetchMock = vi.fn(async (/** @type {string} */ url) => {
    expect(url).toBe('/api/status');
    if (mode === 'reject') throw new Error('network');
    if (mode === 'http-500') return { ok: false, status: 500, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ features: mode === 'no-field' ? {} : { audienceMeasurement: mode === 'ok-true' } }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** @param {'Cookies.jsx' | 'Confidentialite.jsx'} file @param {Record<string, string>} env */
async function renderPage(file, env) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  vi.resetModules();
  const mod = await import(/* @vite-ignore */ `../../src/pages/${file}`);
  return render(createElement(HelmetProvider, null, createElement(MemoryRouter, null, createElement(mod.default))));
}

beforeEach(() => { globalThis.localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

describe('R13.2 A18 state on the cookie page', () => {
  for (const beta of ['true', 'false']) {
    it(`build flag on + server serves it → « active » (public beta: ${beta})`, async () => {
      const f = stubStatus('ok-true');
      await renderPage('Cookies.jsx', { VITE_AUDIENCE_MEASUREMENT: 'on', VITE_PUBLIC_BETA: beta, VITE_USE_MOCKS: 'false' });
      await waitFor(() => expect(screen.getByTestId('audience-objection')).toHaveTextContent(ACTIVE));
      expect(f).toHaveBeenCalled();
      expect(screen.queryByTestId('beta-no-analytics')).toBeNull();
      expect(screen.queryByTestId('no-analytics')).toBeNull();
    });
  }
  for (const mode of /** @type {const} */ (['ok-false', 'http-500', 'reject', 'no-field'])) {
    it(`build flag on + server « ${mode} » → « not active »`, async () => {
      const f = stubStatus(mode);
      await renderPage('Cookies.jsx', { VITE_AUDIENCE_MEASUREMENT: 'on', VITE_PUBLIC_BETA: 'false', VITE_USE_MOCKS: 'false' });
      await waitFor(() => expect(f).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 0));
      expect(screen.getByTestId('audience-objection')).toHaveTextContent(OFF);
      expect(screen.getByTestId('no-analytics')).toBeInTheDocument();
    });
  }
  it('build flag off → « not active » and the server is not asked (nothing is sent anyway)', async () => {
    const f = stubStatus('ok-true');
    await renderPage('Cookies.jsx', { VITE_AUDIENCE_MEASUREMENT: '', VITE_PUBLIC_BETA: 'false' });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByTestId('audience-objection')).toHaveTextContent(OFF);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('R13.2 A18 state on the privacy page', () => {
  it('build flag on + server serves it → the « measured » wording, not « pas activée »', async () => {
    stubStatus('ok-true');
    const { container } = await renderPage('Confidentialite.jsx', { VITE_AUDIENCE_MEASUREMENT: 'on', VITE_PUBLIC_BETA: 'false', VITE_USE_MOCKS: 'false' });
    await waitFor(() => expect(container.textContent).toContain(PRIVACY_MEASURED));
    expect(container.textContent).not.toContain(PRIVACY_VERCEL_OFF);
  });
  it('build flag on + server error → « not measured » wording (fail closed to what really happens)', async () => {
    const f = stubStatus('http-500');
    const { container } = await renderPage('Confidentialite.jsx', { VITE_AUDIENCE_MEASUREMENT: 'on', VITE_PUBLIC_BETA: 'false', VITE_USE_MOCKS: 'false' });
    await waitFor(() => expect(f).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).not.toContain(PRIVACY_MEASURED);
    expect(container.textContent).toContain(PRIVACY_VERCEL_OFF);
  });
  it('public beta, server closed → the beta wording stays', async () => {
    stubStatus('ok-false');
    const { container } = await renderPage('Confidentialite.jsx', { VITE_AUDIENCE_MEASUREMENT: 'on', VITE_PUBLIC_BETA: 'true', VITE_USE_MOCKS: 'false' });
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toContain("Pendant la bêta publique, ni mesure d'audience ni journal d'erreurs chez un prestataire");
  });
});
