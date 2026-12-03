// @vitest-environment jsdom
/**
 * R12 (owner decision 02/12/2026) — « Base juridique de la structure » (src/components/pro/LegalBasisDeclaration.jsx; the server is mocked, every rule stays
 * server-side): an administrator records art. 6(1) e / c / f / b, the LIA reference appears for f, the art. 9 condition and its reference for protected
 * selections, and the declaration text version is sent only once confirmed; a member is told to ask an administrator; the Sélections page opens the
 * section when the server refuses for lack of a declaration and hides the working label of a locked protected selection.
 */
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

const proRdvRequest = vi.fn();
vi.mock('@/api/pro-rdv-client', () => ({ proRdvRequest: (...a) => proRdvRequest(...a) }));
vi.mock('@/components/SEO', () => ({ default: () => null }));
const { default: LegalBasisDeclaration } = await import('../../src/components/pro/LegalBasisDeclaration.jsx');
const { default: ProSelections } = await import('../../src/pages/pro/Selections.jsx');
const { LEGAL_BASIS_TEXT, LEGAL_BASIS_TEXT_VERSION, STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION: CV, ANNEX_2E_VERSION: AV } = await import('../../src/config/legalBasis.js');

afterEach(() => { cleanup(); proRdvRequest.mockReset(); });

describe('LegalBasisDeclaration', () => {
  it('an administrator records f with its LIA reference and an art. 9(2)(h) condition with its reference; the confirmed text version is sent', async () => {
    proRdvRequest.mockImplementation(async (_p, o) => (o?.method === 'POST' ? { declaration: {} } : { canDeclare: true, textVersion: LEGAL_BASIS_TEXT_VERSION, declarations: [] }));
    render(createElement(LegalBasisDeclaration, { capability: 'pro.orientation_selections', open: true }));
    fireEvent.click(await screen.findByLabelText(/point f\)/));
    fireEvent.change(screen.getByLabelText(/Référence de votre analyse de mise en balance/), { target: { value: 'LIA-2026-04' } });
    fireEvent.change(screen.getByLabelText(/nécessaire pour les sélections protégées/), { target: { value: 'h' } });
    fireEvent.change(screen.getByLabelText(/Référence qui fonde cette condition/), { target: { value: 'Secret professionnel L411-3 CASF' } });
    const save = screen.getByRole('button', { name: 'Enregistrer la déclaration' });
    expect(save).toBeDisabled();
    const confirm = screen.getByLabelText(/je déclare la base juridique applicable/);
    expect(confirm.closest('label')).toHaveTextContent(LEGAL_BASIS_TEXT);   // the confirmed text is the versioned one
    fireEvent.click(confirm);
    expect(save).toBeDisabled();   // D0303: the structure's acceptance of the conditions and of annex 2E is required too
    const acceptConditions = screen.getByTestId('legal-basis-accept-conditions');
    const acceptAnnex = screen.getByTestId('legal-basis-accept-annex');
    expect(acceptConditions.closest('label')).toHaveTextContent(CV); expect(acceptAnnex.closest('label')).toHaveTextContent(AV);
    for (const el of [acceptConditions, acceptAnnex]) expect(el.closest('label')?.querySelector('a[href="/conditions-structures"]')).toBeTruthy();
    fireEvent.click(acceptConditions);
    expect(save).toBeDisabled();
    fireEvent.click(acceptAnnex);
    fireEvent.click(save);
    await waitFor(() => expect(proRdvRequest).toHaveBeenCalledWith('/api/pro/legal-basis', expect.objectContaining({ method: 'POST' })));
    const body = proRdvRequest.mock.calls.find(([, o]) => o?.method === 'POST')[1].body;
    expect(body).toEqual({ capability: 'pro.orientation_selections', legalBasis: 'f', liaReference: 'LIA-2026-04', art9Condition: 'h', art9Reference: 'Secret professionnel L411-3 CASF', confirmTextVersion: LEGAL_BASIS_TEXT_VERSION,
      conditionsVersion: CV, annexVersion: AV });
  });
  it('R12 SEL2: Sélections — a shorter documented retention of linked selections is prefilled, sent with its reference, and shown; Pilotage has no such field', async () => {
    proRdvRequest.mockImplementation(async (_p, o) => (o?.method === 'POST' ? { declaration: {} } : { canDeclare: true, textVersion: LEGAL_BASIS_TEXT_VERSION,
      declarations: [{ capability: 'pro.orientation_selections', legalBasis: 'e', art9Condition: null, declaredAt: '2026-12-02T10:00:00Z' }],
      linkedRetention: { days: 365, reference: 'Projet de service 2026' } }));
    render(createElement(LegalBasisDeclaration, { capability: 'pro.orientation_selections', open: true }));
    expect(await screen.findByTestId('legal-basis-current-retention')).toHaveTextContent('conservées 365 jours après le dernier contact (Projet de service 2026)');
    const days = screen.getByLabelText(/Durée de conservation des sélections reliées/);
    await waitFor(() => expect(days).toHaveValue(365));
    fireEvent.change(days, { target: { value: '180' } });
    expect(screen.getByLabelText(/Référence de la politique de la structure/)).toHaveValue('Projet de service 2026');
    fireEvent.click(screen.getByLabelText(/je déclare la base juridique applicable/));
    fireEvent.click(screen.getByTestId('legal-basis-accept-conditions')); fireEvent.click(screen.getByTestId('legal-basis-accept-annex'));   // D0303 acceptance
    fireEvent.click(screen.getByRole('button', { name: 'Mettre à jour la déclaration' }));
    await waitFor(() => expect(proRdvRequest.mock.calls.some(([, o]) => o?.method === 'POST')).toBe(true));
    expect(proRdvRequest.mock.calls.find(([, o]) => o?.method === 'POST')[1].body).toMatchObject({ linkedRetentionDays: '180', linkedRetentionReference: 'Projet de service 2026',
      conditionsVersion: CV, annexVersion: AV });
    cleanup();
    render(createElement(LegalBasisDeclaration, { capability: 'pro.outcome_measurement', open: true }));
    await screen.findByTestId('legal-basis-form');
    expect(screen.queryByTestId('legal-basis-linked-retention')).toBeNull();
  });
  it('a member sees the current declaration and is told to ask an administrator (no form)', async () => {
    proRdvRequest.mockResolvedValue({ canDeclare: false, textVersion: LEGAL_BASIS_TEXT_VERSION, declarations: [{ capability: 'pro.orientation_selections', legalBasis: 'e', art9Condition: null, declaredAt: '2026-12-02T10:00:00Z' }] });
    render(createElement(LegalBasisDeclaration, { capability: 'pro.orientation_selections', open: true }));
    expect(await screen.findByTestId('legal-basis-current')).toHaveTextContent('point e)');
    expect(screen.getByTestId('legal-basis-current')).toHaveTextContent('les sélections protégées (santé, handicap, données particulières) restent fermées');
    expect(screen.getByTestId('legal-basis-ask-admin')).toBeTruthy();
    expect(screen.queryByTestId('legal-basis-form')).toBeNull();
  });
});

