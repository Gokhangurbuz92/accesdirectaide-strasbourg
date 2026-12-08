// @vitest-environment jsdom
/**
 * R12.2 full audit — legal text vs code (docs/qa/FULL_AUDIT_R122.md, L-xx):
 *   L-01 the privacy summary page said « tâche … pas encore activée : rien n'est supprimé automatiquement » while the notice in force (v21 § 4,
 *        retention.p1_v21) lists the daily deletions that run (retention-policy.js approvedSteps): with v21 in force the page shows that approved sentence.
 *   L-07 the cookies page listed device keys no code writes (falc-mode-preference, ada_pro_prefs, ada_admin_prefs).
 *   L-08 outside Production a citizen sign-up recorded « cgu-citoyen@v7 » (the shared LEGAL_DRAFTS_VERSION) while the screen shows the newest draft.
 *   L-05 security logs « gardés 365 jours » and « Conversations avec l'assistant 90 jours »: with v21 in force, the approved § 4 paragraphs (i10, assistant_g14c).
 *   L-06 the cookies page lists every cookie / storage key / browser database / cache the code writes (inventory below, checked against the sources).
 *   L-10 the summary's processor list is the notice v21 § 6 list, names as approved (« Neon (contrat Databricks, Inc.) », Workers AI, Scaleway, 8x8, …).
 *   L-11 CGU summary: the assistant is described « lorsque l'assistant est ouvert » (summary only; the approved CGU is untouched).
 *   L-15 CGU summary: « La prise de rendez-vous n'est pas encore ouverte » is not said when this build opens appointment requests.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { draftFor, draftTextKeys, latestDraftVersionOf, LEGAL_DRAFTS_V21_RUNNING_DELETIONS } from '../../src/config/legal-drafts.js';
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
  it('the notice v21 sentence names exactly the 8 steps running while v21 is in force (all still approved in retention-policy.js; v22 adds the R12.3 steps)', () => {
    for (const id of Object.keys(LEGAL_DRAFTS_V21_RUNNING_DELETIONS)) expect(RETENTION_POLICY.approvedSteps[id], id).toBeTruthy();
    expect(Object.keys(LEGAL_DRAFTS_V21_RUNNING_DELETIONS).sort()).toEqual(['deletedAiMetricsCount', 'deletedEmailChangeCount', 'deletedLogsCount',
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

const ROOT = process.cwd();
const LOCALES = ['en', 'tr', 'ar', 'de', 'uk'];
const legalJson = (/** @type {string} */ l) => JSON.parse(readFileSync(join(ROOT, `src/i18n/locales/${l}/legal.json`), 'utf8'));
const v21Text = (/** @type {string} */ key) => {
  const doc = draftFor('notice-confidentialite', { approved: V21, production: true });
  return Object.fromEntries(draftTextKeys(doc))[key];
};

describe('L-05: privacy summary retention follows notice v21 § 4 (security logs, assistant)', () => {
  it('v21 in force: security logs = approved « retention.i10 »; table rows = i10 and « retention.assistant_g14c »; no « 365 jours » logs nor « Conversations avec l\'assistant »', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', V21);
    const i10 = v21Text('retention.i10');
    const assistant = v21Text('retention.assistant_g14c');
    expect(i10).toMatch(/Journaux d'administration et de sécurité .*12 mois/);
    expect(assistant).toMatch(/aucune conversation n'est enregistrée/);
    const { container } = await renderPage('Confidentialite', '/politique-confidentialite');
    expect(screen.getByTestId('privacy-security-logs-in-force')).toHaveTextContent(i10);
    const rows = screen.getAllByTestId('privacy-retention-row-in-force').map((r) => r.textContent);
    expect(rows).toEqual([i10, assistant]);
    expect(container.textContent).not.toContain('ils sont gardés 365 jours');
    expect(container.textContent).not.toContain("Conversations avec l'assistant");
    expect(container.textContent).not.toContain("Mesures de qualité de l'IA");
    expect(container.textContent).not.toContain('Les conversations et les mesures de qualité sont gardées');
    expect(screen.getByTestId('privacy-assistant-retention-in-force')).toHaveTextContent(assistant);
  });
  it('v21 in force, assistant closed in the beta build: the approved assistant retention too (no conversation is recorded either way)', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', V21);
    vi.stubEnv('VITE_PUBLIC_BETA', 'true');
    vi.stubEnv('VITE_PUBLIC_BETA_OPEN_SURFACES', '');
    const { container } = await renderPage('Confidentialite', '/politique-confidentialite');
    expect(screen.queryByTestId('privacy-assistant-in-force')).toBeNull();
    expect(screen.getByTestId('privacy-assistant-retention-in-force')).toHaveTextContent(v21Text('retention.assistant_g14c'));
    expect(container.textContent).not.toContain('Les conversations et les mesures de qualité sont gardées');
  });
  it('no notice in force: the page keeps its own rows', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', '');
    const { container } = await renderPage('Confidentialite', '/politique-confidentialite');
    expect(screen.queryByTestId('privacy-retention-row-in-force')).toBeNull();
    expect(container.textContent).toContain("Conversations avec l'assistant");
  });
  it('every language has the approved translation of both paragraphs (legaldraft), so no new wording is needed', () => {
    for (const l of LOCALES) {
      const j = JSON.parse(readFileSync(join(ROOT, `src/i18n/locales/${l}/legaldraft.json`), 'utf8'));
      for (const k of ['retention.i10', 'retention.assistant_g14c', 'retention.p1_v21']) expect(j[`privacyNotice.${k}`], `${l} ${k}`).toBeTruthy();
    }
  });
});

