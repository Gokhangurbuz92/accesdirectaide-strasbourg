// @vitest-environment jsdom
/**
 * R12 (B13 / B17) — the new X04 screen states in six languages: a full event whose waiting list is open (explanation, « join » button, the request sent
 * with waitlist: true), « Mes événements » with a waiting and an offered registration (accept / decline / leave), an academy page with its official
 * sources and audience, the discovery filters, and the administrators' indicators panel (masked needs « < 5 », a hidden rate, « not measured »).
 * axe clean (serious / critical), no untranslated key, no entitlement wording. No JSX here.
 */
import '@testing-library/jest-dom/vitest';
import axe from 'axe-core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimsEntitlement } from '../../api/lib/entitlementWording.js';
import { setLanguage } from '../../src/i18n/index.js';
import AcademyEvents from '../../src/pages/AcademyEvents.jsx';
import AcademyEventDetail from '../../src/pages/AcademyEventDetail.jsx';
import CompteEvenements from '../../src/pages/CompteEvenements.jsx';
import AcademyEventsAdmin from '../../src/pages/admin/AcademyEventsAdmin.jsx';

const LANGS = ['fr', 'en', 'de', 'tr', 'ar', 'uk'];
const FULL = { slug: 'atelier-complet-abc123', kind: 'EVENT', status: 'published', title: 'Atelier complet', summary: 'Un atelier collectif pour comprendre les démarches en ligne.',
  body: 'Atelier gratuit.', translations: {}, organizerName: 'Association Exemple', startsAt: '2099-12-10T14:00:00.000Z', endsAt: '2099-12-10T16:00:00.000Z', venueName: 'Médiathèque',
  venueAddress: '1 rue de l’Exemple', venueCommune: 'Strasbourg', capacity: 10, remaining: 0, accessibilityFeatures: ['STEP_FREE_ACCESS'], accessibilityNote: null, registrationOpen: true,
  waitlistOpen: true, audience: 'ALL', sources: [] };
const LESSON = { slug: 'preparer-rdv-def456', kind: 'LESSON', status: 'published', title: 'Préparer un rendez-vous', summary: 'Les documents à réunir.', body: 'Texte de la page.', translations: {},
  audience: 'PRO', sources: [{ url: 'https://www.service-public.fr/particuliers/vosdroits/F2', title: 'Fiche Service-Public', sourceDate: '2026-10-01', verifiedAt: '2026-11-20' }] };
const reg = (itemId, status, extra = {}) => ({ itemId, status, accessibilityNeed: null, slug: `atelier-${status.toLowerCase()}`, title: `Atelier ${status}`, titles: {}, eventStatus: 'published',
  startsAt: '2099-12-10T14:00:00.000Z', endsAt: '2099-12-10T16:00:00.000Z', venueName: 'Médiathèque', venueCommune: 'Strasbourg', ...extra });
const MINE = { available: true, waitlist: true, registrations: [reg('11111111-1111-4111-8111-111111111111', 'WAITLISTED'),
  reg('33333333-3333-4333-8333-333333333333', 'OFFERED', { offerExpiresAt: '2099-12-09T10:00:00.000Z' }), reg('44444444-4444-4444-8444-444444444444', 'EXPIRED')] };
const IND = { available: true, waitlistMeasured: true, period: { from: '2025-12-01', to: '2027-03-01' }, values: { eventsHeld: 2, eventsUpcoming: 0, eventsCancelled: 1, placesOffered: 18,
  registrations: 15, fillRate: { numerator: 15, denominator: 18, value: 83.3 }, waitlistJoined: null, waitlistWaiting: 0, waitlistAccepted: 0, waitlistExpired: 0,
  accessibilityNeeds: { byCode: { FALC_MATERIALS: 5, LSF_INTERPRETATION: null }, publishedTotal: 5, masked: true }, attendanceRecorded: 1, attendanceNotRecorded: 1, registeredAttended: 4,
  noShow: 3, walkIn: 2, attendanceRate: { numerator: 4, denominator: 7, value: null }, lessonsPublished: { total: 3, byAudience: { ALL: 1, CITIZEN: 0, PRO: 2 } } } };

let routes = {};
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => 'application/json' }, json: async () => body, text: async () => JSON.stringify(body) });
let fetchSpy;
beforeEach(() => {
  routes = { '/api/events?kind=EVENT': { status: 200, body: { items: [FULL], communes: ['Strasbourg', 'Schiltigheim'] } }, '/api/events?kind=LESSON': { status: 200, body: { items: [LESSON] } },
    [`/api/events/${FULL.slug}`]: { status: 200, body: { item: FULL } }, [`/api/events/${LESSON.slug}`]: { status: 200, body: { item: LESSON } },
    '/api/citizen/events': { status: 200, body: { available: true, registrations: [] } }, '/api/admin/events': { status: 200, body: { items: [] } },
    '/api/admin/events?view=indicators': { status: 200, body: IND } };
  fetchSpy = vi.fn(async (url, init) => {
    if (init?.method === 'POST') return reply(201, { waitlisted: true, position: 1 });
    const r = routes[String(url)]; return r ? reply(r.status, r.body) : reply(404, { error: 'NOT_FOUND' });
  });
  globalThis.fetch = fetchSpy;
});
afterEach(async () => { cleanup(); vi.restoreAllMocks(); await setLanguage('fr', { persist: false }); });
afterAll(async () => { await setLanguage('fr', { persist: false }); });