describe('LegalBasisDeclaration — D0303 acceptance state', () => {
  it('a declaration accepted under older versions is shown as needing a new acceptance; a current one shows the accepted versions', async () => {
    const base = { capability: 'pro.orientation_selections', legalBasis: 'e', art9Condition: null, declaredAt: '2026-12-02T10:00:00Z' };
    proRdvRequest.mockResolvedValue({ canDeclare: true, declarations: [{ ...base, conditionsVersion: 'conditions-structures@v11-2026-12-02', annexVersion: null, acceptanceCurrent: false }] });
    render(createElement(LegalBasisDeclaration, { capability: 'pro.orientation_selections', open: true }));
    expect(await screen.findByTestId('legal-basis-acceptance-missing')).toHaveTextContent('n’a pas encore accepté la version en vigueur');
    cleanup();
    proRdvRequest.mockResolvedValue({ canDeclare: false, declarations: [{ ...base, conditionsVersion: CV, annexVersion: AV, acceptedAt: '2026-12-03T10:00:00Z', acceptanceCurrent: true }] });
    render(createElement(LegalBasisDeclaration, { capability: 'pro.orientation_selections', open: true }));
    expect(await screen.findByTestId('legal-basis-acceptance')).toHaveTextContent(AV);
  });
});

describe('LegalBasisDeclaration — RC-05 terms not in force', () => {
  it('the server says the accepted terms are not in force: the administrator is told so and cannot submit; in force → no such notice', async () => {
    proRdvRequest.mockResolvedValue({ canDeclare: true, termsInForce: false, textVersion: LEGAL_BASIS_TEXT_VERSION, declarations: [] });
    render(createElement(LegalBasisDeclaration, { capability: 'pro.outcome_measurement', open: true }));
    expect(await screen.findByTestId('legal-basis-terms-not-in-force')).toHaveTextContent('ne sont pas encore en vigueur');
    fireEvent.click(screen.getByLabelText(/point e\)/));
    for (const el of [screen.getByLabelText(/je déclare la base juridique applicable/), screen.getByTestId('legal-basis-accept-conditions'), screen.getByTestId('legal-basis-accept-annex')]) fireEvent.click(el);
    expect(screen.getByRole('button', { name: 'Enregistrer la déclaration' })).toBeDisabled();
    cleanup();
    proRdvRequest.mockResolvedValue({ canDeclare: true, termsInForce: true, textVersion: LEGAL_BASIS_TEXT_VERSION, declarations: [] });
    render(createElement(LegalBasisDeclaration, { capability: 'pro.outcome_measurement', open: true }));
    await screen.findByTestId('legal-basis-form');
    expect(screen.queryByTestId('legal-basis-terms-not-in-force')).toBeNull();
  });
});

describe('Sélections page', () => {
  it('no declaration: the refusal is explained and the section is opened', async () => {
    proRdvRequest.mockImplementation(async (p) => {
      if (p === '/api/pro/legal-basis') return { canDeclare: true, textVersion: LEGAL_BASIS_TEXT_VERSION, declarations: [] };
      throw Object.assign(new Error('403'), { status: 403, payload: { error: 'LEGAL_BASIS_NOT_RECORDED' } });
    });
    render(createElement(MemoryRouter, null, createElement(ProSelections)));
    expect(await screen.findByText(/Les sélections restent inutilisables tant que votre structure n’a pas déclaré la base juridique/)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('legal-basis-section')).toHaveAttribute('open'));
  });
  it('a protected selection locked for lack of an art. 9 condition is listed without its working label', async () => {
    proRdvRequest.mockImplementation(async (p) => (p === '/api/pro/legal-basis' ? { canDeclare: false, declarations: [] }
      : { baskets: [{ id: 'p', mode: 'PROTECTED', label: 'Sélection protégée', locked: 'LEGAL_BASIS_ART9_NOT_RECORDED', itemCount: 0, mine: true }] }));
    render(createElement(MemoryRouter, null, createElement(ProSelections)));
    expect(await screen.findByTestId('selection-item')).toHaveTextContent('fermée tant que la condition de l’article 9 n’est pas déclarée');
  });
});
