// @vitest-environment jsdom
/**
 * R12 — open findings of the 01/12/2026 audit (CONTROL/master/completion/AUDIT_2026-12-01/AUDIT_REGISTER.csv):
 *   AUD-311  Blueprint Trust status tokens (ada-warning / ada-success / ada-info + -soft; light, dark, high contrast) replace the raw amber / emerald / sky
 *   AUD-312  pro dashboard: the h1 comes first and there is one set of counters (« Mon bureau du jour », the referral counters as tiles of it)
 *   AUD-313  per-member read budget sized on the reads the R11 screens really make (measured here by rendering them), the limiter kept
 *   AUD-315  the footer reserves the height of the floating « Masquer l’écran » / assistant buttons below md
 *   AUD-316  the dashboard does not request /api/pro/team for a member who is not an administrator
 * No JSX in the body.
 */
import '@testing-library/jest-dom/vitest';
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProLayout from '../../src/pages/pro/ProLayout.jsx';
import ProDashboard from '../../src/pages/pro/Dashboard.jsx';
import ProWorkspace from '../../src/pages/pro/Workspace.jsx';
import ProCases from '../../src/pages/pro/Cases.jsx';
import ProCaseDocumentsList from '../../src/pages/pro/CaseDocumentsList.jsx';
import ProAppointments from '../../src/pages/pro/Appointments.jsx';
import ProRdvLayout from '../../src/pages/pro/RdvLayout.jsx';
import ProCaseReview from '../../src/pages/pro/CaseReview.jsx';
import ProStructure from '../../src/pages/pro/Structure.jsx';
import ProTasks from '../../src/pages/pro/Tasks.jsx';

vi.mock('@/components/OnboardingTour', () => ({ default: () => null }));
const ROOT = path.resolve(__dirname, '../..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const MODULES = Object.fromEntries(['cases', 'referrals', 'selections', 'dossiers', 'agenda', 'outlook', 'video', 'messages', 'team', 'structure', 'reports', 'regional',
  'audit', 'employment', 'assist', 'socialReferrals', 'workspace', 'organisation', 'allocation', 'pilotage', 'reception', 'collective', 'caseReview', 'resources'].map((k) => [k, true]));
// an answer every screen can render: arrays are empty, any field read is another such answer (so a screen loads all it would load, without content)
const any = () => new Proxy([], { get: (t, k) => (typeof k === 'symbol' || k in t ? Reflect.get(t, k) : ['then', 'toJSON', 'error', 'message', 'ok', 'nextCursor', 'cursor'].includes(k) ? undefined : any()) });
// a screen that spreads its answer into its state needs real fields (a proxy has no own keys)
const BASE = { '/api/pro/structure': { structure: null, proposals: [], canPropose: false, fields: [] } };
let calls; let role; let answers;
beforeEach(() => {
  calls = []; role = 'STRUCTURE_ADMIN'; answers = { ...BASE };
  globalThis.localStorage.setItem('pro_token', 't'); globalThis.localStorage.setItem('ada_onboarding_done', '1');
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    const u = String(url); calls.push(`${String(init?.method || 'GET').toUpperCase()} ${u}`);
    if (u.startsWith('/api/pro/me')) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ user: { id: 'u', email: 'a@example.test', role, structureId: 's' }, session: { mfa: true, mfaRequired: true }, modules: MODULES }) };
    const fixed = Object.entries(answers).find(([p]) => u.startsWith(p));
    const body = fixed ? fixed[1] : any();
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => body, text: async () => JSON.stringify(fixed ? body : {}) };
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); globalThis.localStorage.clear(); });
const pro = (p) => render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: [p] },
  createElement(Routes, null, createElement(Route, { path: '/pro', element: createElement(ProLayout) },
    createElement(Route, { path: 'dashboard', element: createElement(ProDashboard) }),
    createElement(Route, { path: 'espace-de-travail', element: createElement(ProWorkspace) }),
    createElement(Route, { path: 'dossiers', element: createElement(ProCases) }),
    createElement(Route, { path: 'dossiers/documents', element: createElement(ProCaseDocumentsList) }),
    createElement(Route, { path: 'dossiers/:id', element: createElement(ProCases) }),
    createElement(Route, { path: 'rdv', element: createElement(ProRdvLayout) }, createElement(Route, { path: 'agenda', element: createElement(ProAppointments) })),
    createElement(Route, { path: 'reunions', element: createElement(ProCaseReview) }),
    createElement(Route, { path: 'structure', element: createElement(ProStructure) }),
    createElement(Route, { path: 'taches', element: createElement(ProTasks) }))))));
