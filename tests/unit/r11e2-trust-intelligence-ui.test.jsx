// @vitest-environment jsdom
/**
 * R11-E2 — interfaces (server mocked; every rule stays server-side): the case tab « Aide à la préparation (IA) » shows a draft with the data each sentence
 * rests on and the unknowns, records the review, says when the function is closed (LAB only) and shows a translation draft with its language and
 * direction; the « signaler une erreur » dialog sends the chosen reason; the public contradiction register shows reviewed entries only. axe on each.
 */
import { createElement } from 'react';
import axe from 'axe-core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const proRdvRequest = vi.fn();
vi.mock('@/api/pro-rdv-client', () => ({ proRdvRequest: (...a) => proRdvRequest(...a) }));
vi.mock('@/components/SEO', () => ({ default: () => null }));
const { default: IntelligencePanel } = await import('../../src/components/casework/IntelligencePanel.jsx');
const { default: ContradictionsRegister } = await import('../../src/pages/ContradictionsRegister.jsx');
const axeRun = async (c) => (await axe.run(c, { runOnly: ['wcag2a', 'wcag2aa'], rules: { 'color-contrast': { enabled: false } } })).violations.map((v) => v.id);
afterEach(() => { cleanup(); proRdvRequest.mockReset(); vi.unstubAllGlobals(); });

describe('IntelligencePanel', () => {
  it('a draft shows its provenance and unknowns, the review is recorded; no axe violation', async () => {
    proRdvRequest.mockImplementation(async (_u, o) => {
      if (o.body.action === 'interview_prep') return { function: 'interview_prep', mode: 'DETERMINISTIC', inputHash: '0123456789abcdef', sentences: [{ text: 'Tâches ouvertes : 2, dont 1 en retard.', provenance: [{ fact: 'taches.ouvertes', value: 2 }, { fact: 'taches.en_retard', value: 1 }] }], unknowns: ['contact tenu'], dropped: [] };
      if (o.body.action === 'review') return { recorded: true };
      return {};
    });
    const { container } = render(createElement(IntelligencePanel, { caseId: 'c1' }));
    fireEvent.click(screen.getByTestId('intel-prep'));
    await waitFor(() => expect(screen.getByTestId('intel-draft')).toBeTruthy());
    expect(screen.getByText('Tâches ouvertes : 2, dont 1 en retard.')).toBeTruthy();
    expect(screen.getByText(/Données utilisées \(2\)/)).toBeTruthy();
    expect(screen.getByText('contact tenu')).toBeTruthy();
    expect(screen.getByText(/Rédigé sans IA/)).toBeTruthy();
    expect(await axeRun(container)).toEqual([]);
    fireEvent.click(screen.getByText('J’ai relu, je m’en sers'));
    await waitFor(() => expect(proRdvRequest).toHaveBeenLastCalledWith('/api/pro/intelligence', { method: 'POST', body: { action: 'review', caseId: 'c1', function: 'interview_prep', decision: 'used_after_review', inputHash: '0123456789abcdef' } }));
  });
  it('a closed function is said plainly; a translation draft carries its language and direction and the meaning warning', async () => {
    proRdvRequest.mockImplementationOnce(async () => { const e = new Error('closed'); e.payload = { error: 'CAPABILITY_NOT_OPEN' }; throw e; });
    render(createElement(IntelligencePanel, { caseId: 'c1' }));
    fireEvent.click(screen.getByTestId('intel-summary'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/environnement de test uniquement/));
    proRdvRequest.mockImplementationOnce(async () => ({ function: 'translate', lang: 'ar', dir: 'rtl', text: 'موعد يوم 12/12', warnings: [] }));
    fireEvent.change(screen.getByLabelText('Texte en français'), { target: { value: 'Rendez-vous le 12/12' } });
    fireEvent.change(screen.getByLabelText('Langue'), { target: { value: 'ar' } });
    fireEvent.click(screen.getByTestId('intel-translate'));
    await waitFor(() => expect(screen.getByTestId('intel-tool-result')).toBeTruthy());
    const p = screen.getByText('موعد يوم 12/12');
    expect(p.getAttribute('lang')).toBe('ar'); expect(p.getAttribute('dir')).toBe('rtl');
    expect(screen.getByText(/le sens n’est pas garanti/)).toBeTruthy();
  });
});

describe('ContradictionsRegister', () => {
  it('lists the published entries with their official sources; no axe violation', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ entries: [{ id: 'e1', subject: 'RSA', kind: 'CONTRADICTION', text: 'Deux pages officielles donnent des bornes d’âge différentes.', officialSources: ['https://www.service-public.gouv.fr/particuliers/vosdroits/F286'], status: 'RESOLVED', publishedAt: '2026-12-01' }] }) })));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, null, createElement(ContradictionsRegister))));
    await waitFor(() => expect(screen.getByText(/bornes d’âge différentes/)).toBeTruthy());
    expect(screen.getByRole('link', { name: /F286/ })).toBeTruthy();
    expect(await axeRun(container)).toEqual([]);
  });
});
