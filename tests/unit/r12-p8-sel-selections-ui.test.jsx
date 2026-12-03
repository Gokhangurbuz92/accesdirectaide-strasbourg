// @vitest-environment jsdom
/**
 * R12 P8-SEL (owner decision 02/12/2026, « Sélections » § 2) — the selection pages: the approved warning (verbatim) and its plain-language line in the
 * unprotected modes, a page title that never carries the working label, catalogue keywords sent in a POST body (never in the address), sensitive needs
 * unavailable in an ordinary preparation, the case list read for a protected selection only, nothing kept in browser storage. No JSX in the body.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const rdv = vi.hoisted(() => ({ proRdvRequest: vi.fn() }));
vi.mock('@/api/pro-rdv-client', () => rdv);

import ProSelections, { UnprotectedWarning } from '../../src/pages/pro/Selections.jsx';

const WARNING = 'Dans une sélection non protégée, n’indiquez aucune information permettant d’identifier une personne : nom, coordonnées, numéro de dossier, situation médicale, handicap ou autre information confidentielle. Utilisez uniquement des références et des informations compatibles avec ce mode. Pour une situation individuelle nécessitant des données protégées, utilisez le parcours sécurisé prévu à cet effet.';
const LABEL = 'Préparation rendez-vous loyer';
const basket = (mode) => ({ id: 'b1', mode, label: LABEL, needCodes: ['LOGEMENT'], needs: [{ code: 'LOGEMENT', label: 'Logement' }], items: [], status: 'ACTIVE', caseId: null, sharedAt: null });

afterEach(() => { cleanup(); rdv.proRdvRequest.mockReset(); });
const at = (path) => render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: [path] },
  createElement(Routes, null, createElement(Route, { path: '/pro/selections/:id', element: createElement(ProSelections) }), createElement(Route, { path: '/pro/selections', element: createElement(ProSelections) })))));
const serve = (mode) => rdv.proRdvRequest.mockImplementation(async (url, opts = {}) => {
  if (url === '/api/pro/cases') return { cases: [] };
  if (opts.method === 'POST' && opts.body?.action === 'search') return { results: [] };
  return { basket: basket(mode) };
});

describe('the approved warning', () => {
  it('is shown verbatim with its FALC line', () => {
    render(createElement(UnprotectedWarning, { id: 'w' }));
    const box = screen.getByTestId('selection-unprotected-warning');
    expect(box).toHaveTextContent(WARNING);
    expect(box).toHaveTextContent('Pas de nom. Pas de santé. Pas de handicap. Pour ces informations, utilisez une sélection protégée.');
  });
  it('the English, Turkish, Arabic, German and Ukrainian files translate both lines', () => {
    for (const lng of ['en', 'tr', 'ar', 'de', 'uk']) {
      const pro = JSON.parse(readFileSync(`src/i18n/locales/${lng}/pro.json`, 'utf8'));
      expect(pro['selections.unprotected_warning']?.length, lng).toBeGreaterThan(100);
      expect(pro['selections.unprotected_warning_falc']?.length, lng).toBeGreaterThan(20);
    }
  });
});

describe('an ordinary (INDIVIDUAL) selection', () => {
  it('shows the warning, a generic page title, and blocks the sensitive needs', async () => {
    serve('INDIVIDUAL');
    at('/pro/selections/b1');
    expect(await screen.findByRole('heading', { level: 1, name: LABEL })).toBeInTheDocument();
    expect(screen.getByTestId('selection-unprotected-warning')).toHaveTextContent(WARNING);
    await waitFor(() => expect(globalThis.document.title).toMatch(/Sélection d’orientation/));
    expect(globalThis.document.title).not.toContain(LABEL);
    const sante = screen.getByRole('checkbox', { name: /santé/i });
    expect(sante).toBeDisabled();
    expect(rdv.proRdvRequest.mock.calls.some(([url]) => url === '/api/pro/cases')).toBe(false);
  });
  it('sends the catalogue keywords in a POST body, never in the query string', async () => {
    serve('INDIVIDUAL');
    at('/pro/selections/b1');
    const q = await screen.findByLabelText('Mots-clés');
    fireEvent.change(q, { target: { value: 'loyer impayé' } });
    fireEvent.submit(q.closest('form'));
    await waitFor(() => expect(rdv.proRdvRequest.mock.calls.some(([, o]) => o?.body?.action === 'search')).toBe(true));
    const [, opts] = rdv.proRdvRequest.mock.calls.find(([, o]) => o?.body?.action === 'search');
    expect(opts).toMatchObject({ method: 'POST', body: { q: 'loyer impayé' } });
    for (const [url, o] of rdv.proRdvRequest.mock.calls) {
      expect(String(url)).not.toContain('loyer');
      expect(JSON.stringify(o?.query || {})).not.toContain('loyer');
    }
  });
});

describe('a protected selection', () => {
  it('has no unprotected warning and reads the case list for linking', async () => {
    serve('PROTECTED');
    at('/pro/selections/b1');
    expect(await screen.findByRole('heading', { level: 1, name: LABEL })).toBeInTheDocument();
    expect(screen.queryByTestId('selection-unprotected-warning')).toBeNull();
    await waitFor(() => expect(rdv.proRdvRequest.mock.calls.some(([url]) => url === '/api/pro/cases')).toBe(true));
  });
});

it('the selection pages keep nothing in browser storage', () => {
  expect(readFileSync('src/pages/pro/Selections.jsx', 'utf8')).not.toMatch(/localStorage|sessionStorage|indexedDB/);
});

describe('R12 SEL2: a working name that designates a person (AIPD P8-SEL § 14 risk 1)', () => {
  it('an unprotected creation is stopped on the screen with the LABEL_PERSON message, and nothing is sent', async () => {
    rdv.proRdvRequest.mockImplementation(async () => ({ baskets: [] }));
    at('/pro/selections');
    const input = await screen.findByLabelText(/Nom de la sélection/);
    fireEvent.change(input, { target: { value: 'Préparation Mme X' } });
    fireEvent.click(screen.getByRole('button', { name: /Créer la sélection/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/semble désigner une personne/);
    expect(rdv.proRdvRequest.mock.calls.some(([, o]) => o?.method === 'POST')).toBe(false);
  });
});
