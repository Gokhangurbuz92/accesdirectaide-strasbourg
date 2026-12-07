// @vitest-environment jsdom
/**
 * R12.1 (D4-§24-01) — the support page shows, for each request, the fixed help pages of its category (api/_services/support.js SUPPORT_HELP_PATHS) as
 * suggestions for the agent: plain links, nothing is sent by itself; a request without them shows nothing. Synthetic data. No JSX.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ apiClient: { admin: { k5: vi.fn() } } }));
vi.mock('@/api/client', () => api);
import AdminSupport from '../../src/pages/admin/k5/Support.jsx';

afterEach(() => { cleanup(); api.apiClient.admin.k5.mockReset(); });

describe('R12.1 D4-§24-01: help pages to suggest on the support page', () => {
  it('lists the category’s help pages as links; none when the server gives none', async () => {
    const base = { status: 'OPEN', createdAt: '2026-12-07T10:00:00.000Z', message: 'Demande synthétique', contact: null, routedTo: null };
    api.apiClient.admin.k5.mockImplementation(async (/** @type {string} */ p) => (p === 'support'
      ? { tickets: false, requests: [{ ...base, id: 'r1', category: 'PRIVACY', helpPaths: ['/politique-confidentialite', '/securite-et-rgpd'] }, { ...base, id: 'r2', category: 'OTHER' }] }
      : { items: [], counts: {} }));
    render(createElement(MemoryRouter, {}, createElement(AdminSupport)));
    const reqs = await screen.findAllByTestId('admin-support-request');
    expect(reqs).toHaveLength(2);
    const hints = screen.getAllByTestId('admin-support-help-paths');
    expect(hints).toHaveLength(1);
    expect(hints[0]).toHaveTextContent('Pages d’aide à proposer : /politique-confidentialite, /securite-et-rgpd');
    expect([...hints[0].querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/politique-confidentialite', '/securite-et-rgpd']);
  });
});
