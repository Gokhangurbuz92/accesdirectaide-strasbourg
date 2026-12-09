// @ts-nocheck
/**
 * R13 RGAA sweep — the route inventory, read from src/pages/index.jsx (the single router) so that a new route is swept without editing this file.
 * Every <Route path> is listed with its surface; parameters are filled from the LAB fixtures (fill()); the catch-all « * » routes are swept once each
 * through a path that does not exist. Routes that only redirect are still opened: the sweep records where they land and audits that page once.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROUTER = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../src/pages/index.jsx');

/** every route of the router: { path, surface } (absolute paths; nested /admin and /pro children resolved) */
export function inventory(src = fs.readFileSync(ROUTER, 'utf8')) {
  const out = []; const stack = [];
  for (const line of src.split('\n')) {
    const m = line.match(/<Route\s+(?:path="([^"]*)"|index\b)/);
    if (m) {
      const raw = m[1];
      const parent = stack.length ? stack[stack.length - 1] : '';
      const abs = raw === undefined ? null : raw.startsWith('/') || raw === '*' && !parent ? raw : `${parent}/${raw}`;
      if (abs && !out.some((r) => r.path === abs)) out.push({ path: abs, surface: surfaceOf(abs) });
      // an opening <Route …> (children follow) ends with « > », a self-closing one with « /> » (a trailing {/* comment */} ignored)
      const end = line.replace(/\{\/\*.*?\*\/\}/g, '').trimEnd();
      if (!end.endsWith('/>') && end.endsWith('>')) stack.push(abs ?? parent);
      continue;
    }
    if (/^\s*<\/Route>/.test(line)) stack.pop();
  }
  return out;
}

export function surfaceOf(p) {
  if (/^\/admin(\/|$)/.test(p)) return /\/admin\/login$/.test(p) ? 'Admin-anon' : 'Admin';
  if (/^\/pro(\/|$)/.test(p)) return /\/pro\/(login|register|register-invite|forgot-password|reset-password|guide-public)$/.test(p) ? 'Pro-anon' : 'Pro';
  if (/^\/compte(\/|$)/.test(p) || p === '/passeport-social') return 'Citizen';
  if (/^\/institution$/.test(p)) return 'Institution';
  return 'Public';
}

/** a concrete URL for a route pattern (null = not sweepable, with the reason in SKIP) */
export const SKIP = {
  '/__sentry_test': 'developer error trigger behind the diagnostics flag (not a user page)',
};
export function fill(p, C) {
  if (SKIP[p]) return null;
  const v = {
    ':structureSlug': C?.structure?.slug ?? 'structure-synthetique', ':slug': null, ':id': null, ':categorySlug': 'logement', ':territorySlug': 'strasbourg',
    ':conversationId': 'sweep-conversation-inexistante', ':roomId': 'sweep-salle-inexistante', ':shareId': 'sweep-partage-inexistant', ':versionId': 'sweep-version-inexistante',
    ':token': 'sweep-jeton-invalide', ':need': 'energie',
  };
  let u = p.replace(/\/\*$/, '/sweep-page-qui-n-existe-pas');
  if (u === '*') u = '/sweep-page-qui-n-existe-pas';
  // record pages: the verified synthetic aide / démarche seeded by run.sh; structures: the LAB structure; others: a synthetic id (their not-found state)
  if (/^\/aides\/:slug$|^\/aide\/:slug$/.test(u)) u = '/aides/aide-synthetique-fa4';
  else if (/^\/demarches\/:slug$/.test(u)) u = '/demarches/demarche-synthetique-fa4';
  else if (/^\/(structures|annuaire)\/:slug$/.test(u)) u = `/structures/${C?.structure?.slug ?? 'structure-synthetique'}`;
  else if (/^\/admin\/aides\/:id$/.test(u)) u = `/admin/aides/${C?.aide?.id ?? 'sweep-id'}`;
  else if (/^\/admin\/structures\/:id$/.test(u)) u = `/admin/structures/${C?.structure?.id ?? 'sweep-id'}`;
  u = u.replace(/:slug/g, 'sweep-fiche-inexistante').replace(/:id/g, 'sweep-id-inexistant');
  for (const [k, val] of Object.entries(v)) if (val) u = u.split(k).join(val);
  return u;
}
