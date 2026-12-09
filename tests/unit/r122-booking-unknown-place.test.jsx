// @vitest-environment jsdom
/* global window */
/** R12.2 — /rdv/<unknown slug>/booking says « Lieu introuvable » before any sign-in redirect; a known place still goes to sign-in. No JSX in the body. */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';   // R13: each gate state sets the document title (SEO / Helmet)
import { afterEach, describe, expect, it, vi } from 'vitest';
import Gate from '../../src/pages/PublicBookingAccessGate.jsx';

const replace = vi.fn();
afterEach(() => { cleanup(); vi.unstubAllGlobals(); replace.mockReset(); });
function mount(slug, placeStatus) {
  vi.stubGlobal('fetch', vi.fn(async (url) => String(url).startsWith('/api/auth/me')
    ? new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })
    : new Response('{}', { status: placeStatus })));
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, replace, search: '', hash: '' } });
  render(h(HelmetProvider, null, h(MemoryRouter, { initialEntries: [`/rdv/${slug}/booking`] }, h(Routes, null, h(Route, { path: '/rdv/:structureSlug/booking', element: h(Gate) })))));
}
describe('booking gate — unknown place', () => {
  it('shows « Lieu introuvable » and no sign-in redirect for an unknown slug', async () => {
    mount('xx-nope', 404);
    expect(await screen.findByTestId('booking-gate-not-found-directory')).toHaveAttribute('href', '/structures');
    expect(replace).not.toHaveBeenCalled();
  });
  it('still redirects to sign-in for a known place', async () => {
    mount('centre-connu', 200);
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(String(replace.mock.calls[0][0])).toMatch(/login/);
  });
});
