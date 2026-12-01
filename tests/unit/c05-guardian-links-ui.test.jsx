// @vitest-environment jsdom
/** C05 (R30) — the « Représentant légal » card: a minor can name a guardian; a guardian sees the request and can accept or refuse; adults without a request see nothing. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createElement } from 'react';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ listGuardians: vi.fn(), guardianAction: vi.fn() }));
vi.mock('@/lib/citizenApi', () => ({ citizenApi: api }));
const { default: GuardianLinks } = await import('../../src/components/account/GuardianLinks.jsx');
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('C05 guardian card', () => {
  it('a minor names a guardian; the neutral answer is shown; the policy notice says the link has no effect yet', async () => {
    api.listGuardians.mockResolvedValue({ guardianships: [], policy: { strongVerification: 'POLICY_PENDING' } });
    api.guardianAction.mockResolvedValue({ message: 'Si cette adresse correspond au compte d’un adulte, cette personne verra votre demande dans son espace.' });
    render(createElement(GuardianLinks, { ageBand: 'moins-de-18' }));
    expect((await screen.findByTestId('guardian-links')).textContent).toMatch(/le lien n’a donc pas encore d’effet/);
    fireEvent.change(screen.getByLabelText(/Adresse e-mail de votre représentant légal/), { target: { value: 'parent.one@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }));
    await waitFor(() => expect(api.guardianAction).toHaveBeenCalledWith({ action: 'declare', guardianEmail: 'parent.one@example.test' }));
    expect(await screen.findByText(/cette personne verra votre demande/)).toBeTruthy();
  });
  it('a guardian sees the request and accepts it; no verification button while the policy is pending', async () => {
    api.listGuardians.mockResolvedValue({ guardianships: [{ id: 'g1', role: 'guardian', status: 'DECLARED', other: 'Camille', scopes: [] }], policy: { strongVerification: 'POLICY_PENDING' } });
    api.guardianAction.mockResolvedValue({ guardianship: { id: 'g1', status: 'EMAIL_VERIFIED' } });
    render(createElement(GuardianLinks, { ageBand: '25-59' }));
    fireEvent.click(await screen.findByRole('button', { name: 'J’accepte d’être son représentant légal' }));
    await waitFor(() => expect(api.guardianAction).toHaveBeenCalledWith({ action: 'confirm', id: 'g1' }));
    expect(screen.queryByRole('button', { name: 'Demander la vérification' })).toBeNull();
  });
  it('R12 B12: the minor can contest a verified link; a held link says so; the guardian sees the reference for the off-platform check and a truthful closed view', async () => {
    api.listGuardians.mockResolvedValue({ guardianships: [{ id: 'g1', role: 'minor', status: 'VERIFIED_STRONG', lifecycle: 'VERIFIED', effective: false, held: true, holds: ['AUTHORITY_CONFLICT'], other: 'Parent Un', scopes: [] }],
      policy: { strongVerification: 'CONFIGURED' } });
    api.guardianAction.mockResolvedValue({ guardianship: { id: 'g1', status: 'CONTESTED' } });
    render(createElement(GuardianLinks, { ageBand: 'moins-de-18' }));
    expect(await screen.findByTestId('guardian-held')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ce n’est pas (ou plus) mon représentant légal' }));
    await waitFor(() => expect(api.guardianAction).toHaveBeenCalledWith({ action: 'contest', id: 'g1' }));
    cleanup();
    api.listGuardians.mockResolvedValue({ guardianships: [
      { id: 'g2', reference: 'G2ABCDEF', role: 'guardian', status: 'STRONGER_VERIFICATION_REQUIRED', lifecycle: 'UNDER_REVIEW', other: 'Camille', scopes: [], held: false },
      { id: 'g3', role: 'guardian', status: 'VERIFIED_STRONG', lifecycle: 'VERIFIED', effective: true, other: 'Alex', scopes: ['RDV_READ'], held: false }], policy: { strongVerification: 'CONFIGURED' } });
    render(createElement(GuardianLinks, { ageBand: '25-59' }));
    expect((await screen.findByTestId('guardian-reference')).textContent).toMatch(/G2ABCDEF.*Aucun document n’est envoyé ni conservé/);
    expect(screen.getByTestId('guardian-view-closed').textContent).toMatch(/pas encore ouverte/);
    expect(screen.getByTestId('guardian-links').textContent).toMatch(/En cours de vérification/);
  });
  it('R12 B12: after the 18th birthday the person is told the link ended and that she alone manages her account', async () => {
    api.listGuardians.mockResolvedValue({ guardianships: [], ended: [{ id: 'g1', role: 'minor', lifecycle: 'ENDED_MAJORITY' }], policy: { strongVerification: 'CONFIGURED' } });
    render(createElement(GuardianLinks, { ageBand: '18-24' }));
    expect((await screen.findByTestId('guardian-majority')).textContent).toMatch(/Vous gérez seul·e votre compte/);
  });
  it('an adult without any request sees nothing', async () => {
    api.listGuardians.mockResolvedValue({ guardianships: [], policy: { strongVerification: 'POLICY_PENDING' } });
    const { container } = render(createElement(GuardianLinks, { ageBand: '25-59' }));
    await waitFor(() => expect(api.listGuardians).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});
