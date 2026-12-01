// @vitest-environment jsdom
/**
 * R11-H (AUD-220 / AUD-221) — the screens of the backend actions that had none: « Bilan & fin » result / correction / appointment link, and the
 * professional as a signer of an acknowledgement. The server is mocked through `run`; every rule stays server-side.
 */
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/api/pro-rdv-client', () => ({ proRdvRequest: vi.fn() }));
const { default: CaseOutcomeActions } = await import('../../src/components/casework/CaseOutcomeActions.jsx');
const { ProSignerAnswer } = await import('../../src/components/casework/CaseDocuments.jsx');
afterEach(() => cleanup());
const t = (_k, fr, vars) => (vars ? String(fr).replace(/\{\{(\w+)\}\}/g, (_, x) => vars[x]) : fr);
const L = { achievement: { ACHIEVED: 'Atteint', PARTLY_ACHIEVED: 'En partie', NOT_ACHIEVED: 'Non atteint', UNKNOWN: 'Inconnu', PREFER_NOT_TO_SAY: 'x' },
  closureReasons: { GOALS_MET: 'Objectifs atteints', OTHER: 'Autre' }, goalStatuses: { ACTIVE: 'En cours' }, corrections: { WRONG_STATUS: 'Statut erroné', OTHER: 'Autre' },
  signers: {}, intents: {}, requestStatuses: {}, evidence: {}, declineReasons: { NO_REASON_GIVEN: 'Sans motif', DISAGREE_CONTENT: 'Pas d’accord' } };

describe('AUD-220 « Bilan & fin » actions', () => {
  const s = { plan: { goals: [{ goalKey: 'goal-12345678', version: 1, status: 'ACTIVE' }] },
    observations: [{ id: 'o1', dimension: 'SERVICE_DELIVERED', valueCode: 'PARTLY_DELIVERED', source: 'PROFESSIONAL', observedAt: '2026-11-30T10:00:00Z' },
      { id: 'o2', dimension: 'GOAL_ACHIEVEMENT', valueCode: 'ACHIEVED', source: 'CITIZEN', observedAt: '2026-11-30T10:00:00Z' }],
    linkable: [{ id: 'apt-1', startAt: '2026-12-05T09:00:00Z', status: 'confirmed' }] };
  it('records a service result, a goal result, a correction (never of the person\'s answer) and links an appointment', async () => {
    const run = vi.fn(async () => true);
    render(createElement(MemoryRouter, null, createElement(CaseOutcomeActions, { s, L, t, busy: false, run })));
    fireEvent.change(screen.getByTestId('outcome-value'), { target: { value: 'NOT_DELIVERED' } });
    fireEvent.click(screen.getByTestId('outcome-submit'));
    expect(run.mock.calls[0][0]).toEqual({ action: 'outcome', dimension: 'SERVICE_DELIVERED', valueCode: 'NOT_DELIVERED', source: 'PROFESSIONAL' });
    fireEvent.change(screen.getByTestId('outcome-dimension'), { target: { value: 'GOAL_ACHIEVEMENT' } });
    fireEvent.change(screen.getByTestId('outcome-value'), { target: { value: 'ACHIEVED' } });
    fireEvent.click(screen.getByTestId('outcome-submit'));
    expect(run.mock.calls[1][0]).toEqual({ action: 'outcome', dimension: 'GOAL_ACHIEVEMENT', valueCode: 'ACHIEVED', goalKey: 'goal-12345678' });
    const which = screen.getByTestId('correct-observation');
    expect([...which.querySelectorAll('option')].map((o) => o.value)).toEqual(['', 'o1']);   // the person's own answer is not offered
    fireEvent.change(which, { target: { value: 'o1' } });
    fireEvent.change(screen.getByTestId('correct-value'), { target: { value: 'DELIVERED' } });
    fireEvent.click(screen.getByTestId('correct-submit'));
    expect(run.mock.calls[2][0]).toEqual({ action: 'observation_correct', observationId: 'o1', valueCode: 'DELIVERED', correctionReasonCode: 'WRONG_STATUS' });
    fireEvent.change(screen.getByTestId('link-appointment'), { target: { value: 'apt-1' } });
    fireEvent.click(screen.getByTestId('link-submit'));
    await waitFor(() => expect(run.mock.calls[3][0]).toEqual({ action: 'link_appointment', appointmentId: 'apt-1' }));
    for (const id of ['outcome-dimension', 'outcome-value', 'correct-observation', 'link-appointment']) expect(screen.getByTestId(id).closest('label')).toBeTruthy();   // labelled controls
  });
});

describe('AUD-221 the professional as a signer', () => {
  it('opens the request, confirms only after ticking the commitment, with the nonce and the hash; or declines with a reason', async () => {
    const run = vi.fn(async (body, _ok, after) => { if (body.action === 'ack_open') after({ nonce: 'n-1', document: { contentSha256: 'a'.repeat(64) }, statement: { statement: 'Je confirme avoir lu ce document.', language: 'fr' } }); return {}; });
    render(createElement(ProSignerAnswer, { request: { id: 'req-12345678' }, run, busy: false, L, t }));
    fireEvent.click(screen.getByTestId('signer-open'));
    expect(run.mock.calls[0][0]).toEqual({ action: 'ack_open', requestId: 'req-12345678' });
    expect(await screen.findByText('Je confirme avoir lu ce document.')).toBeTruthy();
    expect(screen.getByTestId('signer-give').disabled).toBe(true);
    fireEvent.click(screen.getByTestId('signer-confirm'));
    fireEvent.click(screen.getByTestId('signer-give'));
    expect(run.mock.calls[1][0]).toEqual({ action: 'ack_give', requestId: 'req-12345678', nonce: 'n-1', contentSha256: 'a'.repeat(64), confirm: true });
    fireEvent.click(screen.getByTestId('signer-decline'));
    expect(run.mock.calls[2][0]).toEqual({ action: 'ack_decline', requestId: 'req-12345678', reasonCode: 'NO_REASON_GIVEN' });
  });
});
