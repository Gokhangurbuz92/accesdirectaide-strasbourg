// @vitest-environment jsdom
/* global window, document, navigator */
/**
 * R13 C12 — « Partager sans compte »: the diagnostic offers a link that carries the summary in its fragment (no request), and /partage decodes it in the
 * browser (no request), with a friendly error for a broken link. The server path « Partager le dossier » is unchanged (tests/unit/g3-diagnostic-share-beta).
 */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAssessment } from '../../api/lib/assessmentContract.js';
import { UNSUPPORTED_RIGHTS } from '../../api/lib/diagnosticAssessment.js';
import { decodeLocalShare, encodeLocalShare, QR_MAX_URL_CHARS } from '../../src/lib/localShare.js';

const env = vi.hoisted(() => ({ frontendEnv: null }));
vi.mock('../../src/config/env.js', async (importOriginal) => { const real = await importOriginal(); env.frontendEnv = { ...real.frontendEnv, flags: { ...real.frontendEnv.flags, publicBeta: true } }; return { ...real, frontendEnv: env.frontendEnv }; });
const { default: DiagnosticOutcome } = await import('../../src/components/diagnostic/DiagnosticOutcome.jsx');
const { default: SharedDiagnosticLocal } = await import('../../src/pages/SharedDiagnosticLocal.jsx');

const ANSWERS = { birthDate: '1992-03-10', householdSize: 1, territory: '67000', income: { salary: 1234 }, housing: { status: 'tenant', rent: 480 } };
const SITUATION = { birthDate: '1992-03-10', salary: 1234, rent: 480, housingStatus: 'tenant', householdSize: 1, zipCode: '67000' };
const results = { assessment: { ...buildAssessment({ answers: ANSWERS, unsupportedRights: UNSUPPORTED_RIGHTS }), referenceDate: '2026-12-01' }, provenance: { source: 'local', engineVersion: 'ada-rules-2026.12', referenceDate: '2026-12-01' }, period: '2026-12', meta: { requestId: 'req-9', duration_ms: 1 } };

let fetchSpy; let writeText;
beforeEach(() => {
  fetchSpy = vi.fn(async () => { throw new Error('offline'); });
  vi.stubGlobal('fetch', fetchSpy);
  writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  window.sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); window.history.replaceState(null, '', '/'); });

describe('DiagnosticOutcome « Partager sans compte »', () => {
  const show = () => render(h(MemoryRouter, null, h(DiagnosticOutcome, { results, situation: SITUATION, structureLoader: async () => [] })));
  // audit 09/12/2026: a beta build offers it only when it names the browser-only surface « local_share »
  beforeEach(() => { vi.stubEnv('VITE_PUBLIC_BETA_OPEN_SURFACES', 'local_share'); });

  it('is NOT offered in a beta build that does not name « local_share » (closed by default), whatever else it opens', async () => {
    for (const open of ['', 'diagnostic', 'diagnostic,documents,accounts']) {
      vi.stubEnv('VITE_PUBLIC_BETA_OPEN_SURFACES', open);
      show();
      await screen.findAllByRole('button', { name: /PDF/ });
      expect(screen.queryByTestId('local-share-button'), open).toBeNull();
      cleanup();
    }
  });

  it('is offered in a beta build that names « local_share » and keeps the server sharing closed, and builds the link without any request', async () => {
    vi.stubEnv('VITE_PUBLIC_BETA_OPEN_SURFACES', 'diagnostic,local_share');
    show();
    expect(screen.queryByRole('button', { name: /Partager le dossier/ })).toBeNull();   // server path stays gated
    const before = fetchSpy.mock.calls.filter(([u]) => u !== '/api/status').length;
    fireEvent.click(screen.getByTestId('local-share-button'));
    const input = await screen.findByTestId('local-share-url');
    const url = new URL(input.value);
    expect(url.pathname).toBe('/partage');
    expect(url.hash.startsWith('#v1.')).toBe(true);
    expect(fetchSpy.mock.calls.filter(([u]) => u !== '/api/status').length).toBe(before);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(input.value));
    const dec = decodeLocalShare(url.hash);
    expect(dec.ok).toBe(true);
    expect(JSON.stringify(dec.value)).not.toMatch(/"situation"|1234|"salary"|req-9/);
  });

  it('shows the QR only under the threshold, otherwise says why and points to the PDF', async () => {
    show();
    fireEvent.click(screen.getByTestId('local-share-button'));
    const input = await screen.findByTestId('local-share-url');
    if (input.value.length <= QR_MAX_URL_CHARS) expect(screen.getByTestId('local-share-qr')).toBeInTheDocument();
    else expect(screen.getByTestId('local-share-no-qr')).toHaveTextContent(/PDF/);
  });

  it('a refused clipboard says « copy it yourself » and keeps the link visible', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    show();
    fireEvent.click(screen.getByTestId('local-share-button'));
    await waitFor(() => expect(screen.getByTestId('local-share-status')).toHaveTextContent(/copié automatiquement/));
    expect(screen.getByTestId('local-share-url')).toBeInTheDocument();
  });
});

