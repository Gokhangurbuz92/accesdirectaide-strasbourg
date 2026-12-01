// @vitest-environment jsdom
/**
 * R11 phase D — the request-handling screens without a database: the team's panel (mandatory reason + the sentence the person reads, OTHER needs the
 * additional text, the internal note is sent apart, the payload the server validates), the person's answer panel (explanation, extra text, next step,
 * accept), the « why » panel (codes, no ranking), and axe rules on each.
 */
import '@testing-library/jest-dom/vitest';
import axe from 'axe-core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const pro = vi.hoisted(() => ({ action: vi.fn(), view: vi.fn() }));
vi.mock('@/api/pro-rdv-client', () => ({ proRdvClient: { allocation: { action: pro.action, view: pro.view } }, proRdvRequest: vi.fn() }));
const api = vi.hoisted(() => ({ respondToProposal: vi.fn() }));
vi.mock('@/lib/citizenApi', () => ({ citizenApi: api }));

import RequestActionsPanel from '../../src/components/rdv/RequestActionsPanel.jsx';
import RequestAnswerPanel from '../../src/components/rdv/RequestAnswerPanel.jsx';
import AllocationWhyPanel from '../../src/components/rdv/AllocationWhyPanel.jsx';

afterEach(() => { cleanup(); vi.clearAllMocks(); });
const noViolations = async (node) => {
  const out = await axe.run(node, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } });
  expect(out.violations.map((v) => v.id)).toEqual([]);
};

describe('team panel', () => {
  const appointment = { id: 'a1', status: 'requested', serviceId: 's1', startAt: '2027-01-10T09:00:00.000Z' };
  const mount = (onDone = vi.fn()) => render(h(RequestActionsPanel, { appointment, members: [{ id: 'm2', label: 'Bruno' }], services: [{ id: 's1', name: 'Accueil' }], onDone, onCancel: vi.fn() }));

  it('a refusal cannot be sent without a reason; OTHER needs the extra text; the payload carries codes, the extra text and the separate note', async () => {
    const onDone = vi.fn();
    const { container } = mount(onDone);
    await noViolations(container);
    fireEvent.click(screen.getByTestId('pro-request-kind-REFUSE'));
    fireEvent.click(screen.getByTestId('pro-request-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez un motif');
    expect(pro.action).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('pro-request-reason'), { target: { value: 'OTHER' } });
    fireEvent.click(screen.getByTestId('pro-request-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('courte explication');
    fireEvent.change(screen.getByTestId('pro-request-extra'), { target: { value: 'Le service ferme le 15 janvier.' } });
    fireEvent.change(screen.getByLabelText(/Note interne/), { target: { value: 'note de l’équipe' } });
    expect(screen.getByTestId('pro-request-preview')).toHaveTextContent('Le service ferme le 15 janvier.');
    pro.action.mockResolvedValue({ ok: true, status: 'refused' });
    fireEvent.click(screen.getByTestId('pro-request-submit'));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const body = pro.action.mock.calls[0][0];
    expect(body).toMatchObject({ id: 'a1', kind: 'REFUSE', reasonCode: 'OTHER', citizenExplanationCode: 'OTHER_CONTACT', citizenExtra: 'Le service ferme le 15 janvier.', internalNote: 'note de l’équipe' });
    expect(body.idempotencyKey.length).toBeGreaterThanOrEqual(8);
    await noViolations(container);
  });

  it('a refused target shows the server’s reason codes in words', async () => {
    mount();
    fireEvent.click(screen.getByTestId('pro-request-kind-REASSIGN_INTERNAL'));
    fireEvent.change(screen.getByTestId('pro-request-target'), { target: { value: 'm2' } });
    pro.action.mockRejectedValue({ payload: { message: 'Cette personne ne peut pas recevoir cette demande.', codes: ['ABSENT'] } });
    fireEvent.click(screen.getByTestId('pro-request-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Absent ou structure fermée');
  });
});

describe('person and « why » panels', () => {
  it('the person reads the explanation and the extra text, the next step, and can accept a proposal', async () => {
    const onChanged = vi.fn();
    api.respondToProposal.mockResolvedValue({ ok: true });
    const { container } = render(h(MemoryRouter, null, h(RequestAnswerPanel, { appointment: { id: 'a2', state: 'ALTERNATIVE_PROPOSED',
      request: { kind: 'PROPOSE_SLOT', proposedStartAt: '2027-01-12T09:00:00.000Z', canRespond: true } }, onChanged, onProblem: vi.fn() })));
    expect(screen.getByText('Autre horaire proposé')).toBeInTheDocument();
    await noViolations(container);
    fireEvent.click(screen.getByTestId('rdv-request-accept'));
    await waitFor(() => expect(api.respondToProposal).toHaveBeenCalledWith('a2', 'ACCEPT'));
    cleanup();
    render(h(MemoryRouter, null, h(RequestAnswerPanel, { appointment: { id: 'a3', state: 'REFUSED', request: { kind: 'REFUSE', explanationCode: 'NO_CAPACITY_LATER', extra: 'Réouverture en février.', canRespond: false } }, onChanged, onProblem: vi.fn() })));
    expect(screen.getByTestId('rdv-request-explanation')).toHaveTextContent('liste d’attente');
    expect(screen.getByTestId('rdv-request-extra')).toHaveTextContent('Réouverture en février.');
    expect(screen.queryByTestId('rdv-request-accept')).toBeNull();
  });

  it('« why »: modes and codes in words; members listed without any rank', async () => {
    pro.view.mockResolvedValue({ scope: 'FULL', records: [{ id: 'r', mode: 'AUTO', reasonCodes: ['LOWEST_LOAD_RATIO'], eligibleCount: 2, candidateCount: 3, ruleVersion: 'rdv-team/2', chosen: 'Alice',
      candidates: [{ member: 'Alice', codes: ['ELIGIBLE'] }, { member: 'Bruno', codes: ['ABSENT'] }] }] });
    const { container } = render(h(AllocationWhyPanel, { appointmentId: 'a1' }));
    expect(await screen.findByText(/Charge la plus faible/)).toBeInTheDocument();
    expect(screen.getByText('Absent ou structure fermée')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/rang|classement n°|#1/);
    await noViolations(container);
  });
});
