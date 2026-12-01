// @vitest-environment jsdom
/**
 * R12 — the collective-action waiting list (ADR R12-x04-b17 open item 5) on both sides, six languages, axe clean (serious / critical):
 *   professional  /pro/actions-collectives shows the offered / waiting counts, the list IN ORDER without any person (rank, state, joining time, offer
 *                 deadline, lapsed offer), and « offer the freed places now » (POST settle_waitlist) for a responsible member; every result is announced
 *                 (role=status); while pro.collective_actions is closed the truthful « pas encore ouverte » notice is shown and nothing else is read;
 *                 without migration 0068 the page keeps saying the waiting list is not available.
 *   citizen       « Mes événements » and the event page show the person's rank on the waiting list (accept / decline / leave are in r12-x04-ui).
 * No JSX here.
 */
import '@testing-library/jest-dom/vitest';
import axe from 'axe-core';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimsEntitlement } from '../../api/lib/entitlementWording.js';
import { setLanguage } from '../../src/i18n/index.js';

const calls = [];
let answer;
vi.mock('../../src/api/pro-rdv-client.js', () => ({ proRdvRequest: vi.fn(async (path, o = {}) => { calls.push({ path, ...o }); return answer(o); }) }));
const { default: CollectiveActions } = await import('../../src/pages/pro/CollectiveActions.jsx');
const { default: CompteEvenements } = await import('../../src/pages/CompteEvenements.jsx');
const { default: AcademyEventDetail } = await import('../../src/pages/AcademyEventDetail.jsx');

const LANGS = ['fr', 'en', 'de', 'tr', 'ar', 'uk'];
const ID = '11111111-1111-4111-8111-111111111111';
const ACTIVITY = { id: ID, status: 'published', title: 'Atelier budget', summary: '', body: '', startsAt: '2099-12-10T14:00:00.000Z', endsAt: '2099-12-10T16:00:00.000Z',
  registrationClosesAt: null, venueName: 'Salle 1', venueAddress: '1 rue', venueCommune: 'Strasbourg', capacity: 2, accessibilityFeatures: ['STEP_FREE_ACCESS'], accessibilityNote: null,
  reviewNote: null, statusNote: null, slug: 'atelier-budget-abc', programmeCode: 'BUDGET', seriesLabel: null, registrationMode: 'ONLINE', responsible: [{ id: 'p1', label: 'Membre A' }],
  counts: { capacity: 2, registered: 1, offered: 1, waitlisted: 2, remaining: 0, needs: {} }, attendance: null, canEdit: true, problems: [] };
const LIST = (available = true) => ({ activities: [ACTIVITY], programmes: ['BUDGET'], registrationModes: ['ONLINE', 'ON_SITE_ONLY'], accessibilityFeatures: ['STEP_FREE_ACCESS'], accessibilityNeeds: [],
  staff: [{ id: 'p1', label: 'Membre A' }], isAdmin: true, waitlist: { available } });
const WAITLIST = { id: ID, offerHours: 24, canEdit: true, counts: ACTIVITY.counts, entries: [
  { rank: 1, state: 'OFFERED', joinedAt: '2099-12-01T09:00:00.000Z', offerExpiresAt: '2099-12-02T09:00:00.000Z' },
  { rank: 2, state: 'LAPSED', joinedAt: '2099-12-01T09:05:00.000Z', offerExpiresAt: '2099-12-01T12:00:00.000Z' },
  { rank: 3, state: 'WAITING', joinedAt: '2099-12-01T10:00:00.000Z', offerExpiresAt: null }] };

