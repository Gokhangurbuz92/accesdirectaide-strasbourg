// @vitest-environment jsdom
/**
 * R11 UX / accessibility review (directive D3 §27; e2e-r11/r11-surfaces.spec.mjs is the real-browser counterpart) — regression tests of the fixes:
 *   AUD-301  /structures/comparer is an application page under the record rewrite: 200 + its own title, never « Page introuvable » + 404
 *   AUD-302  the contradiction register, closed by default (API 404), says it is not open yet — not « could not be loaded »; a real failure still alerts
 *   AUD-303  a select never forces horizontal scrolling at 320 px (base rule select { max-width: 100% })
 *   AUD-304  the R11 allocation, operations and source-quality screens use the Blueprint Trust tokens, not raw neutral / danger / action palette classes
 *   AUD-305  the allocation settings' service checkboxes are spaced for WCAG 2.5.8 (24 px rows)
 *   AUD-306  a failed read of the administrator's recovery-code state is said as such, never « Aucun code de secours »
 *   AUD-307  /structures/comparer: a failed read alerts, never « choose at least two places »
 *   AUD-308  the document print view keeps its h1 while loading and on error
 *   AUD-309  the professional directory marks the producers' French texts lang="fr" (WCAG 3.1.2)
 *   AUD-310  « Organisation interne »: the template wizard does not take the focus when the page opens (WCAG 2.4.3)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/components/SEO', () => ({ default: () => null }));
const recoveryStatus = vi.fn(); const structureFilter = vi.fn(); const proRdvRequest = vi.fn();
vi.mock('@/api/client', async (orig) => {
  const real = await orig();
  return { ...real, apiClient: { ...real.apiClient, auth: { ...real.apiClient.auth, adminRecoveryCodesStatus: (...a) => recoveryStatus(...a) } },
    client: { ...real.client, entities: { ...real.client.entities, Structure: { ...real.client.entities.Structure, filter: (...a) => structureFilter(...a) } } } };
});
vi.mock('@/api/pro-rdv-client', () => ({ proRdvRequest: (...a) => proRdvRequest(...a) }));
const ROOT = path.resolve(__dirname, '../..');
afterEach(() => { cleanup(); vi.unstubAllGlobals(); recoveryStatus.mockReset(); structureFilter.mockReset(); proRdvRequest.mockReset(); });

describe('AUD-301 — application pages under a record section', () => {
  it('/structures/comparer answers 200 with its own title and noindex, without reading the database', async () => {
    const { pageHead, appPage, renderPage } = await import('../../api/_services/page-head.js');
    expect(appPage('structures', 'comparer')).toBeTruthy();
    expect(appPage('aides', 'comparer')).toBeNull();
    const db = { select: () => { throw new Error('no database read for an application page'); } };
    const h = await pageHead({ db, pathname: '/structures/comparer', origin: 'https://example.test' });
    expect(h).toMatchObject({ status: 200, robots: 'noindex, follow', canonical: null });
    expect(h.title).toMatch(/^Comparer des lieux d’accueil — AccesDirectAide$/);
    const html = renderPage('<html><head><title>x</title></head><body><div id="root"></div></body></html>', h);
    expect(html).not.toMatch(/Page introuvable/);
  });
  it('an unknown structure slug is still a 404', async () => {
    const { pageHead } = await import('../../api/_services/page-head.js');
    const chain = { from: () => chain, where: () => chain, limit: async () => [] };
    const h = await pageHead({ db: { select: () => chain }, pathname: '/structures/lieu-inconnu', origin: 'https://example.test' });
    expect(h.status).toBe(404);
  });
});

describe('AUD-302 — contradiction register states', () => {
  const mount = async () => {
    const { default: ContradictionsRegister } = await import('../../src/pages/ContradictionsRegister.jsx');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, null, createElement(ContradictionsRegister))));
  };
  it('closed (404): a status says it is not open yet, no alert, one request (no retry)', async () => {
    const f = vi.fn(async () => ({ ok: false, status: 404, json: async () => ({ error: 'Not found' }) }));
    vi.stubGlobal('fetch', f);
    await mount();
    await waitFor(() => expect(screen.getByTestId('contradictions-closed').textContent).toMatch(/pas encore ouvert/));
    expect(screen.getByTestId('contradictions-closed').getAttribute('role')).toBe('status');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('R12.2 audit A-01: the restricted beta refusal (503 PUBLIC_BETA_RESTRICTED, live Production) is the closed state, not a failure', async () => {
    const f = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({ error: 'PUBLIC_BETA_RESTRICTED' }) }));
    vi.stubGlobal('fetch', f);
    await mount();
    await waitFor(() => expect(screen.getByTestId('contradictions-closed').textContent).toMatch(/pas encore ouvert/));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('a real failure (503) still raises an alert', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })));
    await mount();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/n’a pas pu être chargé/), { timeout: 8000 });
    expect(screen.queryByTestId('contradictions-closed')).toBeNull();
  }, 10000);
  it('the closed-state sentence exists in the five target languages', () => {
    for (const l of ['en', 'de', 'tr', 'uk', 'ar']) {
      const j = JSON.parse(fs.readFileSync(path.join(ROOT, `src/i18n/locales/${l}/journey.json`), 'utf8'));
      expect(String(j['contradictions.closed'] || '').trim().length, l).toBeGreaterThan(5);
    }
  });
});

describe('AUD-303 — select reflow', () => {
  it('the base layer bounds every select to its container', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
    expect(css).toMatch(/@layer base \{\s*select \{ max-width: 100%; \}/);
  });
  it('case detail (assign, status) and documents list (type, state) selects are bounded by their row', () => {
    const cases = fs.readFileSync(path.join(ROOT, 'src/pages/pro/Cases.jsx'), 'utf8');
    for (const id of ['pro-case-assign', 'pro-case-status-select']) expect(cases).toMatch(new RegExp(`data-testid="${id}" className="max-w-full `));
    const docs = fs.readFileSync(path.join(ROOT, 'src/pages/pro/CaseDocumentsList.jsx'), 'utf8');
    expect(docs).toMatch(/const ctl = 'w-full max-w-full /);
    expect((docs.match(/<label className="min-w-0 max-w-full space-y-1 text-sm">/g) || []).length).toBe(2);
  });
  it('« Mes accompagnements »: the answer selects (a sentence as first option) fill and never exceed their row', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/pages/CompteAccompagnements.jsx'), 'utf8');
    const selects = src.match(/<select className="[^"]*"/g) || [];
    expect(selects.length).toBeGreaterThanOrEqual(2);
    for (const x of selects) expect(x).toMatch(/w-full max-w-full/);
  });
});

describe('AUD-304 — Blueprint Trust tokens on the R11 screens', () => {
  const FILES = ['src/components/rdv/AllocationQueuePanel.jsx', 'src/components/rdv/AllocationSettingsPanel.jsx', 'src/components/rdv/AllocationWhyPanel.jsx',
    'src/components/rdv/BookingAlternatives.jsx', 'src/components/rdv/RequestActionsPanel.jsx', 'src/components/rdv/RequestAnswerPanel.jsx', 'src/components/rdv/WaitlistPanel.jsx',
    'src/pages/admin/OpsOverview.jsx', 'src/pages/admin/RecoveryCodes.jsx', 'src/pages/admin/SourceQualityPanel.jsx', 'src/pages/pro/Cases.jsx'];
  // neutral text / lines / surfaces, danger and action colours have tokens (ada-ink, ada-ink-2, ada-line, ada-line-strong, ada-sunken, ada-danger,
  // ada-danger-soft, ada-action, ada-action-soft, ada-link); status tones (amber, emerald, sky) have none yet and are not checked here
  const RAW = /(?<![\w-])(?:bg|text|border|ring)-(?:slate|gray|red|rose|indigo)-\d{2,3}(?![\w-])/g;
  for (const f of FILES) {
    it(`${path.basename(f)} has no raw neutral / danger / action palette class`, () => {
      expect(fs.readFileSync(path.join(ROOT, f), 'utf8').match(RAW) || []).toEqual([]);
    });
  }
});

describe('AUD-305 — allocation checkboxes target size', () => {
  it('every service checkbox row of the team matrix is at least 24 px high', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/components/rdv/AllocationSettingsPanel.jsx'), 'utf8');
    const rows = src.match(/<label (?:key=\{s\.id\} )?className="[^"]*"><input type="checkbox" disabled=\{disabled\} checked=\{cfg\./g) || [];
    expect(rows.length).toBe(2);
    for (const r of rows) expect(r).toMatch(/min-h-6/);
  });
  it('the capacity number inputs of the team matrix are at least 24 px high', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/components/rdv/AllocationSettingsPanel.jsx'), 'utf8');
    const inputs = src.match(/<input type="number" min=\{0\} className="[^"]*"/g) || [];
    expect(inputs.length).toBe(2);
    for (const i of inputs) expect(i).toMatch(/min-h-6/);
  });
});

describe('AUD-306 — recovery-code state', () => {
  it('a failed read alerts and never says there is no code', async () => {
    recoveryStatus.mockRejectedValue(new Error('503'));
    const { default: RecoveryCodesCard } = await import('../../src/pages/admin/RecoveryCodes.jsx');
    render(createElement(RecoveryCodesCard));
    await waitFor(() => expect(screen.getByTestId('admin-recovery-load-failed').getAttribute('role')).toBe('alert'));
    expect(screen.queryByText(/Aucun code de secours/)).toBeNull();
  });
  it('a successful read still shows the count', async () => {
    recoveryStatus.mockResolvedValue({ issued: true, remaining: 7, issuedAt: '2026-11-30T10:00:00Z' });
    const { default: RecoveryCodesCard } = await import('../../src/pages/admin/RecoveryCodes.jsx');
    render(createElement(RecoveryCodesCard));
    await waitFor(() => expect(screen.getByText(/7 code/)).toBeTruthy());
    expect(screen.queryByTestId('admin-recovery-load-failed')).toBeNull();
  });
});

describe('AUD-307 — comparison read failure', () => {
  it('alerts instead of asking to choose two places', async () => {
    structureFilter.mockRejectedValue(new Error('503'));
    const { default: StructureCompare } = await import('../../src/pages/StructureCompare.jsx');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, { initialEntries: ['/structures/comparer?ids=a1,b2'] }, createElement(StructureCompare))));
    await waitFor(() => expect(screen.getByTestId('compare-failed').getAttribute('role')).toBe('alert'));
    expect(screen.queryByTestId('compare-empty')).toBeNull();
  });
});

describe('AUD-308 — print view title on every state', () => {
  it('the error state has one h1 and an alert', async () => {
    proRdvRequest.mockRejectedValue(Object.assign(new Error('x'), { payload: { message: 'Trop de demandes.' } }));
    const { MemoryRouter: MR, Routes, Route } = await import('react-router-dom');
    const { default: CaseDocumentPrint } = await import('../../src/pages/pro/CaseDocumentPrint.jsx');
    render(createElement(MR, { initialEntries: ['/pro/dossiers/documents/v1/imprimer'] }, createElement(Routes, null,
      createElement(Route, { path: '/pro/dossiers/documents/:versionId/imprimer', element: createElement(CaseDocumentPrint) }))));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Trop de demandes/));
    expect(globalThis.document.querySelectorAll('h1').length).toBe(1);
  });
});

describe('AUD-309 — language of parts in the professional directory', () => {
  it('name, summary, address, hours and audiences of a record carry lang="fr"', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/pages/pro/Directory.jsx'), 'utf8');
    for (const v of ['{s.name}', '{s.summary}', '{s.address}', '{s.openingHours}', "{s.audiences.join(', ')}"]) {
      const i = src.indexOf(`>${v}<`); expect(i, v).toBeGreaterThan(0);
      expect(src.slice(src.lastIndexOf('<', i), i), v).toMatch(/lang="fr"/);
    }
  });
});

describe('AUD-310 — template wizard focus on page load', () => {
  it('opening the setup step leaves the focus where it was (no jump past the skip link and the navigation)', async () => {
    const { default: TemplateWizard } = await import('../../src/components/pro/org/TemplateWizard.jsx');
    const before = globalThis.document.createElement('button'); globalThis.document.body.appendChild(before); before.focus();
    render(createElement(TemplateWizard, { overview: { canEdit: true }, library: { templates: [{ key: 'ccas', fr: 'CCAS', description: 'x', units: [], services: [] }], functions: [] }, onApplied: () => {}, goTo: () => {} }));
    expect(screen.getByRole('heading', { level: 2 })).toBeTruthy();
    expect(globalThis.document.activeElement).toBe(before);
    before.remove();
  });
});
