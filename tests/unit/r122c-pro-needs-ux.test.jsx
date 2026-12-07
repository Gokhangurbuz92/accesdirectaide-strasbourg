// @vitest-environment jsdom
/**
 * R122-C — the READY items of docs/product/PRO_NEEDS_GAP_STUDY_R122.md: the reception breakdown and period, the agenda's filter-aware empty state and
 * reset, the directory's reset / print / empty hint, the institution space's retry and empty table rows, the guide's « daily tasks » section, and the
 * print stylesheet scoped to the action plan (it blanked every other printed page). No JSX in the body.
 */
import '@testing-library/jest-dom/vitest';
import fs from 'node:fs';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement as h } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const pro = vi.hoisted(() => ({ request: vi.fn(), list: vi.fn(), services: vi.fn() }));
vi.mock('@/api/pro-rdv-client', () => ({
  proRdvRequest: pro.request,
  proRdvClient: { appointments: { list: pro.list, decide: vi.fn(), update: vi.fn(), cancelLegacy: vi.fn() }, services: { list: pro.services }, settings: { get: vi.fn(async () => ({})) } },
  buildProAuthHeaders: () => ({}), getProToken: () => 'tok',
}));
vi.mock('@/lib/csrf', () => ({ csrfFetch: (...a) => globalThis.fetch(...a), getCsrfHeaders: () => ({}), ensureCsrfHeaders: async () => ({}) }));
vi.mock('@/components/SEO', () => ({ default: () => null }));

const { default: Reception } = await import('../../src/pages/pro/Reception.jsx');
const { default: ProAppointments } = await import('../../src/pages/pro/Appointments.jsx');
const { default: Directory } = await import('../../src/pages/pro/Directory.jsx');
const { default: InstitutionEspace } = await import('../../src/pages/institution/Espace.jsx');
const { default: ProGuide } = await import('../../src/pages/pro/Guide.jsx');

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); globalThis.sessionStorage.clear(); });

const overview = (days, total) => ({
  today: '2026-12-07', period: { from: '2026-11-08', to: '2026-12-07', days },
  todayCounts: { total: 0, anonymous: 0, identified: 0, byChannel: {}, byPurpose: {}, byUnit: {} },
  periodCounts: total ? { total, anonymous: total, identified: 0, byChannel: { RECEPTION_DESK: total }, byPurpose: { ORIENTATION: total - 2, DIGITAL_HELP: 2 }, byUnit: { _: total - 1, u1: 1 } }
    : { total: 0, anonymous: 0, identified: 0, byChannel: {}, byPurpose: {}, byUnit: {} },
  units: [{ id: 'u1', name: 'Site Nord', kind: 'SITE' }], channels: ['RECEPTION_DESK'], purposes: ['ORIENTATION', 'DIGITAL_HELP'], corrections: ['ENTERED_TWICE'],
  identified: { available: false },
});

describe('reception: the activity of the accueil by purpose, place and site, over 7 / 30 / 90 days', () => {
  it('shows the breakdown tables (largest first) and asks the server again when the period changes', async () => {
    pro.request.mockImplementation(async (_u, o) => overview(o.query.days, o.query.days === 90 ? 40 : 12));
    render(h(Reception));
    const tables = await screen.findAllByTestId('reception-breakdown');
    expect(tables).toHaveLength(3);
    const purpose = within(tables[0]).getAllByRole('row').slice(1).map((r) => r.textContent);
    expect(purpose).toEqual(['Orientation10', 'Aide numérique2']);
    expect(within(tables[2]).getByText('Toute la structure')).toBeInTheDocument();
    expect(within(tables[2]).getByText('Site Nord')).toBeInTheDocument();
    expect(pro.request).toHaveBeenLastCalledWith('/api/pro/reception', { query: { days: 30 } });
    fireEvent.change(screen.getByTestId('reception-period'), { target: { value: '90' } });
    await waitFor(() => expect(screen.getByTestId('reception-period-total')).toHaveTextContent('40'));
    expect(pro.request).toHaveBeenLastCalledWith('/api/pro/reception', { query: { days: 90 } });
  });
  it('an empty period says so instead of empty tables', async () => {
    pro.request.mockResolvedValue(overview(30, 0));
    render(h(Reception));
    expect(await screen.findByTestId('reception-empty')).toHaveTextContent('Aucun passage compté');
    expect(screen.queryByTestId('reception-breakdown')).toBeNull();
  });
});

