// @vitest-environment jsdom
/**
 * R11 — live audit 01/12/2026 of the public pages:
 *  W7 /mentions-legales said file storage was « non utilisé pendant la bêta publique (aucun document ne peut être envoyé) » and did not name Scalingo, while
 *     the approved notice describes Mon Coffre and the shared dossiers at Scalingo (HDS certificate n° 38436) and the backups at Scaleway / Cloudflare;
 *  W8 /securite-et-rgpd (and every page carrying the beta notice) said « Ne sont pas ouverts : dossiers, messages, documents » after they opened;
 *  W9 /contact said « Notre équipe vous répond » — the service is run by one person.
 * The texts now follow the same build flags as the screens (src/lib/publicBeta.js).
 */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { documentsOpened, messagesOpened } from '../../src/lib/publicBeta.js';

const BASE = 'admin,accounts,pro,appointments,video,assistant,social_referrals,diagnostic';
const LOAD = {
  MentionsLegales: () => import('../../src/pages/MentionsLegales.jsx'),
  Security: () => import('../../src/pages/Security.jsx'),
  Contact: () => import('../../src/pages/Contact.jsx'),
  Confidentialite: () => import('../../src/pages/Confidentialite.jsx'),
};

async function show(name, { open = BASE, beta = true } = {}) {
  vi.resetModules();
  vi.stubEnv('KV_REST_API_URL', 'http://localhost');
  vi.stubEnv('KV_REST_API_TOKEN', 'mock-token');
  vi.stubEnv('VITE_PUBLIC_BETA', beta ? 'true' : '');
  vi.stubEnv('VITE_PUBLIC_BETA_OPEN_SURFACES', open);
  const mod = await LOAD[name]();
  return render(createElement(HelmetProvider, null, createElement(MemoryRouter, null, createElement(mod.default))));
}
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

describe('R11 flags', () => {
  it('messages and documents follow the server surfaces, with the accounts', () => {
    expect(messagesOpened(true, ['accounts', 'communications'])).toBe(true);
    expect(messagesOpened(true, ['communications'])).toBe(false);
    expect(messagesOpened(true, ['accounts'])).toBe(false);
    expect(documentsOpened(true, ['accounts', 'documents'])).toBe(true);
    expect(documentsOpened(true, ['documents'])).toBe(false);
    expect(documentsOpened(true, ['accounts', 'communications'])).toBe(false);
    expect(messagesOpened(false, [])).toBe(true);
    expect(documentsOpened(false, [])).toBe(true);
  });
});

describe('R11-W7 /mentions-legales', () => {
  it('documents open: names Scalingo (HDS n° 38436) for the vault, shared dossiers and attachments; never « aucun document ne peut être envoyé »', async () => {
    const { container } = await show('MentionsLegales', { open: `${BASE},communications,documents` });
    const line = screen.getByTestId('host-files-open');
    for (const s of ['Scalingo SAS (France)', 'Mon Coffre', 'dossiers partagés', 'pièces jointes des conversations', 'lorsque ces fonctions sont ouvertes',
      'osc-fr1', 'n° 38436', 'chiffrées']) expect(line).toHaveTextContent(s);
    expect(container.textContent).not.toContain('aucun document ne peut être envoyé');
    expect(screen.getByTestId('host-backups')).toHaveTextContent('Scaleway SAS (France) et Cloudflare, Inc.');
    expect(screen.getByTestId('host-backups')).toHaveTextContent("Cloudflare la stocke dans l'Union européenne sans pouvoir la lire");
  });
  it('documents closed: the « not used » line stays, Scalingo is not named; the backups are listed anyway', async () => {
    const { container } = await show('MentionsLegales');
    expect(screen.getByTestId('host-files-closed')).toHaveTextContent('aucun document ne peut être envoyé');
    expect(container.textContent).not.toContain('Scalingo');
    expect(screen.getByTestId('host-backups')).toBeInTheDocument();
  });
});

