/**
 * R12.1 D1-§6-02 — mobile parity and shared secure APIs. The Android / iOS apps (mobile/, B14) are shells that load the website itself
 * (capacitor server.url): every screen of the web router — the R11 case-work screens included — is the same screen in the apps, and the apps call
 * the same same-origin /api routes with the same cookie session and the same CSRF double-submit as the browser. There is no second, mobile-only API.
 * Guards: a change that bundled a copy of the web app, pointed the apps at another host, gave the apps their own API base or let an API client call an
 * absolute host would break this parity and fails here. (Run on real devices is outside the LAB: see the report.)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..');
const read = (/** @type {string} */ p) => readFileSync(join(root, p), 'utf8');
const SITE = 'https://www.accesdirectaide.fr';

describe('the apps are the website (one product, one set of screens)', () => {
  const cap = JSON.parse(read('mobile/capacitor.config.json'));

  it('the shell loads the website and bundles no copy of the web app', () => {
    expect(cap.server.url).toBe(SITE);
    const prepare = read('mobile/scripts/prepare-www.mjs');
    expect(prepare).toContain(`const SITE = '${SITE}'`);
    // only the offline page and a forwarding index are bundled
    expect(prepare.match(/copyFileSync\(/g)).toHaveLength(1);
    expect(prepare).toContain("join(repoRoot, 'public', 'offline.html')");
    expect(prepare).not.toMatch(/dist|src\//);
  });

  it('the R11 screens (case work, tasks, pilotage, the person\'s accompaniments and documents) are routes of that same web app', () => {
    const router = read('src/pages/index.jsx');
    for (const route of ['path="dossiers/:id"', 'path="taches"', 'path="pilotage"', 'path="orientations/:id"', 'path="dossiers/documents"',
      'path="/compte/accompagnements"', 'path="/compte/documents-accompagnement"', 'path="/compte/rendez-vous"']) {
      expect(router, route).toContain(route);
    }
    // the site is responsive (the same screens on a phone)
    expect(read('index.html')).toMatch(/<meta name="viewport" content="width=device-width, initial-scale=1(\.0)?"/);
  });

  it('iOS app-bound domains and Android App Links name the site, so in-app navigation stays inside the same origin', () => {
    const plist = read('mobile/ios/App/App/Info.plist');
    expect(plist.split('<key>WKAppBoundDomains</key>')[1].split('</array>')[0]).toContain('<string>www.accesdirectaide.fr</string>');
    expect(read('mobile/android/app/src/main/AndroidManifest.xml')).toContain('android:host="www.accesdirectaide.fr"');
  });
});

describe('shared secure APIs: the same same-origin /api routes, session and CSRF for the browser and the apps', () => {
  it('the API base is same-origin by default (no mobile-only host)', () => {
    const cfg = read('src/lib/api/config.ts');
    expect(cfg).toMatch(/return "";/);
    expect(read('.env.example')).toMatch(/^VITE_API_BASE_URL=$/m);
  });

  it('the citizen client calls relative /api paths with the same-origin cookie and the CSRF double-submit for writes', () => {
    const c = read('src/lib/citizenApi.js');
    expect(c).toContain("credentials: /** @type {RequestCredentials} */ ('same-origin')");
    expect(c).toMatch(/csrfFetch\(path, init\)/);
    expect(c).not.toMatch(/https?:\/\//);
    for (const m of c.matchAll(/call\('([^']+)'/g)) expect(m[1].startsWith('/api/'), m[1]).toBe(true);
  });

  it('the generic client sends the CSRF header and fetches the given relative path', () => {
    const c = read('src/api/client.js');
    expect(c).toContain("headers['x-csrf-token'] = csrfToken");
    expect(c).toMatch(/fetch\(path, \{/);
  });

  it('no front-end API helper hard-codes the production host (the shell and the browser reach the same handlers)', () => {
    const files = readdirSync(join(root, 'src/lib'), { recursive: true }).map(String).filter((f) => /api.*\.(js|ts)$/i.test(f) && !/\.test\./.test(f));
    expect(files.length).toBeGreaterThan(2);
    for (const f of files) expect(read(join('src/lib', f)), f).not.toContain('accesdirectaide.fr/api');
  });
});
