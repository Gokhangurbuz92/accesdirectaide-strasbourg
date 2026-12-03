// @vitest-environment jsdom
/**
 * R12 S2 (support AIPD risk S2) — what a person sees: nothing while the operator is available and on time; during an absence or a backlog, an honest
 * notice (recorded anyway, the legal due date — promised only when the operator is back before it —, the emergency numbers the site already lists, the CNIL
 * at any time); the complaint route reuses the APPROVED text p36_operator_v20 word for word; the due date is the legal calendar day (not shifted to the
 * next day by Paris time); the administrator panel lists references and dates, extends and records an absence, and shows the requests that block a
 * planned absence.
 */
import '@testing-library/jest-dom/vitest';
import fs from 'node:fs';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ apiClient: { admin: { k5: vi.fn() } } }));
vi.mock('@/api/client', () => api);
import OperatorAvailabilityNotice, { FALC_ABSENCE_LINES } from '../../src/components/support/OperatorAvailabilityNotice.jsx';
import ComplaintRecourse from '../../src/components/support/ComplaintRecourse.jsx';
import RequestDeadlines from '../../src/pages/admin/k5/RequestDeadlines.jsx';
import { formatDueDate } from '../../src/components/support/dueDate.js';
import { FalcProvider } from '../../src/contexts/FalcContext.jsx';
import { LEGAL_DRAFTS_V20_P36_OPERATOR } from '../../src/config/legal-drafts.js';
import { EMERGENCY_NUMBERS } from '../../src/components/help/EmergencyNumbers.jsx';

afterEach(() => { cleanup(); vi.clearAllMocks(); try { globalThis.localStorage.clear(); } catch { /* none */ } });

describe('R12 S2 public notice', () => {
  it('nothing while the operator is available and on time', () => {
    const { container } = render(h(OperatorAvailabilityNotice, { availability: { absence: null, dueAt: '2027-01-03T23:59:59.999Z', delayed: false } }));
    expect(container).toBeEmptyDOMElement();
    expect(render(h(OperatorAvailabilityNotice, { availability: null })).container).toBeEmptyDOMElement();
  });
  it('planned absence, back before the due date: the absence, recorded anyway, the promised legal date, emergency numbers, CNIL', () => {
    render(h(OperatorAvailabilityNotice, { availability: { absence: { until: '2026-12-20', planned: true }, dueAt: '2027-01-03T23:59:59.999Z', dueBeforeReturn: false, delayed: false } }));
    const n = screen.getByTestId('operator-availability');
    expect(n).toHaveAttribute('data-state', 'planned');
    expect(screen.getByRole('region', { name: /exploitant d’AccesDirectAide est absent/ })).toBe(n);
    expect(n).toHaveTextContent('Elle est absente jusqu’au 20 décembre 2026 inclus.');
    expect(n).toHaveTextContent('Votre demande est quand même enregistrée');
    expect(screen.getByTestId('operator-availability-due')).toHaveTextContent('la réponse vous sera donnée au plus tard le 3 janvier 2027');
    for (const num of EMERGENCY_NUMBERS) expect(screen.getByRole('link', { name: num })).toHaveAttribute('href', `tel:${num}`);
    expect(n).toHaveTextContent('RGPD, article 77');
    expect(screen.getByRole('link', { name: 'www.cnil.fr' })).toHaveAttribute('href', 'https://www.cnil.fr');
  });
  it('unplanned absence lasting past the due date, or a backlog: the date is what is OWED, never promised', () => {
    render(h(OperatorAvailabilityNotice, { availability: { absence: { until: '2027-01-20', planned: false }, dueAt: '2027-01-03T23:59:59.999Z', dueBeforeReturn: true } }));
    expect(screen.getByTestId('operator-availability')).toHaveAttribute('data-state', 'unplanned');
    expect(screen.getByTestId('operator-availability')).toHaveTextContent('indisponible au moins jusqu’au 20 janvier 2027');
    expect(screen.getByTestId('operator-availability-due')).toHaveTextContent('la réponse est due au plus tard le 3 janvier 2027. S’il n’est pas respecté, vous pouvez saisir la CNIL.');
    cleanup();
    render(h(OperatorAvailabilityNotice, { availability: { absence: null, dueAt: '2027-01-03T23:59:59.999Z', delayed: true } }));
    expect(screen.getByTestId('operator-availability')).toHaveAttribute('data-state', 'delayed');
    expect(screen.getByTestId('operator-availability')).toHaveTextContent('Certaines demandes n’ont pas reçu de réponse dans le délai prévu.');
    expect(screen.getByTestId('operator-availability-due')).toHaveTextContent('est due au plus tard');
  });
  it('FALC draft (French, left to right) only when « Facile à lire » is on', () => {
    globalThis.localStorage.setItem('falc-mode', 'true');
    render(h(FalcProvider, null, h(OperatorAvailabilityNotice, { availability: { absence: { until: '2026-12-20', planned: true }, dueAt: '2027-01-03T23:59:59.999Z' } })));
    const f = screen.getByTestId('operator-availability-falc');
    expect(f).toHaveAttribute('lang', 'fr'); expect(f).toHaveAttribute('dir', 'ltr');
    for (const l of FALC_ABSENCE_LINES) expect(f).toHaveTextContent(l);
    expect(FALC_ABSENCE_LINES.every((l) => l.split(' ').length <= 12)).toBe(true);
  });
  it('the due date is the legal calendar day (23:59:59.999 UTC is not the next day)', () => {
    expect(formatDueDate('2027-01-03T23:59:59.999Z')).toBe('3 janvier 2027');
  });
});