describe('/partage', () => {
  const open = (hash) => {
    window.history.replaceState(null, '', `/partage${hash}`);
    return render(h(HelmetProvider, null, h(MemoryRouter, { initialEntries: ['/partage'] }, h(SharedDiagnosticLocal))));
  };

  it('renders the summary read-only, says where it was made, cleans the address bar and calls no network', async () => {
    const { fragment } = encodeLocalShare(results, { now: new Date('2026-12-08T09:00:00Z') });
    open(`#${fragment}`);
    const origin = await screen.findByTestId('local-share-origin');
    expect(origin).toHaveTextContent(/Ce résumé a été créé le 8 décembre 2026 sur l’appareil de la personne\. ADA ne l’a pas enregistré\. Seul l’organisme concerné décide des droits\./);
    expect(screen.getByText(/Date de référence : 2026-12-01/)).toBeInTheDocument();
    expect(screen.getAllByTestId(/^assessment-item-/).length).toBeGreaterThan(0);
    expect(window.location.hash).toBe('');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(/1234|Salaire/);
  });

  it('a crafted text is shown as text, never as HTML', async () => {
    const dec = decodeLocalShare(encodeLocalShare(results, { now: new Date('2026-12-08T09:00:00Z') }).fragment);
    const doc = { v: 1, createdAt: dec.value.createdAt, results: dec.value.results };
    doc.results.assessment.items[0].label = '<img src=x onerror="window.__pwned=1">RSA';
    const { deflateSync, strToU8 } = await import('fflate');
    const bytes = deflateSync(strToU8(JSON.stringify(doc)));
    const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    open(`#v1.${b64}`);
    await screen.findByTestId('local-share-origin');
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(screen.getByText(/<img src=x/)).toBeInTheDocument();
    expect(window.__pwned).toBeUndefined();
  });

  it.each([['', /ne contient pas de résumé/], ['#v1.AAAA', /incomplet ou abîmé|pas un résumé ADA valide/], ['#v9.abc', /version/], [`#v1.${'A'.repeat(100000)}`, /trop long/]])('a broken link (%#) shows a friendly error, no crash, no request', async (hash, text) => {
    open(hash);
    const box = await screen.findByTestId('local-share-error');
    expect(box).toHaveTextContent(text);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a reload of the same tab still shows the summary (tab-scoped copy)', async () => {
    const { fragment } = encodeLocalShare(results, { now: new Date('2026-12-08T09:00:00Z') });
    open(`#${fragment}`);
    await screen.findByTestId('local-share-origin');
    cleanup();
    open('');
    expect(await screen.findByTestId('local-share-origin')).toBeInTheDocument();
  });
});
