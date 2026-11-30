// @vitest-environment jsdom
/**
 * B4 (owner decision 30/11/2026) — gaps before pro.referrals / citizen.orientation_records open: a dossier encrypted at the certified host is answered in
 * « Mes dossiers chiffrés » (its key opens it there), never by a plain « accept » that would leave the encrypted access pending.
 */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ referrals: vi.fn(), decideReferral: vi.fn(), dossierReferent: vi.fn(), decideReferent: vi.fn(), endReferent: vi.fn() }));
vi.mock('@/lib/citizenApi', () => ({ citizenApi: api }));
vi.mock('@/components/SEO', () => ({ default: () => null }));

import CompteOrientations from '../../src/pages/CompteOrientations.jsx';
import { setLanguage } from '../../src/i18n/index.js';

const base = { dossierId: 'd1', from: 'Org test X', to: 'Org test Y', status: 'PENDING_CITIZEN', reasonCode: 'HOUSING', message: '', responseCode: null, respondedAt: null, closedAt: null,
  suggested: null, previousId: null, nextId: null, nextAction: { code: 'CITIZEN_DECIDE', by: 'CITIZEN' }, needsFollowUp: false };
beforeEach(() => { for (const f of Object.values(api)) f.mockReset(); api.dossierReferent.mockResolvedValue({ available: true, referent: null, proposal: null }); });
afterEach(async () => { cleanup(); await act(async () => { await setLanguage('fr', { persist: false }); }); });

describe('B4 — Mes orientations', () => {
  it('an encrypted (HDS) dossier: no accept / refuse buttons here, a link to Mes dossiers chiffrés', async () => {
    api.referrals.mockResolvedValue({ referrals: [{ ...base, id: 'h', hdsDossier: true }] });
    render(h(MemoryRouter, null, h(CompteOrientations)));
    await waitFor(() => expect(screen.getByTestId('orientation-hds-answer')).toBeInTheDocument());
    expect(screen.queryByTestId('orientation-accept')).toBeNull();
    expect(screen.getByRole('link', { name: 'Mes dossiers chiffrés' })).toHaveAttribute('href', '/compte/dossiers-chiffres');
  });
  it('a plain dossier keeps its accept / refuse buttons', async () => {
    api.referrals.mockResolvedValue({ referrals: [{ ...base, id: 'p', hdsDossier: false }] });
    render(h(MemoryRouter, null, h(CompteOrientations)));
    await waitFor(() => expect(screen.getByTestId('orientation-accept')).toBeInTheDocument());
    expect(screen.queryByTestId('orientation-hds-answer')).toBeNull();
  });
});
