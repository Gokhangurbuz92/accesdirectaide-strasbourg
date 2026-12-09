// @vitest-environment jsdom
/**
 * R13 — regression tests of the fixes made after the RGAA-oriented accessibility sweep (e2e-a11y/sweep, owner 09/12/2026). Automated checks, not an audit.
 *   8.6   every rendered state names the page (closed beta screen, booking gate, passport error, reset without token, 404 « Page introuvable »)
 *   12.6  the /admin and /pro catch-all 404 is its own <main> (outside a layout); inside the public layout it stays a section
 *   9.1   no skipped heading level: cards directly under the page h1 are h2 (CardTitle as="h2"), former h3 / h4 lifted one level
 *   7.5   the admin list counts that follow the filters are live regions
 *   10.11 / 10.12  selects and search rows shrink / wrap at 320 px
 *   6.1   the glossary « Voir » links name their term
 *   11.10 / 11.11  /demande-aide: an empty submission shows the errors tied to their fields (the button used to stay disabled without a word)
 */
import '@testing-library/jest-dom/vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '../../src/i18n/index.js';

const seo = vi.fn();
vi.mock('@/components/SEO', () => ({ default: (p) => { seo(p); return null; } }));

const ROOT = path.resolve(__dirname, '../..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const show = (element, at = '/') => render(createElement(HelmetProvider, null, createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
  createElement(MemoryRouter, { initialEntries: [at] }, createElement(Routes, null, createElement(Route, { path: '*', element }))))));
const titles = () => seo.mock.calls.map(([p]) => p.title);
/** heading levels in document order and the skips between them */
const skips = (root) => { const hs = [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => Number(h.tagName[1])); return hs.filter((l, i) => i > 0 && l > hs[i - 1] + 1); };

