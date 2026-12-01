// @vitest-environment jsdom
/**
 * R11-H (AUD-228) — a closed module read by its direct URL is the neutral « pas encore ouvert » (DegradedNotice NOT_OPEN, no red error, no « Réessayer »,
 * no stuck « Chargement… »): Mes accompagnements, Mes documents d'accompagnement, Trames, document print view.
 */
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const proRdvRequest = vi.fn();
vi.mock('@/api/pro-rdv-client', () => ({ proRdvRequest: (...a) => proRdvRequest(...a) }));
const citizen = { accompaniments: vi.fn(), caseDocuments: vi.fn() };
vi.mock('@/lib/citizenApi', () => ({ citizenApi: citizen }));
vi.mock('@/components/SEO', () => ({ default: () => null }));
vi.mock('@/lib/caseworkNarrative', () => ({ listNarratives: vi.fn(async () => ({})), putNarrative: vi.fn(), postWithNarrative: vi.fn() }));

const closedCitizen = () => Object.assign(new Error('Cette fonction n’est pas encore ouverte.'), { status: 503, code: 'CAPABILITY_NOT_OPEN' });
const closedPro = () => Object.assign(new Error('closed'), { status: 503, payload: { code: 'CAPABILITY_NOT_OPEN', message: 'Cette fonction n’est pas encore ouverte.' } });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const expectNeutral = async (testId) => {
  const n = await screen.findByTestId(testId);
  expect(n.getAttribute('data-kind')).toBe('NOT_OPEN');
  expect(n.className).not.toMatch(/danger/);
  expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull();
  expect(screen.queryByText('Chargement…')).toBeNull();
  expect(globalThis.document.querySelector('.border-ada-danger')).toBeNull();
};

describe('AUD-228 closed modules read « pas encore ouvert »', () => {
  it('Mes accompagnements', async () => {
    citizen.accompaniments.mockRejectedValue(closedCitizen());
    const { default: Page } = await import('../../src/pages/CompteAccompagnements.jsx');
    render(createElement(MemoryRouter, null, createElement(Page)));
    await expectNeutral('accompagnements-not-open');
    expect(screen.queryByTestId('accompagnements-empty')).toBeNull();
  });
  it('Mes documents d’accompagnement', async () => {
    citizen.caseDocuments.mockRejectedValue(closedCitizen());
    const { default: Page } = await import('../../src/pages/CompteDocuments.jsx');
    render(createElement(MemoryRouter, null, createElement(Page)));
    await expectNeutral('documents-not-open');
  });
  it('Trames (pro)', async () => {
    proRdvRequest.mockRejectedValue(closedPro());
    const { default: Page } = await import('../../src/pages/pro/TramesAdmin.jsx');
    render(createElement(MemoryRouter, null, createElement(Page)));
    await expectNeutral('trames-not-open');
  });
  it('document print view (pro)', async () => {
    proRdvRequest.mockRejectedValue(closedPro());
    const { default: Page } = await import('../../src/pages/pro/CaseDocumentPrint.jsx');
    render(createElement(MemoryRouter, { initialEntries: ['/pro/documents/v1/imprimer'] }, createElement(Routes, null, createElement(Route, { path: '/pro/documents/:versionId/imprimer', element: createElement(Page) }))));
    await expectNeutral('case-document-print-not-open');
  });
});