describe('R11-W8 /securite-et-rgpd', () => {
  it('messages and documents open: never listed as closed; the open lines point to the notice; page dated 1 December 2026', async () => {
    const { container } = await show('Security', { open: `${BASE},communications,documents` });
    const closed = screen.getByTestId('beta-closed');
    expect(closed).toHaveTextContent('Ne sont pas ouverts : mesure d’audience et suivi des erreurs (Sentry).');
    expect(closed).not.toHaveTextContent(/messages|documents|dossiers/);
    expect(screen.getByTestId('beta-messages-open').querySelector('a')).toHaveAttribute('href', '/confidentialite/notice');
    expect(screen.getByTestId('beta-documents-open')).toHaveTextContent('Mon Coffre et les dossiers partagés sont ouverts');
    expect(container).toHaveTextContent('Dernière mise à jour : 1 décembre 2026');
  });
  it('only messages open: dossiers and documents still listed closed, messages not', async () => {
    await show('Security', { open: `${BASE},communications` });
    const closed = screen.getByTestId('beta-closed');
    expect(closed).toHaveTextContent('Ne sont pas ouverts : dossiers, documents, mesure d’audience et suivi des erreurs (Sentry).');
    expect(screen.queryByTestId('beta-documents-open')).toBeNull();
  });
});

describe('R11-W9 /contact', () => {
  it('the intro promises an answer without a team or a delay', async () => {
    const { container } = await show('Contact', { open: `${BASE},communications` });
    expect(container).toHaveTextContent('Nous vous répondons dès que possible.');
    expect(container.textContent).not.toMatch(/équipe/i);
  });
});

describe('R11 follow-up: encryption, team wording, transfers', () => {
  it('Security pillar: messages with a server-held key, Mon Coffre end-to-end at Scalingo (HDS n° 38436); never « nos serveurs détiennent les clés » for documents', async () => {
    const { container } = await show('Security');
    for (const s of ['avec une clé que détient le service : ce n\'est pas un chiffrement de bout en bout', 'Mon Coffre', 'chiffrés dans votre navigateur avant tout envoi',
      'Scalingo SAS', 'certificat HDS n° 38436', 'ni AccesDirectAide ni l\'hébergeur ne peuvent les lire']) expect(container).toHaveTextContent(s);
    expect(container.textContent).not.toContain('nos serveurs détiennent les clés');
  });
  it('FAQ Mon Coffre: end-to-end at Scalingo, recovery code, separate health consent; no « chiffrés sur nos serveurs »', async () => {
    const { buildFaq } = await import('../../src/components/help/faqContent.js');
    const all = JSON.stringify(buildFaq((/** @type {string} */ _k, /** @type {string} */ d) => d));
    expect(all).toContain('chiffrés dans votre navigateur, avec une phrase secrète');
    expect(all).toContain('certificat HDS n° 38436');
    expect(all).toContain('code de secours');
    expect(all).not.toContain('chiffrés sur nos serveurs. Vous choisissez');
    expect(all).not.toMatch(/l’équipe/);
  });
  it('mentions légales: content written by AccesDirectAide; transfers list the US groups named in the notice, the notice link, Scaleway French', async () => {
    const { container } = await show('MentionsLegales');
    expect(container.textContent).not.toMatch(/l'équipe|l’équipe/);
    expect(container).toHaveTextContent('contenus rédigés par AccesDirectAide');
    for (const s of ['Vercel Inc., Databricks, Inc. (Neon), Upstash, Inc., Cloudflare, Inc.', 'Functional Software, Inc.', 'groupe suédois Sinch',
      "Scaleway SAS fait exception : c'est une société française"]) expect(container).toHaveTextContent(s);
    expect(container.querySelector('a[href="/confidentialite/notice"]')).not.toBeNull();
  });
});

describe('R11 follow-up 2: privacy policy encryption follows notice v17', () => {
  it('server-key encryption for messages, end-to-end at Scalingo (HDS n° 38436) for documents; never « nos serveurs détiennent les clés »', async () => {
    const { container } = await show('Confidentialite');
    for (const s of ['avec une clé que détient le service : ce n\'est pas un chiffrement de bout en bout', 'chiffrés dans votre navigateur avant tout envoi',
      'certificat HDS n° 38436', 'chiffrés de bout en bout dans votre navigateur']) expect(container).toHaveTextContent(s);
    expect(container.textContent).not.toContain('nos serveurs détiennent les clés');
    expect(container.textContent).not.toContain('Les contenus sensibles (messages, notes, documents');
  });
});