describe('agenda: an empty result caused by a filter says so and offers a reset', () => {
  it('status filter with no result → « ne correspond à ces filtres » + reset back to the default view', async () => {
    pro.services.mockResolvedValue([]);
    pro.list.mockResolvedValue({ items: [], totalPages: 1 });
    render(h(MemoryRouter, null, h(ProAppointments)));
    await waitFor(() => expect(pro.list).toHaveBeenCalled());
    expect(await screen.findByText('Aucun rendez-vous sur cette période.')).toBeInTheDocument();
    const status = screen.getAllByRole('combobox')[1];
    fireEvent.change(status, { target: { value: status.querySelectorAll('option')[1].value } });
    expect(await screen.findByTestId('pro-agenda-empty-filtered')).toHaveTextContent('ne correspond à ces filtres');
    fireEvent.click(within(screen.getByTestId('pro-agenda-empty-filtered')).getByRole('button', { name: 'Réinitialiser les filtres' }));
    expect(await screen.findByText('Aucun rendez-vous sur cette période.')).toBeInTheDocument();
    expect(pro.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: undefined }));
  });
});

describe('directory: reset, print, empty hint', () => {
  const service = { id: 's1', name: 'Service QA', summary: null, address: null, phone: null, email: null, openingHours: null, audiences: [], stepFreeAccess: false, verifiedAt: null, sourceUrl: null };
  it('a search with no result gives a hint and a reset; a list can be printed', async () => {
    pro.request.mockImplementation(async (_u, o) => ({ total: o.query.q ? 0 : 1, pageSize: 20, collaboration: [], services: o.query.q ? [] : [service] }));
    const print = vi.fn(); vi.stubGlobal('print', print);
    render(h(MemoryRouter, null, h(Directory)));
    fireEvent.click(await screen.findByTestId('directory-print'));
    expect(print).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('directory-reset')).toBeNull();
    fireEvent.change(screen.getByLabelText('Nom ou description'), { target: { value: 'zzz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rechercher' }));
    expect(await screen.findByTestId('directory-empty')).toHaveTextContent('effacez la recherche');
    expect(screen.queryByTestId('directory-print')).toBeNull();
    fireEvent.click(screen.getByTestId('directory-reset'));
    expect(await screen.findByText('Service QA')).toBeInTheDocument();
    expect(screen.getByLabelText('Nom ou description')).toHaveValue('');
  });
});

describe('institution space: a failed read offers a retry; empty tables say so', () => {
  const json = (status, body) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => body });
  const space = () => render(h(HelmetProvider, null, h(MemoryRouter, null, h(InstitutionEspace))));
  it('500 → alert + « Réessayer » (not « Chargement… » for ever); the retry loads the tables, whose empty state is written', async () => {
    globalThis.sessionStorage.setItem('institution_token', 'tok');
    let fail = true;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/institution/me') return fail ? json(500, {}) : json(200, { organisation: 'QA', territory: 'Bas-Rhin', temporaryPassword: false });
      if (url === '/api/institution/observatoire') return json(200, { window: { from: '2026-07-01', to: '2026-10-01' }, totals: { sent: 0, unmet: 0, outOfScope: 0 }, byNeed: [], byCommune: [], methodology: {} });
      return json(404, {});
    }));
    space();
    expect(await screen.findByTestId('institution-problem')).toHaveTextContent('Chargement impossible');
    fail = false;
    fireEvent.click(screen.getByTestId('institution-retry'));
    expect(await screen.findByTestId('institution-by-need-empty')).toHaveTextContent('Aucune valeur publiée');
    expect(screen.getByTestId('institution-by-commune-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('institution-problem')).toBeNull();
    expect(screen.getByTestId('institution-print')).toBeInTheDocument();
  });
});

describe('guide: daily tasks mapped to their screens', () => {
  it('the « missions » section lists six tasks and never links a module the beta keeps closed', () => {
    render(h(HelmetProvider, null, h(MemoryRouter, { initialEntries: ['/pro/guide-public'] }, h(ProGuide, { publicView: true }))));
    const sec = screen.getByTestId('pro-guide-section-missions');
    expect(within(sec).getAllByTestId('pro-guide-step')).toHaveLength(6);
    expect(sec.querySelector('a[href^="/pro/orientations"]')).toBeNull();
  });
});

describe('print stylesheet', () => {
  it('the action-plan print rule only applies to a page that has the plan (it blanked every other printed page)', () => {
    const css = fs.readFileSync('src/index.css', 'utf8');
    expect(css).not.toMatch(/^\s*body \* \{ visibility: hidden/m);
    expect(css).toMatch(/body:has\(#action-plan\) \* \{ visibility: hidden !important; \}/);
  });

  it('the plan itself stays visible when printed: its visible rule out-specifies the :has() hiding rule (DTA-B10 regression)', () => {
    const css = fs.readFileSync('src/index.css', 'utf8');
    expect(css).toMatch(/body:has\(#action-plan\) #action-plan, body:has\(#action-plan\) #action-plan \* \{ visibility: visible !important; \}/);
    expect(css).not.toMatch(/^\s*#action-plan, #action-plan \* \{ visibility: visible/m);
  });
});
