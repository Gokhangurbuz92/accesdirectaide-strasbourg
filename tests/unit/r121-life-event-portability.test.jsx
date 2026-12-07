// @vitest-environment jsdom
/* global HTMLAnchorElement */
/**
 * R12.1 D1-§11A-14 — life-event portability and document reuse limits (src/lib/lifeEventPortability.js, LifeChangeCheck): user-controlled portability
 * (a file of her own steps, downloaded on her click), local rule refresh (every open step to re-check), the new territorial authority never assumed,
 * reuse of her own valid and relevant documents only (expiry; a proof of address outdated by a move), no automatic cross-case / cross-institution
 * sharing, health documents never suggested, minors per the authorised policy (never suggested). Synthetic data only.
 */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ parcours: vi.fn(), privacyPrefs: vi.fn(), setPrivacyPref: vi.fn(), listCoffre: vi.fn() }));
vi.mock('../../src/lib/citizenApi.js', () => ({ citizenApi: api }));
vi.mock('../../src/db/index.js', () => ({ db: new Proxy({}, { get() { throw new Error('database touched'); } }) }));

import { AUTHORITY_MAY_CHANGE, documentReuse, portablePlan, recheckAfter } from '../../src/lib/lifeEventPortability.js';
import LifeChangeCheck from '../../src/components/parcours/LifeChangeCheck.jsx';

const TODAY = '2026-12-07';
const ITEMS = [
  { id: 'i1', title: 'Demande de logement social', stepType: 'DEMANDE_LOGEMENT_SOCIAL', status: 'TODO', dueDate: '2027-01-15', dueSourceUrl: 'https://www.service-public.fr/particuliers/vosdroits/F869', placeId: 'place-1', userId: 'u-secret', followup: { priority: 'HIGH' } },
  { id: 'i2', title: 'Inscription France Travail', stepType: 'X', status: 'CLOSED' },
];
beforeEach(() => { Object.values(api).forEach((f) => f.mockReset()); api.privacyPrefs.mockResolvedValue({ privacy: { situationRecheckOffered: false } }); });
afterEach(cleanup);

describe('rules', () => {
  it('a move never assumes the new authority: every open step is « à revérifier », authority « à confirmer »', () => {
    expect(AUTHORITY_MAY_CHANGE).toContain('territory_change');
    expect(recheckAfter('territory_change', ITEMS)).toEqual([{ id: 'i1', title: 'Demande de logement social', authority: 'TO_CONFIRM', recheck: true }]);
    expect(recheckAfter('birth', ITEMS)[0].authority).toBe('UNCHANGED_UNLESS_TOLD');
  });
  it('document reuse: own, relevant, valid only; outdated by a move; never another body’s document, a health document or a minor’s', () => {
    const r = (doc, ev = 'job_loss') => documentReuse(doc, ev, TODAY).reuse;
    expect(r({ category: 'identite', expiresAt: '2030-01-01' })).toBe('VALID');
    expect(r({ category: 'identite', expiresAt: '2026-12-20' })).toBe('EXPIRES_SOON');
    expect(r({ category: 'identite', expiresAt: '2026-01-01' })).toBe('EXPIRED');
    expect(r({ category: 'identite' })).toBe('CHECK_VALIDITY');
    expect(r({ category: 'logement', expiresAt: '2030-01-01' })).toBe('NOT_RELEVANT');
    expect(r({ category: 'logement', expiresAt: '2030-01-01' }, 'territory_change')).toBe('OUTDATED_BY_CHANGE');
    expect(r({ category: 'sante', expiresAt: '2030-01-01' }, 'disability')).toBe('NOT_SUGGESTED');
    for (const source of ['CASE', 'ORGANISATION', 'INSTITUTION']) expect(r({ category: 'identite', expiresAt: '2030-01-01', source })).toBe('NOT_YOURS');
    expect(r({ category: 'famille', expiresAt: '2030-01-01', aboutMinor: true }, 'birth')).toBe('MINOR_POLICY');
  });
  it('the portable file holds her own steps only: no account, place or document identifier', () => {
    const f = portablePlan(ITEMS, TODAY);
    expect(f).toMatchObject({ format: 'ada.mon-plan/1', exportedOn: TODAY });
    expect(f.steps[0]).toEqual({ stepType: 'DEMANDE_LOGEMENT_SOCIAL', title: 'Demande de logement social', status: 'TODO', officialDeadline: '2027-01-15', officialSource: ITEMS[0].dueSourceUrl, followup: { priority: 'HIGH' } });
    expect(JSON.stringify(f)).not.toMatch(/u-secret|place-1|"id"/);
  });
});

describe('LifeChangeCheck — on the person’s click only', () => {
  it('shows « à confirmer », downloads the plan and checks her documents only when asked; nothing is shared', async () => {
    api.listCoffre.mockResolvedValue({ documents: [{ id: 'd1', name: 'Carte d’identité', category: 'identite', expiresAt: '2031-05-01' }, { id: 'd2', name: 'Quittance', category: 'logement', expiresAt: '2027-05-01' }] });
    URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(h(MemoryRouter, null, h(LifeChangeCheck, { items: ITEMS })));
    await act(async () => {});
    fireEvent.change(screen.getByTestId('life-event-select'), { target: { value: 'territory_change' } });
    expect(screen.getByTestId('life-authority-to-confirm')).toBeInTheDocument();
    expect(api.listCoffre).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('life-download-plan'));
    expect(click).toHaveBeenCalledTimes(1);
    const blob = URL.createObjectURL.mock.calls[0][0];
    expect(JSON.parse(await blob.text()).format).toBe('ada.mon-plan/1');
    await act(async () => { fireEvent.click(screen.getByTestId('life-check-documents')); });
    const lines = screen.getAllByTestId('life-document').map((li) => li.textContent);
    expect(lines[0]).toMatch(/encore valide/);
    expect(lines[1]).toMatch(/ne correspond plus/);
    expect(api.parcours).not.toHaveBeenCalled();
    click.mockRestore();
  });
});
