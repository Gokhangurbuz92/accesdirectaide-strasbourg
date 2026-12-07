// @vitest-environment jsdom
/**
 * R12.2 full audit — legal text vs code (docs/qa/FULL_AUDIT_R122.md, L-xx):
 *   L-01 the privacy summary page said « tâche … pas encore activée : rien n'est supprimé automatiquement » while the notice in force (v21 § 4,
 *        retention.p1_v21) lists the daily deletions that run (retention-policy.js approvedSteps): with v21 in force the page shows that approved sentence.
 *   L-07 the cookies page listed device keys no code writes (falc-mode-preference, ada_pro_prefs, ada_admin_prefs).
 *   L-08 outside Production a citizen sign-up recorded « cgu-citoyen@v7 » (the shared LEGAL_DRAFTS_VERSION) while the screen shows the newest draft.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { draftFor, draftTextKeys, latestDraftVersionOf } from '../../src/config/legal-drafts.js';
import { RETENTION_POLICY } from '../../api/_services/retention-policy.js';

const V21 = 'cgu-citoyen@v14-2026-11-24,notice-confidentialite@v21-2026-12-03,cgu-professionnel@v16-2026-12-03,conditions-structures@v13-2026-12-03';
const OLD = "rien n'est supprimé automatiquement";

const renderPage = async (file, path) => {
  vi.resetModules();
  const mod = await import(`../../src/pages/${file}.jsx`);
  return render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: [path] }, createElement(mod.default))));
};
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

describe('L-01: privacy summary page follows the retention statement of the notice in force', () => {
  it('v21 in force: the approved « retention.p1_v21 » sentence, not « rien n\'est supprimé automatiquement »', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', V21);
    const doc = draftFor('notice-confidentialite', { approved: V21, production: true });
    const fr = Object.fromEntries(draftTextKeys(doc))['retention.p1_v21'];
    expect(fr).toMatch(/une fois par jour/);
    const { container } = await renderPage('Confidentialite', '/politique-confidentialite');
    expect(screen.getByTestId('privacy-retention-in-force')).toHaveTextContent(fr);
    expect(container.textContent).not.toContain(OLD);
  });
  it('the notice v21 sentence names exactly the steps approved in retention-policy.js (8 steps)', () => {
    expect(Object.keys(RETENTION_POLICY.approvedSteps).sort()).toEqual(['deletedAiMetricsCount', 'deletedEmailChangeCount', 'deletedLogsCount',
      'deletedOutlookTokensCount', 'deletedTokensCount', 'jobListingsExpiredMarked', 'pushSubscriptionsFailingDeleted', 'unverifiedAccountsDeleted']);
  });
  it('an older notice in force (v13): the page keeps its own sentence', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', 'notice-confidentialite@v13-2026-11-23');
    const { container } = await renderPage('Confidentialite', '/politique-confidentialite');
    expect(screen.queryByTestId('privacy-retention-in-force')).toBeNull();
    expect(container.textContent).toContain(OLD);
  });
});

describe('L-02: assistant open + notice v21 in force: the approved P19 (Cloudflare Workers AI) replaces « aucun fournisseur d\'IA extérieur »', () => {
  const NO_EXTERNAL = "vos questions ne sont envoyées à aucun fournisseur d'IA extérieur";
  it('assistant surface open in the beta build', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', V21);
    vi.stubEnv('VITE_PUBLIC_BETA', 'true');
    vi.stubEnv('VITE_PUBLIC_BETA_OPEN_SURFACES', 'assistant');
    const { container } = await renderPage('Confidentialite', '/politique-confidentialite');
    expect(screen.getByTestId('privacy-assistant-in-force')).toHaveTextContent(/Workers AI de Cloudflare/);
    expect(container.textContent).toContain('aucune conversation n\'est enregistrée');
    expect(container.textContent).not.toContain(NO_EXTERNAL);
    expect(container.textContent).not.toContain("Envoyer vos questions ou vos dossiers à un fournisseur d'IA extérieur.");
  });
  it('assistant closed in the beta build: the page keeps its own text', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', V21);
    vi.stubEnv('VITE_PUBLIC_BETA', 'true');
    vi.stubEnv('VITE_PUBLIC_BETA_OPEN_SURFACES', '');
    const { container } = await renderPage('Confidentialite', '/politique-confidentialite');
    expect(screen.queryByTestId('privacy-assistant-in-force')).toBeNull();
    expect(container.textContent).toContain(NO_EXTERNAL);
  });
});

describe('L-07: the cookies page lists only device keys the code uses', () => {
  it('no falc-mode-preference, ada_pro_prefs, ada_admin_prefs', async () => {
    const { container } = await renderPage('Cookies', '/cookies');
    for (const k of ['falc-mode-preference', 'ada_pro_prefs', 'ada_admin_prefs']) expect(container.textContent).not.toContain(k);
    for (const k of ['falc-mode', 'accessibilitySettings', 'ada_reader_prefs', 'ada_lang']) expect(container.textContent).toContain(k);
  });
});

describe('L-08: citizen terms acceptance records the version the screen shows', () => {
  it('outside Production: the newest cgu-citoyen draft, not the shared v7', async () => {
    const { termsReference } = await import('../../api/_utils/terms-acceptance.js');
    expect(termsReference({})).toBe(`cgu-citoyen@${latestDraftVersionOf('cgu-citoyen')}`);
    expect(termsReference({ VERCEL_ENV: 'production', VITE_LEGAL_DOCS_APPROVED_VERSION: V21 })).toBe('cgu-citoyen@v14-2026-11-24');
  });
});
