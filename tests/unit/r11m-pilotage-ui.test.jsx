// @vitest-environment jsdom
/**
 * R11-M — the « Pilotage » screen (/pro/pilotage; the server is mocked, every rule stays server-side): headings per section, each figure with its
 * definition inline, « non mesuré ici » for a closed function (never zero), the person's answers withheld below 5 respondents with eligible /
 * respondents / non-respondents shown, a member who is not a manager sees their own counts and the managers-only notice, the ABS export is disabled
 * for the running month, the reply window says it is not a legal deadline.
 */
import { createElement } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

const proRdvRequest = vi.fn();
vi.mock('@/api/pro-rdv-client', () => ({ proRdvRequest: (...a) => proRdvRequest(...a) }));
vi.mock('@/components/SEO', () => ({ default: () => null }));
const { default: ProPilotage } = await import('../../src/pages/pro/Pilotage.jsx');

const own = { rows: [{ id: 'caseload.assigned_live_cases', section: 'caseload', value: 3 }, { id: 'caseload.tasks_overdue', section: 'caseload', value: 1 }] };
const structure = (complete = true) => ({ smallCell: 5, period: { kind: complete ? 'month' : 'month_to_date', label: '2026-11', from: '2026-10-31T23:00:00.000Z', to: '2026-11-30T23:00:00.000Z', complete },
  withheldCapabilities: ['pro.referrals'], stalledReferrals: [{ what: 'SOCIAL_REFERRAL', family: 'social', side: 'SENDER', referralId: 's1', why: 'NO_ANSWER_IN_WINDOW', next: 'OTHER_ORGANISATION', days: 4, responsible: { kind: 'OTHER_ORGANISATION' } }],
  replyWindow: { pro: { days: 5, declared: false }, social: { days: 10, declared: false } },
  rows: [{ id: 'ops.active_accompaniments', section: 'operations', value: 7 }, { id: 'ref.out.accepted', section: 'referrals', value: null },
    { id: 'out.citizen_receipt', section: 'outcomes', value: null, respondents: { eligible: 9, respondents: 3, nonRespondents: 6, withheld: true, cells: null } },
    { id: 'ref.reply_hours', section: 'referrals', value: { n: 3, median: null, p90: null }, note: { unanswered: 2 } }] });

afterEach(() => { cleanup(); proRdvRequest.mockReset(); });
const renderPage = () => render(createElement(MemoryRouter, null, createElement(ProPilotage)));

describe('R11-M Pilotage screen', () => {
  it('managers: sections, values with inline definitions, unknown as « non mesuré », withheld answers, stalled referral, reply window wording', async () => {
    proRdvRequest.mockImplementation(async (_p, o) => (o.query.view === 'caseload' ? own : structure(true)));
    renderPage();
    expect(await screen.findByTestId('pilotage-value-ops.active_accompaniments')).toHaveTextContent('7');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Pilotage de la structure');
    for (const h of ['Aujourd’hui', 'Orientations', 'Résultats observés']) expect(screen.getByRole('heading', { name: h })).toBeTruthy();
    expect(screen.getByTestId('pilotage-metric-ops.active_accompaniments')).toHaveTextContent('Un rendez-vous seul n’en est pas un');
    expect(screen.getByTestId('pilotage-metric-ref.out.accepted')).toHaveTextContent('Non mesuré ici');
    const receipt = screen.getByTestId('pilotage-metric-out.citizen_receipt');
    expect(receipt).toHaveTextContent('Personnes concernées : 9 · ont répondu : 3 · sans réponse : 6');
    expect(receipt).toHaveTextContent('Moins de 5 réponses');
    expect(screen.getByTestId('pilotage-metric-ref.reply_hours')).toHaveTextContent('Sans réponse à ce jour : 2');
    expect(screen.getByTestId('pilotage-stalled')).toHaveTextContent('l’autre structure');
    expect(screen.getAllByText(/pas un délai légal/).length).toBeGreaterThan(0);
    expect(screen.getByTestId('pilotage-abs')).not.toBeDisabled();
    expect(screen.getByLabelText('Jours (2 à 30)')).toHaveAttribute('type', 'number');
  });
  it('the running month cannot be exported', async () => {
    proRdvRequest.mockImplementation(async (_p, o) => (o.query.view === 'caseload' ? own : structure(false)));
    renderPage();
    await waitFor(() => expect(screen.getByTestId('pilotage-abs')).toBeDisabled());
  });
  it('a member who is not a manager: own counts and the managers-only notice', async () => {
    proRdvRequest.mockImplementation(async (_p, o) => { if (o.query.view === 'caseload') return own; throw Object.assign(new Error('403'), { status: 403, payload: { code: 'PILOTAGE_MANAGERS_ONLY' } }); });
    renderPage();
    expect(await screen.findByTestId('pilotage-denied')).toHaveTextContent('réservé aux responsables');
    expect(await screen.findByTestId('pilotage-value-caseload.assigned_live_cases')).toHaveTextContent('3');
  });
});
