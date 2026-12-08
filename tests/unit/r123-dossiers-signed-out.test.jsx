// @vitest-environment jsdom
/** Live check 08/12/2026: /compte/dossiers-chiffres showed « Une erreur est survenue » to a signed-out visitor (the ticket route answers 401). */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const listOwn = vi.fn();
vi.mock('@/lib/hdsSharing', () => ({ listOwn: (...a) => listOwn(...a) }));
vi.mock('@/components/SEO', () => ({ default: () => null }));
const { default: Page } = await import('../../src/pages/CompteDossiersChiffres.jsx');
const show = () => render(createElement(MemoryRouter, null, createElement(Page)));
afterEach(() => { cleanup(); listOwn.mockReset(); });

describe('Mes dossiers partagés — signed out', () => {
  it('a 401 asks the visitor to sign in (no generic error, no unlock form)', async () => {
    listOwn.mockRejectedValue({ status: 401, code: 'Unauthorized', serverMessage: '' });
    show();
    expect(await screen.findByTestId('hds-dossiers-signin')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Se connecter/ })).toHaveAttribute('href', '/auth/login?next=%2Fcompte%2Fdossiers-chiffres');
    expect(screen.queryByText(/Une erreur est survenue/)).toBeNull();
    expect(screen.queryByTestId('hds-dossiers-unlock')).toBeNull();
  });
  it('another failure still shows the error message', async () => {
    listOwn.mockRejectedValue({ status: 500, code: '', serverMessage: '' });
    show();
    expect(await screen.findByText(/Une erreur est survenue/)).toBeInTheDocument();
    expect(screen.queryByTestId('hds-dossiers-signin')).toBeNull();
  });
});
