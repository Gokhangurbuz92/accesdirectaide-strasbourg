// @vitest-environment jsdom
/**
 * R12 (03/12/2026) — the console banner of the structure conditions in force (src/components/pro/StructureTermsBanner.jsx; the server is mocked, every rule
 * stays server-side): nothing while the structure is up to date or the status is unknown; an administrator with a second-factor session reads the
 * conditions and accepts the exact version in force; without the second factor they are sent to set it up; a member is told to ask an administrator;
 * a refusal is announced.
 */
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

const proRdvRequest = vi.fn();
vi.mock('@/api/pro-rdv-client', () => ({ proRdvRequest: (/** @type {any[]} */ ...a) => proRdvRequest(...a) }));
const { default: StructureTermsBanner } = await import('../../src/components/pro/StructureTermsBanner.jsx');

const PENDING = { required: 'v12-2026-12-03', accepted: 'v9-2026-11-23', satisfied: false, path: '/conditions-structures', canAccept: true, mfa: true };
const show = (/** @type {any} */ terms, onAccepted = vi.fn()) => render(createElement(MemoryRouter, null, createElement(StructureTermsBanner, { terms, onAccepted })));

afterEach(() => { cleanup(); proRdvRequest.mockReset(); });

describe('StructureTermsBanner', () => {
  it('shows nothing when the structure is up to date, nothing is required, or the status is unknown', () => {
    for (const terms of [null, { ...PENDING, satisfied: true }, { required: null, accepted: null, satisfied: true }]) {
      const { container } = show(terms);
      expect(container).toBeEmptyDOMElement();
      cleanup();
    }
  });
  it('an administrator reads the conditions (new tab, announced) and accepts the exact version in force', async () => {
    proRdvRequest.mockResolvedValue({ required: PENDING.required, accepted: PENDING.required, satisfied: true });
    const onAccepted = vi.fn();
    show(PENDING, onAccepted);
    const region = screen.getByRole('region', { name: /Nouvelle version des conditions pour les structures \(v12\)/ });
    expect(region).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Lire les conditions pour les structures \(v12\).*nouvel onglet/ });
    expect(link).toHaveAttribute('href', '/conditions-structures');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    fireEvent.click(screen.getByRole('button', { name: 'J’accepte les conditions v12 au nom de la structure' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/sont acceptées pour votre structure/);
    expect(proRdvRequest).toHaveBeenCalledWith('/api/pro/structure-terms', { method: 'POST', body: { action: 'accept', version: 'v12-2026-12-03' } });
    expect(onAccepted).toHaveBeenCalledWith(expect.objectContaining({ satisfied: true, accepted: 'v12-2026-12-03' }));
  });
  it('a refusal is announced (role alert) and nothing is claimed', async () => {
    proRdvRequest.mockRejectedValue(Object.assign(new Error('x'), { payload: { message: 'Reconnectez-vous avec la double authentification pour accepter les conditions au nom de la structure.' } }));
    const onAccepted = vi.fn();
    show(PENDING, onAccepted);
    fireEvent.click(screen.getByTestId('structure-terms-accept'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/double authentification/);
    expect(onAccepted).not.toHaveBeenCalled();
  });
  it('an administrator without the second factor in this session is sent to set it up (no accept button)', () => {
    show({ ...PENDING, mfa: false });
    expect(screen.queryByTestId('structure-terms-accept')).toBeNull();
    expect(screen.getByRole('link', { name: 'Double authentification' })).toHaveAttribute('href', '/pro/mfa-settings');
  });
  it('a member is told to ask an administrator (no action)', () => {
    show({ ...PENDING, canAccept: false, mfa: true });
    expect(screen.getByRole('note')).toHaveTextContent(/demandez à un·e administrateur·rice/);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