describe('R12 S2 complaint route', () => {
  it('reuses the approved text p36_operator_v20 word for word (French default) and gives the CNIL route', () => {
    const src = fs.readFileSync('src/components/support/ComplaintRecourse.jsx', 'utf8');
    expect(src).toContain(JSON.stringify(LEGAL_DRAFTS_V20_P36_OPERATOR));
    render(h(ComplaintRecourse, {}));
    expect(screen.getByTestId('complaint-recourse-operator')).toHaveTextContent(LEGAL_DRAFTS_V20_P36_OPERATOR);
    expect(screen.getByRole('link', { name: 'www.cnil.fr' })).toBeInTheDocument();
    expect(screen.queryByTestId('complaint-recourse-ddd')).toBeNull();
  });
  it('for accessibility, the Défenseur des droits route of the accessibility statement (its approved wording and keys)', () => {
    render(h(ComplaintRecourse, { accessibility: true }));
    expect(screen.getByTestId('complaint-recourse-ddd')).toHaveTextContent('vous pouvez saisir le Défenseur des droits');
    expect(screen.getByRole('link', { name: 'Saisir le Défenseur des droits' })).toHaveAttribute('href', 'https://formulaire.defenseurdesdroits.fr/');
    expect(fs.readFileSync('src/pages/Accessibilite.jsx', 'utf8')).toContain("'Si vous constatez un défaut d’accessibilité qui vous empêche d’accéder à un contenu ou à une fonctionnalité, que vous nous le signalez et que vous n’obtenez pas de réponse satisfaisante, vous pouvez saisir le Défenseur des droits.'");
  });
});

const DATA = {
  ok: true,
  items: [
    { kind: 'DSR', id: 'd-1', reference: 'd-1', category: 'DELETE', statutory: true, receivedAt: '2026-11-25T09:00:00.000Z', firstDueAt: '2026-12-25T23:59:59.999Z', dueAt: '2026-12-25T23:59:59.999Z', extended: false, extendedMonths: 0, canExtend: true, threshold: 'D10', overdue: false, daysLeft: 9 },
    { kind: 'SUPPORT', id: 's-1', reference: 'S-ABCDEFGHJK', category: 'COMPLAINT', statutory: false, receivedAt: '2026-10-01T09:00:00.000Z', firstDueAt: '2026-11-01T23:59:59.999Z', dueAt: '2026-11-01T23:59:59.999Z', extended: false, extendedMonths: 0, canExtend: false, threshold: 'OVERDUE', overdue: true, daysLeft: -45 },
  ],
  counts: { open: 2, statutoryOpen: 1, dueSoon: 1, statutoryDueSoon: 1, overdue: 1, statutoryOverdue: 0, extended: 0 },
  absence: null,
};

describe('R12 S2 administrator panel', () => {
  it('lists references and dates; extends a rights request with months and reason', async () => {
    api.apiClient.admin.k5.mockResolvedValue(DATA);
    render(h(RequestDeadlines));
    await waitFor(() => expect(screen.getAllByTestId('admin-request-deadline')).toHaveLength(2));
    expect(api.apiClient.admin.k5).toHaveBeenCalledWith('request-deadlines');
    expect(screen.getByTestId('admin-request-deadlines-counts')).toHaveTextContent('2 ouverte(s) · 1 à échéance dans 10 jours ou moins · 1 en retard');
    const [dsr, support] = screen.getAllByTestId('admin-request-deadline');
    expect(dsr).toHaveTextContent('25 décembre 2026');
    expect(support).toHaveAttribute('data-state', 'overdue');
    expect(support.querySelector('button')).toBeNull();   // an internal target is never « extended »
    fireEvent.click(screen.getByRole('button', { name: 'Prolonger' }));
    fireEvent.change(screen.getByLabelText('Prolonger de'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/Raison communiquée à la personne/), { target: { value: 'Plusieurs structures détiennent des données à rassembler.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Informer la personne et prolonger' }));
    await waitFor(() => expect(api.apiClient.admin.k5).toHaveBeenCalledWith('request-deadlines', { action: 'extend', kind: 'DSR', id: 'd-1', months: 2, reason: 'Plusieurs structures détiennent des données à rassembler.' }));
  });
  it('a refused planned absence shows the requests to answer or extend first', async () => {
    api.apiClient.admin.k5.mockImplementation(async (path, body) => {
      if (!body) return DATA;
      throw Object.assign(new Error('409'), { status: 409, payload: { error: 'ABSENCE_CONFLICTS', message: 'Des demandes de droits arriveraient à échéance pendant l’absence : répondez-y ou prolongez-les d’abord.', conflicts: [DATA.items[0]] } });
    });
    render(h(RequestDeadlines));
    await waitFor(() => expect(screen.getAllByTestId('admin-request-deadline')).toHaveLength(2));
    fireEvent.change(screen.getByLabelText('Du'), { target: { value: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('Au (inclus)'), { target: { value: '2026-12-31' } });
    expect(screen.getByRole('group', { name: 'Nature de l’absence' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer l’absence' }));
    await waitFor(() => expect(screen.getByTestId('admin-absence-conflicts')).toHaveTextContent('d-1'));
    expect(api.apiClient.admin.k5).toHaveBeenCalledWith('request-deadlines', { action: 'absence', from: '2026-12-20', until: '2026-12-31', planned: true });
    expect(screen.getByTestId('admin-absence-conflicts')).toHaveTextContent('prolongation encore possible');
  });
});