/**
 * L-06 inventory: every cookie, storage key, browser database and cache the code writes, with the file that writes it. Each entry must (a) still be in that
 * file and (b) be listed on /cookies. The guard below also fails when a NEW literal key is written with localStorage/sessionStorage.setItem or a new cookie
 * constant appears in api/ without being added here (and to the page).
 */
const INVENTORY = [
  // cookies (server)
  ['ada_user_session', 'api/_utils/assist-gate.js'], ['__csrf', 'api/_utils/csrf.js'],
  ['ada_fc_flow', 'api/_handlers/auth/franceconnect.js'], ['ada_fc_idt', 'api/_handlers/auth/franceconnect.js'], ['ada_fc', 'api/_handlers/auth/franceconnect.js'],
  ['ada_pc_state', 'api/_handlers/pro/auth/proconnect.js'], ['ada_pc_handoff', 'api/_handlers/pro/auth/proconnect.js'], ['ada_pc_idt', 'api/_handlers/pro/auth/proconnect.js'],
  ['__ada_outlook_state', 'api/_services/calendar-outlook.js'],
  // localStorage
  ['ada_cookie_consent', 'src/components/CookieBanner.jsx'], ['ada-theme', 'src/lib/theme.ts'], ['accessibilitySettings', 'src/components/ui/AccessibilityPanel.jsx'],
  ['falc-mode', 'src/contexts/FalcContext.jsx'], ['ada_lang', 'src/i18n/index.js'], ['ada_reader_prefs', 'src/hooks/useReadAloud.js'],
  ['ada_onboarding_done', 'src/components/OnboardingTour.jsx'], ['ada_chatbot_rgpd_dismissed', 'src/components/chat/ChatAssistant.jsx'],
  ['ada_install_dismissed', 'src/lib/pwaInstall.js'], ['ada_citizen_prefs', 'src/lib/accountAccessibility.js'], ['ada_diagnostic_state', 'src/lib/storage.js'],
  ['pro_token', 'src/pages/pro/Login.jsx'], ['ada_audience_objection', 'src/lib/audienceObjection.js'], ['pro_login_via', 'src/components/pro/ProConnectSignIn.jsx'],
  ['ada_offline_parcours', 'src/lib/offlineParcours.js'], ['ada_share_owner_', 'src/lib/shareOwner.js'], ['ada:terms-change-seen:', 'src/lib/termsChange.js'],
  ['ada_news_saved_v1', 'src/hooks/useNewsBookmarks.js'], ['ada_news_reader_v1', 'src/hooks/useReaderMode.js'],
  // sessionStorage
  ['access_token', 'src/api/client.js'], ['institution_token', 'src/pages/institution/Espace.jsx'], ['ada_wizard_state', 'src/lib/storage.js'],
  ['ada_pending_verify_email', 'src/pages/AuthRdvAccess.jsx'], ['ada_email_unavailable', 'src/pages/AuthRdvAccess.jsx'], ['ada_pro_mfa_enrolment', 'src/pages/pro/MfaSettings.jsx'],
  ['ada_pending_invite', 'src/lib/pendingInvite.js'], ['ada_account_lang_applied', 'src/lib/accountLanguage.js'],
  // IndexedDB, Cache Storage
  ['ada-offline-parcours', 'src/lib/offlineParcours.js'], ['ada-passeport-social-v1', 'src/lib/passeport/vault.js'],
  ['ada-static-shell-v1', 'public/sw.js'], ['ada-offline-parcours-shell-v1', 'public/sw.js'],
];
/** @param {string} dir @returns {string[]} */
const walk = (dir) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? (n === 'tests' || n === 'node_modules' ? [] : walk(p)) : /\.(jsx?|tsx?|mjs)$/.test(n) && !/\.test\./.test(n) ? [p] : []; });

