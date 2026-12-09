// @vitest-environment jsdom
/**
 * D17 (owner decision 09/12/2026, AIPD-EXT-D17-PLAN) — the « Utiliser mon plan (Mon Parcours) » box of the Boussole Sociale:
 *   - hidden while the server says the option is closed (GET /api/status features.assistantPlanContext) or the visitor is not a signed-in person;
 *   - shown unticked otherwise, with its label and an explanation linked by aria-describedby (what is sent, what never is, who computes, nothing kept);
 *   - unticked: no Mon Parcours request and no context.plan; ticked: the person's own Mon Parcours is read at the question and ONLY { code, status } of
 *     her open steps of the reviewed list is attached (notes, titles, dates, structures, closed or legacy steps never leave the page).
 * No JSX in the test body (the repo ESLint config does not parse JSX in tests/).
 */
/* global window, document */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ me: { authenticated: true, session: { kind: 'user' } } }));
vi.mock('@/lib/csrf', () => ({ ensureCsrfHeaders: async () => ({ 'x-csrf-token': 't' }), csrfFetch: vi.fn() }));
vi.mock('@/components/assistant/FeedbackButtons', () => ({ default: () => null }));
vi.mock('@/api/rdv-messaging-client', () => ({ rdvMessagingClient: { authMe: async () => h.me } }));

import ChatAssistant from '../../src/components/chat/ChatAssistant.jsx';
import { planForAssistant } from '../../src/lib/assistantPlan.js';

const PARCOURS = { items: [
  { id: 'a', stepType: 'AIDE_LOGEMENT_DEMANDE', status: 'SUBMITTED', title: 'Déposer un dossier', note: 'Mon voisin M. Dupont', dueDate: '2026-12-31', structureId: 's1' },
  { id: 'b', stepType: 'FSL_DEMANDE', status: 'CLOSED', note: null },
  { id: 'c', stepType: null, status: 'IN_PROGRESS', title: 'ancienne étape libre' },
  { id: 'd', stepType: 'LOGEMENT_SOCIAL_DEMANDE', status: 'WAITING_ORGANIZATION' },
] };

let featureOpen; let calls; let bodies;
beforeEach(() => {
  featureOpen = true; calls = []; bodies = []; h.me = { authenticated: true, session: { kind: 'user' } };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    calls.push(String(url));
    if (String(url) === '/api/status') return { ok: true, status: 200, json: async () => ({ features: { assistantPlanContext: featureOpen } }) };
    if (String(url) === '/api/citizen/parcours') return { ok: true, status: 200, json: async () => PARCOURS };
    bodies.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ answer: 'Selon la fiche…', citations: [], meta: { territoryId: 'commune:67482', territoryLabel: 'Strasbourg' } }) };
  }));
  window.HTMLElement.prototype.scrollIntoView = () => {};
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const open = async () => { render(createElement(ChatAssistant, { embedded: true })); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const ask = async (text, n) => {
  await waitFor(() => expect(screen.getByRole('textbox')).not.toBeDisabled());
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  await act(async () => { fireEvent.submit(screen.getByRole('textbox').closest('form')); });
  await waitFor(() => expect(bodies).toHaveLength(n));
};

describe('D17: « Utiliser mon plan » in the assistant', () => {
  it('minimises a Mon Parcours answer to { code, status } of open steps of the reviewed list, at most 20', () => {
    expect(planForAssistant(PARCOURS)).toEqual([{ code: 'AIDE_LOGEMENT_DEMANDE', status: 'SUBMITTED' }, { code: 'LOGEMENT_SOCIAL_DEMANDE', status: 'WAITING_ORGANIZATION' }]);
    expect(planForAssistant({ items: Array.from({ length: 30 }, () => ({ stepType: 'FSL_DEMANDE', status: 'READY' })) })).toHaveLength(20);
    expect(planForAssistant(null)).toEqual([]);
  });

  it('closed on the server: no box, and nothing of Mon Parcours is read or sent', async () => {
    featureOpen = false;
    await open();
    expect(screen.queryByTestId('assistant-plan-toggle')).toBeNull();
    await ask('Aide au loyer', 1);
    expect(bodies[0].context).not.toHaveProperty('plan');
    expect(calls).not.toContain('/api/citizen/parcours');
  });

  it('open but not signed in: no box', async () => {
    h.me = { authenticated: false, session: null };
    await open();
    expect(screen.queryByTestId('assistant-plan-toggle')).toBeNull();
  });

  it('open and signed in: an unticked, labelled, described box; unticked sends nothing; ticked sends codes and states only', async () => {
    await open();
    const box = await screen.findByRole('checkbox', { name: 'Utiliser mon plan (Mon Parcours)' });
    expect(box).not.toBeChecked();
    const help = document.getElementById(box.getAttribute('aria-describedby'));
    expect(help).toHaveTextContent(/Jamais vos notes, dates, noms, lieux ou documents/);
    expect(help).toHaveTextContent(/seul l’organisme décide/);

    await ask('Aide au loyer', 1);
    expect(bodies[0].context).not.toHaveProperty('plan');
    expect(calls).not.toContain('/api/citizen/parcours');

    fireEvent.click(box);
    expect(box).toBeChecked();
    await ask('Où en est ma demande d’aide au logement ?', 2);
    expect(bodies[1].context.plan).toEqual([{ code: 'AIDE_LOGEMENT_DEMANDE', status: 'SUBMITTED' }, { code: 'LOGEMENT_SOCIAL_DEMANDE', status: 'WAITING_ORGANIZATION' }]);
    expect(JSON.stringify(bodies[1])).not.toMatch(/Dupont|2026-12-31|ancienne|structureId|title|note|CLOSED/);

    fireEvent.click(box);
    await ask('Et le FSL ?', 3);
    expect(bodies[2].context).not.toHaveProperty('plan');
    expect(window.localStorage.length).toBe(0);
  });

  it('the server refusing the option (PLAN_CONTEXT_NOT_OPEN) hides the box', async () => {
    await open();
    fireEvent.click(await screen.findByTestId('assistant-plan-toggle'));
    fetch.mockImplementationOnce(async (url) => { calls.push(String(url)); return { ok: true, status: 200, json: async () => PARCOURS }; })
      .mockImplementationOnce(async (url, init) => { bodies.push(JSON.parse(init.body)); return { ok: false, status: 400, json: async () => ({ error: 'PLAN_CONTEXT_NOT_OPEN' }) }; });
    await ask('Où en est ma demande ?', 1);
    await waitFor(() => expect(screen.queryByTestId('assistant-plan-toggle')).toBeNull());
  });
});
