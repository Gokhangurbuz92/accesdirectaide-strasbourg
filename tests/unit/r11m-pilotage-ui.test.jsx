// @vitest-environment jsdom
/**
 * R11-M — the « Pilotage » screen (/pro/pilotage; the server is mocked, every rule stays server-side): headings per section, each figure with its
 * definition inline, « non mesuré ici » for a closed function (never zero), the person's answers withheld below 5 respondents with eligible /
 * respondents / non-respondents shown, a member who is not a manager sees their own counts and the managers-only notice, the ABS export is disabled
 * for the running month, the reply window says it is not a legal deadline.
 */
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

const proRdvRequest = vi.fn();
vi.mock('@/api/pro-rdv-client', () => ({ proRdvRequest: (...a) => proRdvRequest(...a) }));
vi.mock('@/components/SEO', () => ({ default: () => null }));
const { default: ProPilotage } = await import('../../src/pages/pro/Pilotage.jsx');

const own = { rows: [{ id: 'caseload.assigned_live_cases', section: 'caseload', value: 3 }, { id: 'caseload.tasks_overdue', section: 'caseload', value: 1 }] };
const structure = (complete = true, extra = {}) => ({ smallCell: 5, absExport: true, scope: 'STRUCTURE', classification: 'INTERNAL_RESTRICTED', ...extra, period: { kind: complete ? 'month' : 'month_to_date', label: '2026-11', from: '2026-10-31T23:00:00.000Z', to: '2026-11-30T23:00:00.000Z', complete },
  withheldCapabilities: ['pro.referrals'], stalledReferrals: [{ what: 'SOCIAL_REFERRAL', family: 'social', side: 'SENDER', referralId: 's1', why: 'NO_ANSWER_IN_WINDOW', next: 'OTHER_ORGANISATION', days: 4, responsible: { kind: 'OTHER_ORGANISATION' } }],
  replyWindow: { pro: { days: 5, declared: false }, social: { days: 10, declared: false } },
  rows: [{ id: 'ops.active_accompaniments', section: 'operations', value: 7 }, { id: 'ref.out.accepted', section: 'referrals', value: null },
    { id: 'out.citizen_receipt', section: 'outcomes', value: null, respondents: { eligible: 9, respondents: 3, nonRespondents: 6, withheld: true, cells: null } },
    { id: 'ref.reply_hours', section: 'referrals', value: { n: 3, median: null, p90: null }, note: { unanswered: 2 } },
    { id: 'out.episodes_closed', section: 'outcomes', value: 7, breakdown: { GOALS_MET: null, MOVED_AWAY: null }, breakdownMasked: ['GOALS_MET', 'MOVED_AWAY'] },
    { id: 'ref.in.received', section: 'referrals', value: null, status: 'NOT_MEASURED_IN_SCOPE' },
    { id: 'q.receipt_unconfirmed', section: 'quality', value: 4, denominator: 7 }, { id: 'q.service_unknown', section: 'quality', value: null, status: 'NOT_MEASURED' }] });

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
  it('the running month says it is protected; the export is always the last complete quarter (one time grain) and is refused when it cannot be journalised', async () => {
    proRdvRequest.mockImplementation(async (_p, o) => {
      if (o.query.view === 'caseload') return own;
      if (o.query.format === 'abs') throw Object.assign(new Error('503'), { status: 503, payload: { error: 'PILOTAGE_EXPORT_AUDIT_FAILED' } });
      return structure(false);
    });
    renderPage();
    expect(await screen.findByText(/Mois en cours : les chiffres de moins de 5 personnes distinctes sont masqués/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('pilotage-abs'));
    expect(await screen.findByText(/n’a pas pu être journalisé/)).toBeTruthy();
    expect(proRdvRequest.mock.calls.find(([, o]) => o?.query?.format === 'abs')[1].query).toEqual({ format: 'abs', period: 'quarter' });
  });
  it('owner decision 02/12/2026: internal label, « non mesuré » with its reason (never 0), masked breakdown cells, the unknown / unconfirmed rows', async () => {
    proRdvRequest.mockImplementation(async (_p, o) => (o.query.view === 'caseload' ? own : structure(true)));
    renderPage();
    expect(await screen.findByTestId('pilotage-classification')).toHaveTextContent('Usage interne de la structure — chiffres non anonymes');
    expect(screen.getByTestId('pilotage-metric-ref.in.received')).toHaveTextContent('Non mesuré à l’échelle de vos unités');
    expect(screen.getByTestId('pilotage-metric-q.service_unknown')).toHaveTextContent('Non mesuré ici — fonction indisponible');
    expect(screen.getByTestId('pilotage-metric-q.service_unknown')).not.toHaveTextContent(/^.*\b0\b/);
    expect(screen.getByTestId('pilotage-metric-out.episodes_closed')).toHaveTextContent('masqué (moins de 5 personnes');
    expect(screen.getByTestId('pilotage-metric-q.receipt_unconfirmed')).toHaveTextContent('Aide reçue non confirmée par la personne');
    expect(screen.getByTestId('pilotage-metric-q.receipt_unconfirmed')).toHaveTextContent('Une étape administrative terminée ne prouve pas');
    expect(screen.getByText(/Ce seuil seul ne prouve pas l’anonymat/)).toBeTruthy();
  });
  it('a unit manager: the units’ figures, no export button', async () => {
    proRdvRequest.mockImplementation(async (_p, o) => (o.query.view === 'caseload' ? own : structure(true, { absExport: false, scope: 'UNITS' })));
    renderPage();
    expect(await screen.findByTestId('pilotage-scope')).toHaveTextContent('vos unités seulement');
    expect(screen.queryByTestId('pilotage-abs')).toBeNull();
  });
  it('R12: no legal basis declared yet — the page says so and opens the « Base juridique de la structure » form for an administrator (never « réservé aux responsables »)', async () => {
    const refusal = () => Object.assign(new Error('403'), { status: 403, payload: { error: 'LEGAL_BASIS_NOT_RECORDED' } });
    proRdvRequest.mockImplementation(async (p) => {
      if (p === '/api/pro/legal-basis') return { canDeclare: true, textVersion: 'declaration-base-juridique-v1-2026-12-02', declarations: [] };
      throw refusal();
    });
    renderPage();
    expect(await screen.findByTestId('pilotage-denied')).toHaveTextContent('tant que votre structure n’a pas déclaré la base juridique');
    expect(screen.getByTestId('pilotage-denied')).not.toHaveTextContent('réservé aux responsables');
    expect(await screen.findByTestId('legal-basis-missing')).toBeTruthy();
    expect(screen.getByTestId('legal-basis-section')).toHaveAttribute('open');
    const form = screen.getByTestId('legal-basis-form');
    expect(form).toHaveTextContent('point e)'); expect(form).toHaveTextContent('point f)');
    expect(screen.getByRole('button', { name: 'Enregistrer la déclaration' })).toBeDisabled();
  });
  it('a member who is not a manager: own counts and the managers-only notice', async () => {
    proRdvRequest.mockImplementation(async (_p, o) => { if (o.query.view === 'caseload') return own; throw Object.assign(new Error('403'), { status: 403, payload: { code: 'PILOTAGE_MANAGERS_ONLY' } }); });
    renderPage();
    expect(await screen.findByTestId('pilotage-denied')).toHaveTextContent('réservé aux responsables');
    expect(await screen.findByTestId('pilotage-value-caseload.assigned_live_cases')).toHaveTextContent('3');
  });
});