beforeEach(async () => { seo.mockReset(); globalThis.fetch = vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })); await setLanguage('fr', { persist: false }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('RGAA 8.6 — every state names the page', () => {
  it('the closed beta screen gives its own title (it kept the generic site title)', async () => {
    const { PublicBetaUnavailable } = await import('../../src/components/beta/PublicBeta.jsx');
    show(createElement(PublicBetaUnavailable), '/academie');
    expect(titles()).toContain('Cette fonction n’est pas encore ouverte');
  });
  it('the 404 is titled « Page introuvable », not a bare code', async () => {
    const { default: ServiceError } = await import('../../src/pages/ServiceError.jsx');
    show(createElement(ServiceError, { code: 404 }));
    expect(titles()[0]).toBe('Page introuvable (404)');
  });
  it('the booking gate, the passport error and the reset page without token each set a title', () => {
    expect(src('src/pages/PublicBookingAccessGate.jsx')).toMatch(/<SEO title=\{pageTitle\} noindex \/>/);
    expect(src('src/pages/UserPassport.jsx')).toMatch(/<SEO title=\{t\('compte:passport.dossier_inaccessible'/);
    const reset = src('src/pages/pro/ResetPassword.jsx'); const noToken = reset.slice(reset.indexOf('if (!token)'), reset.indexOf('</main>'));
    expect(noToken).toMatch(/<SEO title=/);
  });
});

describe('RGAA 8.6 — not-found states and same-named pages of two spaces', () => {
  it('guide and tool not-found states set their title; the ADA Pro reset page carries the ADA Pro suffix (it shared the citizen page title)', () => {
    expect(src('src/pages/GuideDetail.jsx')).toMatch(/<SEO title=\{t\('guides:detail.not_found.title'/);
    expect(src('src/pages/ToolDetail.jsx')).toMatch(/<SEO title=\{t\('tools:detail.missing.title'/);
    expect(src('src/pages/pro/ResetPassword.jsx').match(/pro:layout\.accesdirect_pro/g)).toHaveLength(2);
  });
});

describe('WCAG 2.5.8 / 2.4.11 — the ADA Pro menu is never under the account footer', () => {
  it('the menu scrolls in its own area; the footer is no longer sticky over it', () => {
    const layout = src('src/pages/pro/ProLayout.jsx');
    expect(layout).toMatch(/<nav className="flex-1 min-h-32 overflow-y-auto p-3 space-y-0\.5"/);
    expect(layout).not.toMatch(/sticky bottom-0/);
  });
});

describe('RGAA 12.6 — the section 404 has a main landmark', () => {
  it('standalone (the /admin and /pro catch-alls): <main id="main-content">; inside the public layout: no second main', async () => {
    const { default: ServiceError } = await import('../../src/pages/ServiceError.jsx');
    const a = show(createElement(ServiceError, { code: 404, standalone: true }));
    expect(a.container.querySelectorAll('main#main-content')).toHaveLength(1);
    cleanup();
    const b = show(createElement(ServiceError, { code: 404 }));
    expect(b.container.querySelectorAll('main')).toHaveLength(0);
    expect(src('src/pages/index.jsx').match(/<ServiceError code=\{404\} standalone \/>/g)).toHaveLength(2);
  });
});

describe('RGAA 9.1 — no skipped heading level', () => {
  it('the account / professional / administration cards under the page h1 are level 2', () => {
    for (const f of ['CompteAccompagnement.jsx', 'pro/Accompagnement.jsx', 'pro/RdvNew.jsx', 'pro/RdvAbsences.jsx', 'admin/Inbox.jsx', 'CompteFavoris.jsx', 'CompteHistorique.jsx',
      'CompteDelegations.jsx', 'CompteProtectionJuridique.jsx', 'pro/ImpactReports.jsx', 'pro/RegionalDashboard.jsx']) {
      expect(src(`src/pages/${f}`), f).not.toMatch(/<CardTitle(?![^>]*\bas=)[\s>]/);
    }
    for (const f of ['AdminFeatures.jsx', 'AdminAudit.jsx', 'admin/AdminParametres.jsx', 'admin/NationalDashboard.jsx', 'AdminConversations.jsx', 'Login.jsx']) expect(src(`src/pages/${f}`), f).not.toMatch(/<h3[\s>]/);
    for (const f of ['APropos.jsx', 'SourcesMethode.jsx']) expect(src(`src/pages/${f}`), f).not.toMatch(/<h4[\s>]/);
  });
  it('the sign-in choice page renders h1 then h2 (it went h1 → h3)', async () => {
    const { default: Login } = await import('../../src/pages/Login.jsx');
    const { container } = show(createElement(Login), '/login');
    await screen.findByText('Particulier');
    expect(screen.getByText('Particulier').tagName).toBe('H2');
    expect(skips(container)).toEqual([]);
  });
});

describe('RGAA 7.5 — admin list counts are announced', () => {
  it('catalogue lists, organisations and duplicates put their count in a live region', () => {
    expect(src('src/components/admin/CatalogueList.jsx')).toMatch(/role="status" data-testid="admin-catalogue-count"/);
    expect(src('src/pages/admin/Organizations.jsx')).toMatch(/<span className="text-slate-700" role="status">\{!state\.loading/);
    expect(src('src/pages/admin/k5/Duplicates.jsx')).toMatch(/role="status" data-testid="dup-counts"/);
  });
});

describe('RGAA 10.11 / 10.12 — narrow screens', () => {
  it('selects in a wrapping row may shrink; the organisation search row wraps; feature rows wrap', () => {
    expect(src('src/components/admin/CatalogueList.jsx').match(/min-h-11 min-w-0 max-w-full/g)).toHaveLength(2);
    expect(src('src/components/admin/CatalogueList.jsx')).toMatch(/flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:ms-auto/);
    expect(src('src/components/rdv/BookingConfigPanel.jsx')).toMatch(/h-11 min-w-0 max-w-full rounded-md/);
    expect(src('src/components/rdv/BookingConfigPanel.jsx')).toMatch(/<fieldset className="min-w-0 space-y-2">/);
    expect(src('src/pages/admin/Organizations.jsx')).toMatch(/<form className="flex flex-wrap gap-2"/);
    expect(src('src/pages/AdminFeatures.jsx')).toMatch(/p-5 flex flex-wrap items-center justify-between/);
  });
});

describe('RGAA 10.11 / 10.12 — shared select rule and wrapping rows (German, Turkish, Ukrainian at 320 px)', () => {
  it('index.css lets a select and the label / field group around it shrink in a flex row', () => {
    const css = src('src/index.css');
    expect(css).toMatch(/:where\(select\) \{ min-width: 0; \}/);
    expect(css).toMatch(/:where\(\.flex, \.inline-flex\) > :where\(label, div\):has\(> select\) \{ min-width: 0; max-width: 100%; \}/);
  });
  it('button and badge rows wrap', () => {
    expect(src('src/pages/admin/Observability.jsx')).not.toMatch(/className="flex items-center justify-between"/);
    expect(src('src/pages/pro/AuditLog.jsx')).toMatch(/<div className="flex flex-wrap gap-2">/);
    expect(src('src/pages/pro/CaseReview.jsx')).toMatch(/role="tablist"[^>]*className="flex flex-wrap gap-2"/);
    expect(src('src/pages/pro/Resources.jsx')).toMatch(/<nav className="flex flex-wrap items-center gap-3"/);
    expect(src('src/pages/AdminConversations.jsx')).toMatch(/flex flex-wrap justify-between items-center gap-3/);
  });
});

describe('RGAA 6.1 — glossary links', () => {
  it('each « Voir » link carries its term for assistive technologies', () => {
    expect(src('src/pages/Glossaire.jsx')).toMatch(/\{t\('glossary:see', 'Voir'\)\}<span className="sr-only" \{\.\.\.fr\}> : \{item\.terme\}<\/span>/);
  });
});

describe('RGAA 11.10 / 11.11 — /demande-aide empty submission', () => {
  it('the button is usable; an empty submission marks both fields invalid, ties the messages and focuses the summary; nothing is sent', async () => {
    const { default: DemandeAide } = await import('../../src/pages/DemandeAide.jsx');
    show(createElement(DemandeAide), '/demande-aide');
    const send = screen.getByRole('button', { name: 'Envoyer' });
    expect(send).not.toBeDisabled();
    fireEvent.click(send);
    const cat = screen.getByLabelText('C’est à propos de'); const msg = screen.getByLabelText('Votre message');
    await waitFor(() => expect(cat).toHaveAttribute('aria-invalid', 'true'));
    expect(msg).toHaveAttribute('aria-invalid', 'true');
    for (const f of [cat, msg]) {
      const ids = f.getAttribute('aria-describedby').split(/\s+/);
      expect(ids.some((id) => globalThis.document.getElementById(id)?.textContent.trim().length > 0 && /obligatoire|choisissez/i.test(globalThis.document.getElementById(id).textContent))).toBe(true);
    }
    expect(msg.getAttribute('aria-describedby')).toContain('sup-msg-help');
    await waitFor(() => expect(globalThis.document.activeElement?.closest('[data-testid="support-errors"]') || globalThis.document.activeElement?.getAttribute('data-testid')).toBeTruthy());
    expect(globalThis.fetch).not.toHaveBeenCalledWith('/api/support', expect.objectContaining({ method: 'POST' }));
    fireEvent.change(msg, { target: { value: 'court' } }); fireEvent.click(send);
    await waitFor(() => expect(globalThis.document.getElementById(msg.getAttribute('aria-describedby').split(/\s+/).pop())?.textContent).toMatch(/au moins 10 caractères/));
  });
});
