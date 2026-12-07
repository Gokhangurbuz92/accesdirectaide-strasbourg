// @vitest-environment jsdom
/**
 * R12.1 (D4-§58-08) — the ADA administrators' organisation card shows the versioned agreement reference (api/_services/structure-terms.js
 * agreementOverview): a listed organisation without any acceptance says that listing is not participation; an outdated acceptance names the version in
 * force; a signatory who left is said. An older server answer without `agreement` shows nothing. No JSX in the body.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ apiClient: { admin: { getOrganizations: vi.fn(), setOrganizationActivity: vi.fn() } } }));
vi.mock('@/api/client', () => api);
vi.mock('@/components/admin/VerificationPanel', () => ({ default: () => null }));

import AdminOrganizations from '../../src/pages/admin/Organizations.jsx';

afterEach(() => { cleanup(); api.apiClient.admin.getOrganizations.mockReset(); });
const org = (/** @type {string} */ id, /** @type {any} */ agreement) => ({ id, nom: `Organisation ${id}`, ville: 'Strasbourg', statut: 'actif', identity: 'VERIFIED',
  public: { visible: true, reasons: [] }, activeMembers: 1, canReceiveNew: true, publicationHold: null, ...(agreement === undefined ? {} : { agreement }) });
const show = async (/** @type {any[]} */ organizations) => {
  api.apiClient.admin.getOrganizations.mockResolvedValue({ organizations, total: organizations.length, limit: 200 });
  render(h(MemoryRouter, { initialEntries: ['/admin/organizations'] }, h(Routes, null, h(Route, { path: '/admin/organizations', element: h(AdminOrganizations) }))));
  return screen.findAllByTestId('admin-org');
};

describe('R12.1 D4-§58-08: agreement reference on the organisation card', () => {
  it('none, outdated with a departed signatory, and current', async () => {
    const cards = await show([
      org('none', { document: 'conditions-structures', required: 'v12-2026-12-03', accepted: null, satisfied: false, signatoryActive: false }),
      org('old', { document: 'conditions-structures', required: 'v12-2026-12-03', accepted: 'v9-2026-11-23', satisfied: false, signatoryActive: false }),
      org('ok', { document: 'conditions-structures', required: 'v12-2026-12-03', accepted: 'v12-2026-12-03', satisfied: true, signatoryActive: true }),
      org('legacy'),
    ]);
    const agreement = cards.map((c) => c.querySelector('[data-testid="admin-org-agreement"]')?.textContent || null);
    expect(agreement[0]).toContain('n’est pas une participation');
    expect(agreement[1]).toContain('Acceptées : v9-2026-11-23');
    expect(agreement[1]).toContain('version en vigueur v12-2026-12-03 à accepter');
    expect(agreement[1]).toContain('aucun·e administrateur·rice actif·ve parmi les signataires');
    expect(agreement[2]).toBe('Acceptées : v12-2026-12-03');
    expect(agreement[3]).toBeNull();
  });
});
