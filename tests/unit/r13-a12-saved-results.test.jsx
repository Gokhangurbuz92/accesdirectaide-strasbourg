// @vitest-environment jsdom
/**
 * R13 A12 (C12 account-held part, programme A1): « Enregistrer ces pistes dans mon espace ».
 *   - the server keeps ONLY references to published aides, in the favourites store (no answers, state, amount, date); input bounded; 200-cap respected;
 *   - closed by default: citizen.saved_diagnostic AND citizen.favorites (route gate, handler gate, /api/status feature);
 *   - the button appears only when the server says features.savedResults, and sends only the codes.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] }));
vi.mock('@/lib/csrf', () => ({ ensureCsrfHeaders: async () => ({}), csrfFetch: vi.fn(async (url, init) => { h.calls.push([url, init]); return { ok: true, status: 200, json: async () => ({ ok: true, saved: 2, skipped: 0, full: false }) }; }), CsrfBootstrapError: class extends Error {} }));

import { saveResultsAsFavorites } from '../../api/_services/mon-espace.js';
import { capabilitiesOfRoute, closedCapabilityOfRoute, savedResultsAvailable } from '../../api/_utils/capabilities.js';
import { routes } from '../../api/routes.js';
import SaveLeadsToAccount from '../../src/components/diagnostic/SaveLeadsToAccount.jsx';
import { STATE_LABELS } from '../../src/lib/assessmentLabels.js';
const STATE = Object.keys(STATE_LABELS)[0];

const aideRow = (id) => ({ id, slug: id, titre: 'Aide', statut: 'publie', launch_eligible: true, verification_status: 'VERIFIED', verified_by: 'x', territory_verified: true,
  data_origin: 'official_source', date_verification: new Date(), source_url: 'https://www.service-public.gouv.fr/x' });
const fakeDb = (published, count = 0) => {
  const inserted = [];
  return { inserted, db: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => (published.length ? [aideRow(published.shift())] : []) }) }) }),
    execute: async () => ({ rows: [{ n: count + inserted.length, has: false }] }),
    insert: () => ({ values: (v) => ({ onConflictDoNothing: async () => { inserted.push(v); } }) }),
  } };
};

describe('A12 server: references only, bounded, capped', () => {
  it('stores only { userId, entityType: aide, entityId } rows for published aides', async () => {
    const { db, inserted } = fakeDb(['rsa', 'apl']);
    const r = await saveResultsAsFavorites('u1', { codes: ['rsa', 'apl', 'inconnue'], situation: { revenus: 900 }, amount: 600 }, /** @type {any} */ (db));
    expect(r).toEqual({ ok: true, status: 200, saved: 2, skipped: 1, full: false });
    expect(inserted).toEqual([{ userId: 'u1', entityType: 'aide', entityId: 'rsa' }, { userId: 'u1', entityType: 'aide', entityId: 'apl' }]);
  });
  it('refuses an empty, oversized or malformed list', async () => {
    const { db } = fakeDb([]);
    for (const codes of [undefined, [], Array.from({ length: 21 }, (_, i) => `a${i}`), [3], ['x'.repeat(121)], ['  ']])
      expect(await saveResultsAsFavorites('u1', { codes }, /** @type {any} */ (db))).toMatchObject({ ok: false, code: 'INVALID_RESULTS' });
  });
  it('the 200-favourite cap stops the save (full: true)', async () => {
    const { db, inserted } = fakeDb(['rsa'], 200);
    expect(await saveResultsAsFavorites('u1', { codes: ['rsa'] }, /** @type {any} */ (db))).toMatchObject({ saved: 0, skipped: 1, full: true });
    expect(inserted).toHaveLength(0);
  });
});

describe('A12 gate: closed by default', () => {
  it('routed, and gated by citizen.saved_diagnostic AND citizen.favorites', () => {
    expect(routes.some((r) => r.path === 'citizen/saved-results')).toBe(true);
    expect(capabilitiesOfRoute('citizen/saved-results')).toEqual(['citizen.saved_diagnostic', 'citizen.favorites']);
    const prod = { VERCEL_ENV: 'production' };   // enforced: production / preview / beta
    expect(closedCapabilityOfRoute('citizen/saved-results', prod)).not.toBeNull();
    expect(savedResultsAvailable(prod)).toBe(false);
    expect(savedResultsAvailable({ ...prod, ADA_CAPABILITIES_OPEN: 'citizen.saved_diagnostic' })).toBe(false);
  });
});

describe('A12 button', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); h.calls = []; });
  const display = { source: 's', verifiedAt: 'v', territory: 't', rule: 'r', uncertainty: 'u' };
  const item = (code) => ({ code, label: code.toUpperCase(), state: STATE, authoritative: false, amount: null, explanation: 'Piste.', provenance: { display } });
  const results = { assessment: { items: [item('rsa'), item('apl'), item('rsa')] } };
  const status = (savedResults) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ features: { savedResults } }) })));
  const mount = (enabled = true) => render(createElement(MemoryRouter, null, createElement(SaveLeadsToAccount, { results, enabled })));

  it('hidden while the server says closed', async () => {
    status(false); mount();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('save-leads-button')).toBeNull();
  });
  it('shown when served; sends only the codes', async () => {
    status(true); mount();
    fireEvent.click(await screen.findByTestId('save-leads-button'));
    await waitFor(() => expect(h.calls).toHaveLength(1));
    expect(h.calls[0][0]).toBe('/api/citizen/saved-results');
    expect(JSON.parse(h.calls[0][1].body)).toEqual({ codes: ['rsa', 'apl'] });
    expect(await screen.findByText(/Retrouvez ces aides dans vos favoris/)).toBeInTheDocument();
  });
});
