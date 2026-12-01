// @vitest-environment jsdom
/**
 * R11-H (wtHFIX) — rendered UI states of the remaining audit findings: one state per call in the coordination panel (AUD-227), the request indicators
 * read from the dictionary with a Paris period (AUD-224).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createElement } from 'react';
import { render as rtl, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
const render = (el) => rtl(createElement(MemoryRouter, null, el));

const rdv = vi.hoisted(() => ({ view: vi.fn(), offer: vi.fn() }));
vi.mock('@/api/pro-rdv-client', () => ({ proRdvClient: { allocation: rdv } }));
const { default: AllocationQueuePanel } = await import('../../src/components/rdv/AllocationQueuePanel.jsx');
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const QUEUE = { uncoveredServices: [], unassigned: [], waitlist: [] };
describe('AUD-227 / AUD-224 coordination panel', () => {
  it('a failing indicators call never reads as a queue failure; the queue renders and no « Chargement… » stays', async () => {
    rdv.view.mockImplementation(async (v) => {
      if (v === 'queue') return QUEUE;
      if (v === 'fairness') return { members: [] };
      throw Object.assign(new Error('x'), { status: 500, payload: { code: 'server' } });
    });
    render(createElement(AllocationQueuePanel, { manager: true }));
    expect(await screen.findByTestId('allocation-indicators-degraded')).toBeTruthy();
    expect(screen.queryByTestId('allocation-queue-degraded')).toBeNull();
    expect(screen.getByText('Services que personne ne peut recevoir')).toBeTruthy();
    expect(screen.queryByText('Chargement…')).toBeNull();
    expect(rdv.view).toHaveBeenCalledWith('indicators', { period: 'month_to_date' });
  });
  it('a failing queue shows its own notice and no endless « Chargement… »; the indicators still show with dictionary labels and the Paris period', async () => {
    rdv.view.mockImplementation(async (v) => {
      if (v === 'queue') throw Object.assign(new Error('x'), { status: 503, payload: { code: 'CAPABILITY_NOT_OPEN' } });
      if (v === 'fairness') return { members: [] };
      return { available: true, period: { kind: 'month_to_date', from: '2026-11-30T23:00:00.000Z', timeZone: 'Europe/Paris' }, metrics: { requestsReceived: 'req.received', expired: 'req.expired' },
        counts: { requestsReceived: 4, expired: 1, refusedByReason: {} } };
    });
    render(createElement(AllocationQueuePanel, { manager: true }));
    const q = await screen.findByTestId('allocation-queue-degraded');
    expect(q.getAttribute('data-kind')).toBe('NOT_OPEN');
    expect(screen.queryByText('Chargement…')).toBeNull();
    const ind = await screen.findByTestId('allocation-indicators');
    expect(ind.textContent).toMatch(/Demandes reçues : 4/);
    expect(ind.textContent).toMatch(/Demandes expirées sans réponse : 1/);
    expect(screen.getByText(/Demandes du mois en cours, depuis le 1 décembre 2026/)).toBeTruthy();
  });
});