const page = (path) => render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: [path] }, createElement(Routes, null,
  createElement(Route, { path: '/evenements', element: createElement(AcademyEvents, { kind: 'EVENT' }) }),
  createElement(Route, { path: '/academie', element: createElement(AcademyEvents, { kind: 'LESSON' }) }),
  createElement(Route, { path: '/evenements/:slug', element: createElement(AcademyEventDetail, { kind: 'EVENT' }) }),
  createElement(Route, { path: '/academie/:slug', element: createElement(AcademyEventDetail, { kind: 'LESSON' }) }),
  createElement(Route, { path: '/compte/evenements', element: createElement(CompteEvenements) }),
  createElement(Route, { path: '/admin/academie-evenements', element: createElement(AcademyEventsAdmin) })))));
const serious = async (container) => (await axe.run(container, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } }))
  .violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`);
const clean = (text) => { expect(text).not.toMatch(/undefined|\{\{|events:|compte:/); expect(claimsEntitlement(text)).toBe(false); };

describe('R12 X04 screens — six languages', () => {
  for (const lang of LANGS) {
    it(`${lang}: waiting list, offered place, sources, filters and indicators render, axe clean`, async () => {
      await setLanguage(lang, { persist: false });
      routes['/api/citizen/events'] = { status: 200, body: { available: true, registrations: [] } };
      let r = page(`/evenements/${FULL.slug}`);
      await screen.findByTestId('event-waitlist-explain');
      expect(screen.getByTestId('event-remaining').textContent).not.toMatch(/^\s*$/);
      expect(await serious(r.container), `${lang} detail`).toEqual([]); clean(r.container.textContent); cleanup();

      routes['/api/citizen/events'] = { status: 200, body: MINE };
      r = page('/compte/evenements');
      await screen.findByTestId('mine-offer');
      expect(screen.getAllByRole('button').length).toBeGreaterThanOrEqual(3);   // accept, decline, leave
      expect(await serious(r.container), `${lang} mine`).toEqual([]); clean(r.container.textContent); cleanup();

      r = page(`/academie/${LESSON.slug}`);
      await screen.findByTestId('academy-sources');
      expect(screen.getByRole('link', { name: 'Fiche Service-Public' })).toHaveAttribute('href', LESSON.sources[0].url);
      expect(screen.getByTestId('academy-audience')).toBeInTheDocument();
      expect(await serious(r.container), `${lang} lesson`).toEqual([]); clean(r.container.textContent); cleanup();

      r = page('/evenements');
      await screen.findByTestId('academy-filters');
      await screen.findByTestId('academy-items');
      expect(await serious(r.container), `${lang} filters`).toEqual([]); clean(r.container.textContent); cleanup();

      r = page('/admin/academie-evenements');
      const panel = await screen.findByTestId('academy-indicators');
      const show = panel.querySelector('button');
      fireEvent.click(show);
      await screen.findByTestId('academy-indicators-table');
      expect(screen.getByTestId('academy-indicators-needs').textContent).toContain('< 5');
      expect(await serious(r.container), `${lang} indicators`).toEqual([]); clean(r.container.textContent); cleanup();
    });
  }
});

describe('R12 X04 — the waiting-list request and the filters in the address', () => {
  it('joining the waiting list sends waitlist: true (and no need without one)', async () => {
    globalThis.document.cookie = '__csrf=r12uitesttoken0123456789';
    page(`/evenements/${FULL.slug}`);
    const form = await screen.findByTestId('event-register-form');
    fireEvent.submit(form);
    await waitFor(() => expect(fetchSpy.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true));
    const [, init] = fetchSpy.mock.calls.find(([, i]) => i?.method === 'POST');
    expect(JSON.parse(init.body)).toEqual({ action: 'register', slug: FULL.slug, waitlist: true });
    expect((await screen.findByTestId('event-waitlist-state')).textContent).toMatch(/liste d’attente/);
  });
  it('the filters of the address are sent to the API; an unknown key is not', async () => {
    routes['/api/events?kind=EVENT&commune=Strasbourg&feature=LSF_INTERPRETATION&available=1'] = { status: 200, body: { items: [], communes: ['Strasbourg'] } };
    page('/evenements?commune=Strasbourg&feature=LSF_INTERPRETATION&available=1&tracker=x');
    await screen.findByTestId('academy-empty');
    expect(fetchSpy.mock.calls.map(([u]) => String(u))).toContain('/api/events?kind=EVENT&commune=Strasbourg&feature=LSF_INTERPRETATION&available=1');
    expect(screen.getByTestId('academy-empty').textContent).toMatch(/filtres/);
  });
});