const serious = async (container) => (await axe.run(container, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } }))
  .violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`);
const clean = (text) => { expect(text).not.toMatch(/undefined|\{\{|collective:|events:|NaN/); expect(claimsEntitlement(text)).toBe(false); };
const proPage = () => render(createElement(MemoryRouter, null, createElement(CollectiveActions)));

beforeEach(() => {
  calls.length = 0;
  answer = (o) => {
    if (o.method === 'POST') return { id: ID, expired: 1, offered: 1 };
    return o.query?.view === 'waitlist' ? WAITLIST : LIST(true);
  };
});
afterEach(async () => { cleanup(); await setLanguage('fr', { persist: false }); });
afterAll(async () => { await setLanguage('fr', { persist: false }); });

describe('professional side — the waiting list of a collective action', () => {
  for (const lang of LANGS) {
    it(`${lang}: counts, the list in order without any person, settle; announced; axe clean`, async () => {
      await setLanguage(lang, { persist: false });
      const r = proPage();
      const panel = await screen.findByTestId('collective-waitlist');
      expect(screen.getByTestId('collective-count-offered').textContent).toBe('1');
      expect(screen.getByTestId('collective-count-waitlisted').textContent).toBe('2');
      const show = within(panel).getByRole('button');
      expect(show).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(show);
      const list = await screen.findByTestId('collective-waitlist-entries');
      expect(show).toHaveAttribute('aria-expanded', 'true');
      const items = within(list).getAllByRole('listitem');
      expect(items).toHaveLength(3);
      expect(items[0].textContent).toMatch(/1/);
      expect(items.map((li) => li.className.includes('ada-info') ? 'OFFERED' : li.className.includes('ada-warning') ? 'LAPSED' : 'WAITING')).toEqual(['OFFERED', 'LAPSED', 'WAITING']);
      // announced, and never a name or a need
      await waitFor(() => expect(within(panel).getAllByRole('status')[0].textContent).toMatch(/3/));
      expect(list.textContent).not.toMatch(/Membre|@|FALC|LSF/);
      expect(calls.find((c) => c.query?.view === 'waitlist')).toMatchObject({ path: '/api/pro/collective', query: { view: 'waitlist', id: ID } });
      fireEvent.click(within(panel).getAllByRole('button').at(-1));
      await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
      expect(calls.find((c) => c.method === 'POST').body).toEqual({ action: 'settle_waitlist', id: ID });
      await waitFor(() => expect(within(panel).getAllByRole('status')[0].textContent).toMatch(/1.*1/));
      expect(await serious(r.container), lang).toEqual([]);
      clean(r.container.textContent);
    });
  }

  it('a member who is not responsible sees the list but not the settle button', async () => {
    answer = (o) => (o.query?.view === 'waitlist' ? { ...WAITLIST, canEdit: false } : LIST(true));
    proPage();
    const panel = await screen.findByTestId('collective-waitlist');
    fireEvent.click(within(panel).getByRole('button'));
    await screen.findByTestId('collective-waitlist-entries');
    expect(within(panel).getAllByRole('button')).toHaveLength(1);
  });

  it('an empty waiting list is said, not shown as an empty table', async () => {
    answer = (o) => (o.query?.view === 'waitlist' ? { ...WAITLIST, entries: [] } : LIST(true));
    proPage();
    const panel = await screen.findByTestId('collective-waitlist');
    fireEvent.click(within(panel).getByRole('button'));
    await waitFor(() => expect(within(panel).getAllByRole('status')[0].textContent).toMatch(/Personne n’est en liste d’attente/));
    expect(screen.queryByTestId('collective-waitlist-entries')).toBeNull();
  });

  it('without migration 0068: no panel, and the page says the waiting list is not available', async () => {
    answer = () => LIST(false);
    proPage();
    await screen.findByTestId('collective-waitlist-note');
    expect(screen.getByTestId('collective-waitlist-note').textContent).toMatch(/pas encore disponible/);
    expect(screen.queryByTestId('collective-waitlist')).toBeNull();
    expect(screen.queryByTestId('collective-count-waitlisted')).toBeNull();
  });

  it('while pro.collective_actions is closed: the truthful « not open yet » notice, nothing else read', async () => {
    answer = () => { throw Object.assign(new Error('closed'), { status: 503, payload: { code: 'CAPABILITY_NOT_OPEN' } }); };
    proPage();
    await waitFor(() => expect(globalThis.document.body.textContent).toMatch(/pas encore ouverte/i));
    expect(screen.queryByTestId('collective-waitlist')).toBeNull();
    expect(calls.every((c) => c.query?.view === 'list')).toBe(true);
  });
});

describe('citizen side — the person sees her rank on the waiting list', () => {
  const reg = { itemId: ID, status: 'WAITLISTED', position: 2, accessibilityNeed: null, slug: 'atelier-budget-abc', title: 'Atelier budget', titles: {}, eventStatus: 'published',
    startsAt: '2099-12-10T14:00:00.000Z', endsAt: '2099-12-10T16:00:00.000Z', venueName: 'Salle 1', venueCommune: 'Strasbourg', waitlistedAt: '2099-12-01T10:00:00.000Z' };
  const EVENT = { slug: 'atelier-budget-abc', kind: 'EVENT', status: 'published', title: 'Atelier budget', summary: 'Un atelier.', body: 'Atelier.', translations: {}, organizerName: 'Structure',
    startsAt: '2099-12-10T14:00:00.000Z', endsAt: '2099-12-10T16:00:00.000Z', venueName: 'Salle 1', venueAddress: '1 rue', venueCommune: 'Strasbourg', capacity: 2, remaining: 0,
    accessibilityFeatures: ['STEP_FREE_ACCESS'], accessibilityNote: null, registrationOpen: true, waitlistOpen: true, audience: 'ALL', sources: [] };
  let mine;
  beforeEach(() => {
    mine = { available: true, waitlist: true, registrations: [reg] };
    globalThis.fetch = vi.fn(async (url, init) => {
      const json = (status, body) => ({ ok: status < 300, status, headers: { get: () => 'application/json' }, json: async () => body, text: async () => JSON.stringify(body) });
      if (init?.method === 'POST') return json(201, { waitlisted: true, position: 4, itemId: ID });
      if (String(url) === '/api/citizen/events') return json(200, mine);
      if (String(url) === `/api/events/${EVENT.slug}`) return json(200, { item: EVENT });
      return json(404, { error: 'NOT_FOUND' });
    });
  });
  const page = (path) => render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: [path] }, createElement(Routes, null,
    createElement(Route, { path: '/compte/evenements', element: createElement(CompteEvenements) }),
    createElement(Route, { path: '/evenements/:slug', element: createElement(AcademyEventDetail, { kind: 'EVENT' }) })))));

  for (const lang of LANGS) {
    it(`${lang}: « Mes événements » and the event page give the rank; axe clean`, async () => {
      await setLanguage(lang, { persist: false });
      let r = page('/compte/evenements');
      expect((await screen.findByTestId('mine-position')).textContent).toMatch(/2/);
      expect(await serious(r.container), `${lang} mine`).toEqual([]); clean(r.container.textContent); cleanup();
      r = page(`/evenements/${EVENT.slug}`);
      expect((await screen.findByTestId('event-waitlist-position')).textContent).toMatch(/2/);
      expect(screen.getByTestId('event-waitlist-state')).toHaveAttribute('role', 'status');
      expect(await serious(r.container), `${lang} detail`).toEqual([]); clean(r.container.textContent);
    });
  }

  it('joining the waiting list announces the rank the server gave', async () => {
    mine = { available: true, waitlist: true, registrations: [] };
    globalThis.document.cookie = '__csrf=r12uitesttoken0123456789';
    page(`/evenements/${EVENT.slug}`);
    fireEvent.submit(await screen.findByTestId('event-register-form'));
    const state = await screen.findByTestId('event-waitlist-state');
    expect(state).toHaveAttribute('role', 'status');
    expect(screen.getByTestId('event-waitlist-position').textContent).toMatch(/4/);
  });
});
