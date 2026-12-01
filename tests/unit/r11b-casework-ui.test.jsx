// @vitest-environment jsdom
/**
 * R11 phase B — interface of the case work (the server is mocked; every rule stays server-side):
 *   - intake panel: the next step is a labelled radio group; nothing is sent without it (error said in a live region and focused); an appointment without
 *     an account says why no follow-up can be opened; a capability closed reads « pas encore ouvert », not an error;
 *   - « Mes accompagnements »: a proposal shows what is shared and offers accept / refuse; refusing is said to have no effect on the rest.
 */
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const proRdvRequest = vi.fn();
vi.mock('@/api/pro-rdv-client', () => ({ proRdvRequest: (...a) => proRdvRequest(...a) }));
const citizen = { accompaniments: vi.fn(), accompanimentAction: vi.fn() };
vi.mock('@/lib/citizenApi', () => ({ citizenApi: citizen }));
vi.mock('@/components/SEO', () => ({ default: () => null }));

const { default: CaseIntakePanel } = await import('../../src/components/casework/CaseIntakePanel.jsx');
const { default: CompteAccompagnements } = await import('../../src/pages/CompteAccompagnements.jsx');
const intake = (over = {}) => ({ appointment: { id: 'a1', startAt: new Date().toISOString(), status: 'confirmed', hasAccount: true }, intake: null, candidates: [], members: [{ id: 'm1', email: 'm1@example.test' }], narrative: 'sealed-row', vocab: {}, ...over });

afterEach(() => { cleanup(); proRdvRequest.mockReset(); citizen.accompaniments.mockReset(); citizen.accompanimentAction.mockReset(); });

describe('CaseIntakePanel', () => {
  it('a labelled next-step group; nothing is sent without a choice; the choice is sent with an idempotency key', async () => {
    proRdvRequest.mockResolvedValueOnce(intake());
    render(createElement(MemoryRouter, null, createElement(CaseIntakePanel, { appointmentId: 'a1' })));
    expect(await screen.findByRole('group', { name: /Suite donnée/ })).toBeTruthy();
    fireEvent.click(screen.getByTestId('intake-submit'));
    expect((await screen.findByTestId('intake-problem')).textContent).toMatch(/Choisissez la suite/);
    expect(proRdvRequest).toHaveBeenCalledTimes(1);
    proRdvRequest.mockResolvedValueOnce({ caseId: 'c1', episode: { id: 'e1', kind: 'ONE_OFF', status: 'CLOSED' } });
    fireEvent.click(screen.getByTestId('intake-next-ONE_OFF_INTERVENTION'));
    fireEvent.change(screen.getByTestId('intake-summary'), { target: { value: 'Aide pour un formulaire' } });
    fireEvent.click(screen.getByTestId('intake-submit'));
    await screen.findByTestId('intake-recorded');
    const [, opts] = proRdvRequest.mock.calls[1];
    expect(opts.body).toMatchObject({ action: 'intake', appointmentId: 'a1', nextStep: 'ONE_OFF_INTERVENTION', summary: 'Aide pour un formulaire' });
    expect(String(opts.body.idempotencyKey).length).toBeGreaterThanOrEqual(8);
  });
  it('no account: explained, no form', async () => {
    proRdvRequest.mockResolvedValueOnce(intake({ appointment: { id: 'a1', hasAccount: false } }));
    render(createElement(MemoryRouter, null, createElement(CaseIntakePanel, { appointmentId: 'a1' })));
    expect((await screen.findByTestId('intake-no-account')).textContent).toMatch(/aucun compte/);
    expect(screen.queryByTestId('intake-form')).toBeNull();
  });
  it('a closed capability reads « pas encore ouvert »', async () => {
    proRdvRequest.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 503, payload: { error: 'CAPABILITY_NOT_OPEN' } }));
    render(createElement(MemoryRouter, null, createElement(CaseIntakePanel, { appointmentId: 'a1' })));
    expect(await screen.findByTestId('intake-not-open')).toBeTruthy();
  });
});

describe('Mes accompagnements', () => {
  it('a proposal says what is shared and that refusing changes nothing else; refusing sends the decision', async () => {
    citizen.accompaniments.mockResolvedValue({ narrative: 'sealed-row', accompaniments: [{ caseId: 'c1', organization: 'Org', triage: false, contact: null, sharedItems: ['MEETING_RECORDS'], live: false, changeRequested: false,
      episodes: [{ id: 'e1', kind: 'FOLLOW_UP', status: 'PROPOSED', openedAt: new Date().toISOString(), canAnswer: true, canWithdraw: false }], goals: [], tasks: [], contacts: [] }] });
    citizen.accompanimentAction.mockResolvedValue({});
    render(createElement(MemoryRouter, null, createElement(CompteAccompagnements)));
    await screen.findByTestId('accompagnement-accept');
    expect(screen.getByTestId('compte-accompagnements').textContent).toMatch(/ne change rien/);
    expect(screen.getByTestId('compte-accompagnements').textContent).toMatch(/comptes rendus de vos entretiens/);
    fireEvent.click(screen.getByTestId('accompagnement-refuse'));
    await waitFor(() => expect(citizen.accompanimentAction).toHaveBeenCalledWith({ action: 'decide', episodeId: 'e1', decision: 'refuse' }));
  });
});