/** waits until no new request has been made for 300 ms (the screen has loaded everything it loads by itself) */
async function settle() {
  let n = -1;
  for (let i = 0; i < 40 && n !== calls.length; i += 1) { n = calls.length; await new Promise((r) => setTimeout(r, 300)); }
}

describe('AUD-311 — Blueprint Trust status tokens', () => {
  const css = read('src/styles/tokens.css'); const tw = read('tailwind.config.js');
  const block = (selector) => css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));
  const rgb = (blk, name) => blk.match(new RegExp(`--ada-${name}:\\s*(\\d+) (\\d+) (\\d+);`))?.slice(1).map(Number);
  const lum = (c) => { const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const THEMES = { light: ':root {', dark: ':root:is(.dark, .dark-mode) {', highContrast: ':root.high-contrast:not(.dark):not(.dark-mode) {' };

  for (const [theme, selector] of Object.entries(THEMES)) {
    it(`${theme}: each status text reads at AA (≥ 4.5:1) on its soft background, the surface and the canvas`, () => {
      const blk = block(selector); const base = block(THEMES.light); const dark = block(THEMES.dark);
      const surfaceOf = (n) => rgb(blk, n) || (theme === 'highContrast' ? rgb(base, n) : null) || rgb(theme === 'dark' ? dark : base, n);
      for (const tone of ['warning', 'success', 'info']) {
        const text = rgb(blk, tone); const soft = rgb(blk, `${tone}-soft`);
        expect(text, `${theme} --ada-${tone}`).toBeTruthy(); expect(soft, `${theme} --ada-${tone}-soft`).toBeTruthy();
        for (const bg of [soft, surfaceOf('surface'), surfaceOf('canvas')]) expect(ratio(text, bg), `${theme} ${tone}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
  it('tailwind maps the six tokens like the other ada-* colours', () => {
    for (const n of ['warning', 'warning-soft', 'success', 'success-soft', 'info', 'info-soft']) expect(tw).toContain(`'rgb(var(--ada-${n}) / <alpha-value>)'`);
  });
  const FILES = ['src/components/rdv/AllocationQueuePanel.jsx', 'src/components/rdv/AllocationSettingsPanel.jsx', 'src/components/rdv/AllocationWhyPanel.jsx', 'src/components/rdv/BookingAlternatives.jsx',
    'src/components/rdv/BookingConfigPanel.jsx', 'src/components/rdv/ExternalBookingPanel.jsx', 'src/components/rdv/MemberHoursPanel.jsx', 'src/components/rdv/ModalityChoice.jsx',
    'src/components/rdv/ProReschedulePanel.jsx', 'src/components/rdv/RequestActionsPanel.jsx', 'src/components/rdv/RequestAnswerPanel.jsx', 'src/components/rdv/SuitabilityCheck.jsx',
    'src/components/rdv/WaitlistPanel.jsx', 'src/pages/admin/OpsOverview.jsx', 'src/pages/admin/SourceQualityPanel.jsx', 'src/pages/pro/Cases.jsx'];
  for (const f of FILES) {
    it(`${path.basename(f)} has no raw amber / emerald / sky status class`, () => {
      expect(read(f).match(/(?<![\w-])(?:bg|text|border|ring)-(?:amber|emerald|sky)-\d{2,3}(?![\w-])/g) || []).toEqual([]);
    });
  }
});

describe('AUD-312 / AUD-316 — the professional dashboard', () => {
  it('the h1 « Tableau de bord » comes before every other heading, and the counters are one set (the desk, with the referral tiles)', async () => {
    answers = { ...BASE, '/api/pro/casework': { counters: { activeCases: 3, toAssign: 1 }, admin: true }, '/api/pro/referrals': { referrals: [{ status: 'SENT', overdue: true }, { status: 'CLOSED' }] } };
    const { container } = pro('/pro/dashboard');
    await screen.findByTestId('pro-desk');
    await waitFor(() => expect(screen.getByTestId('pro-queue-toHandle-value')).toHaveTextContent('1'));
    const main = screen.getByRole('heading', { level: 1, name: 'Tableau de bord' }).closest('.space-y-8');
    const headings = [...main.querySelectorAll('h1, h2, h3')];
    expect(headings[0].tagName).toBe('H1');
    expect(screen.getByTestId('pro-desk')).toContainElement(screen.getByTestId('pro-queue-toHandle'));
    expect(screen.getByTestId('pro-queue-overdue-value')).toHaveTextContent('1');
    expect(screen.queryByTestId('pro-dashboard-queue')).toBeNull();   // the separate first KPI row is gone when the desk is shown
    for (const label of ['Mes dossiers actifs', 'Dossiers à attribuer']) expect(screen.getAllByText(label)).toHaveLength(1);
    expect(screen.queryByText('Mes dossiers')).toBeNull();
    expect(calls.filter((c) => c.startsWith('GET /api/pro/cases'))).toEqual([]);   // the desk's counts are not read twice
    expect(container).toBeTruthy();
  });

  it('AUD-316: a member who is not an administrator is not sent to /api/pro/team; the team card says the administrators manage it', async () => {
    role = 'PRO';
    pro('/pro/dashboard');
    expect(await screen.findByTestId('dashboard-team-admins-only')).toBeInTheDocument();
    await settle();
    expect(calls.filter((c) => c.includes('/api/pro/team'))).toEqual([]);
  });

  it('AUD-316: an administrator still reads the team', async () => {
    role = 'STRUCTURE_ADMIN';
    pro('/pro/dashboard');
    await waitFor(() => expect(calls.some((c) => c.startsWith('GET /api/pro/team'))).toBe(true));
  });
});

describe('AUD-313 — per-member read budget sized on the real navigation', () => {
  // the routes whose reads count in the « session » bucket (withProRateLimit budget: 'session'); every other GET /api/pro/* spends the shared read budget
  const SESSION = /^GET \/api\/pro\/(me|notifications(\/unread-count)?)(\?|$)/;
  const SCREENS = ['/pro/dashboard', '/pro/espace-de-travail', '/pro/dossiers', '/pro/dossiers/c1', '/pro/dossiers/documents', '/pro/rdv/agenda', '/pro/reunions', '/pro/structure', '/pro/taches'];

  it('the session routes are the ones the layout loads on every page', () => {
    for (const f of ['api/_handlers/pro/me.js', 'api/_handlers/pro/notifications.js', 'api/_handlers/pro/notifications/unread-count.js']) expect(read(f), f).toContain("budget: 'session'");
  });

  it('one pass over the R11 screens, three times in a minute (and twice under a development build), fits the read budget; the limiter still refuses beyond it', async () => {
    const { env } = await import('../../api/_utils/env.js');
    const perScreen = {};
    for (const p of SCREENS) {
      calls = [];
      pro(p);
      await settle();
      perScreen[p] = calls.filter((c) => c.startsWith('GET /api/pro/') && !SESSION.test(c)).length;
      cleanup();
    }
    const pass = Object.values(perScreen).reduce((a, b) => a + b, 0);
    // every screen loads something of its own (a screen at 0 would mean the measure is broken, not that it is free)
    for (const [p, n] of Object.entries(perScreen)) expect(n, p).toBeGreaterThan(0);
    expect(pass).toBeGreaterThanOrEqual(20);   // ≈ 30 when measured (R12); the 60 of R11 was spent by two passes (or one under a development build)
    expect(3 * pass, JSON.stringify(perScreen)).toBeLessThanOrEqual(env.proRdv.readPerMinute);
    expect(2 * 2 * pass).toBeLessThanOrEqual(env.proRdv.readPerMinute);
    expect(env.proRdv.readPerMinute).toBe(180);
    expect(env.proRdv.readPerMinute).toBeLessThanOrEqual(240);   // still a bounded budget per member (≤ 4 reads/s)
  }, 60000);
});

describe('AUD-315 — the floating buttons do not cover the end of the page', () => {
  it('below md, the footer reserves their height (more when the assistant button is shown); at md and up the usual padding', () => {
    const src = read('src/pages/Layout.jsx');
    expect(src).toMatch(/data-testid="footer-inner"/);
    expect(src).toMatch(/\$\{assistantOpened\(frontendEnv\.flags\.publicBeta\) \? 'pb-40' : 'pb-24'\} md:pb-12/);
    // the buttons it makes room for: hide-screen 1.5 rem (5.5 rem above the assistant) + 2.75 rem (min-h-11) — pb-24 = 6 rem, pb-40 = 10 rem
    const hide = read('src/components/ui/HideScreenButton.jsx');
    expect(hide).toContain('bottom-[calc(5.5rem+var(--cookie-banner-offset,0px))]');
    expect(hide).toContain('bottom-[calc(1.5rem+var(--cookie-banner-offset,0px))]');
    expect(hide).toMatch(/min-h-11/);
  });
});