describe('L-06: the cookies page lists every storage item the code writes', () => {
  it('each inventory entry is still written by its file and is listed on /cookies', async () => {
    const { container } = await renderPage('Cookies', '/cookies');
    const shown = Array.from(container.querySelectorAll('td span[translate="no"]')).flatMap((el) => String(el.textContent).split(',').map((x) => x.trim().replace(/…$/, '')));
    for (const [name, file] of INVENTORY) {
      expect(readFileSync(join(ROOT, file), 'utf8'), `${name} in ${file}`).toContain(name);
      expect(shown, name).toContain(name);
    }
  });
  it('no literal key written with setItem, and no cookie constant in api/, is missing from the inventory', () => {
    const names = new Set(INVENTORY.map(([n]) => n));
    const found = [];
    for (const f of walk(join(ROOT, 'src'))) {
      for (const m of readFileSync(f, 'utf8').matchAll(/(?:localStorage|sessionStorage)\.setItem\(\s*['"`]([^'"`$]+)['"`]/g)) found.push(m[1]);
    }
    for (const f of walk(join(ROOT, 'api'))) {
      for (const m of readFileSync(f, 'utf8').matchAll(/_COOKIE\s*=\s*['"`]([^'"`]+)['"`]/g)) found.push(m[1]);
    }
    expect(found.length).toBeGreaterThan(10);
    for (const k of found) expect(names.has(k), k).toBe(true);
  });
  it('every new purpose / duration / caption is translated in the five other languages', async () => {
    const src = readFileSync(join(ROOT, 'src/pages/Cookies.jsx'), 'utf8');
    const keys = [...src.matchAll(/t\('legal:(cookies\.[^']+)'/g)].map((m) => m[1]);
    expect(keys).toContain('cookies.store.passeport.purpose');
    for (const l of LOCALES) { const j = legalJson(l); for (const k of keys) expect(j[k], `${l} ${k}`).toBeTruthy(); }
  });
  it('no tracker added: in the beta build the page still says audience measurement is not activated', async () => {
    vi.stubEnv('VITE_PUBLIC_BETA', 'true');
    await renderPage('Cookies', '/cookies');
    expect(screen.getByTestId('beta-no-analytics')).toBeInTheDocument();
  });
});

describe('L-10: the summary\'s processors are the notice v21 § 6 list', () => {
  it('v21 in force (beta, accounts open): the approved § 6 paragraphs, names as in v21; not the older « Neon, LLC (groupe Databricks » list', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', V21);
    vi.stubEnv('VITE_PUBLIC_BETA', 'true');
    vi.stubEnv('VITE_PUBLIC_BETA_OPEN_SURFACES', 'accounts');
    const { container } = await renderPage('Confidentialite', '/politique-confidentialite');
    const box = screen.getByTestId('privacy-processors-in-force');
    for (const k of ['processors.i1', 'processors.i2_v21', 'processors.i3_v9', 'processors.i4_v14', 'processors.microsoft_v21', 'processors.i6_v21',
      'processors.provider_v13', 'processors.cloudflare_g14c', 'processors.scaleway_g14c', 'processors.scalingo_v18', 'processors.sentry_v18', 'transfers.p1']) {
      expect(box, k).toHaveTextContent(v21Text(k));
    }
    for (const name of ['Neon (contrat Databricks, Inc.)', 'Cloudflare, Inc. (service Workers AI)', 'Scaleway SAS (France) : hébergement de notre moteur de calcul OpenFisca',
      '8x8, Inc.', 'Scalingo SAS', 'Microsoft']) expect(box).toHaveTextContent(name);
    expect(container.textContent).not.toContain('Neon, LLC (groupe Databricks');
    expect(screen.queryByTestId('beta-processors-accounts')).toBeNull();
    expect(box).toHaveTextContent('OpenStreetMap');
  });
  it('the map-tiles sentence exists in every language (taken from the existing translated beta paragraph)', () => {
    for (const l of LOCALES) expect(legalJson(l)['privacy.measurement.mapTiles'], l).toMatch(/OpenStreetMap/);
  });
});

describe('L-11 / L-15: CGU summary (shown while no citizen terms are in force)', () => {
  const cgu = async (open) => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', '');
    vi.stubEnv('VITE_PUBLIC_BETA', 'true');
    vi.stubEnv('VITE_PUBLIC_BETA_OPEN_SURFACES', open);
    return renderPage('CGU', '/cgu');
  };
  it('L-11: the assistant line carries « lorsque l\'assistant est ouvert » (summary only, every language); the approved CGU is not edited', async () => {
    const { container } = await cgu('');
    expect(container.textContent).toContain("pour guider les usagers vers les aides pertinentes, lorsque l'assistant est ouvert.");
    expect(legalJson('en')['terms.service.assistant']).toContain('when the assistant is open');
    for (const l of LOCALES) expect(legalJson(l)['terms.service.assistant'], l).not.toBe('');
    const doc = draftFor('cgu-citoyen', { approved: V21, production: true });
    expect(doc.version).toBe('v14-2026-11-24');
    expect(draftTextKeys(doc).some(([, text]) => text.includes("lorsque l'assistant est ouvert"))).toBe(false);
  });
  it('L-15: accounts + appointments open: « La demande de rendez-vous est ouverte », never « pas encore ouverte »', async () => {
    await cgu('accounts,appointments');
    const p = screen.getByTestId('cgu-accounts');
    expect(p).toHaveTextContent('La demande de rendez-vous est ouverte, depuis un compte personnel.');
    expect(p).not.toHaveTextContent('pas encore ouverte');
    for (const l of LOCALES) expect(legalJson(l)['terms.service.accountsBookingOpen'], l).toBeTruthy();
  });
  it('L-15: accounts open, appointments closed: the former sentence (still true)', async () => {
    await cgu('accounts');
    expect(screen.getByTestId('cgu-accounts')).toHaveTextContent("La prise de rendez-vous n'est pas encore ouverte");
  });
});
