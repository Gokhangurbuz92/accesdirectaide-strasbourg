/**
 * B14 — Android and iOS shells (mobile/). Guards the security and store-preparation contract:
 * the apps load only https://www.accesdirectaide.fr, keep no secret in the repository, and the six store listings respect the store limits and
 * never state that a person HAS a right (api/lib/entitlementWording.js).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { claimsEntitlement } from '../../api/lib/entitlementWording.js';

const root = join(import.meta.dirname, '..', '..');
const read = (/** @type {string} */ p) => readFileSync(join(root, p), 'utf8');
const LANGS = ['fr', 'en', 'tr', 'ar', 'de', 'uk'];

describe('B14 mobile shell configuration', () => {
  const cap = JSON.parse(read('mobile/capacitor.config.json'));

  it('loads only the production website over HTTPS, with the bundled offline page as error page', () => {
    expect(cap.server.url).toBe('https://www.accesdirectaide.fr');
    expect(cap.server.cleartext).toBe(false);
    expect(cap.server.errorPath).toBe('offline.html');
    expect(cap.server.allowNavigation ?? []).toEqual([]);
    expect(cap.android.allowMixedContent).toBe(false);
    expect(cap.android.webContentsDebuggingEnabled).toBe(false);
    expect(cap.ios.limitsNavigationsToAppBoundDomains).toBe(true);
  });

  it('Android: no backup of WebView cookies, no cleartext, App Links limited to the two site hosts, signing only from the environment', () => {
    const manifest = read('mobile/android/app/src/main/AndroidManifest.xml');
    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).toContain('android:usesCleartextTraffic="false"');
    const hosts = [...manifest.matchAll(/android:host="([^"]+)"/g)].map((m) => m[1]).sort();
    expect(hosts).toEqual(['accesdirectaide.fr', 'www.accesdirectaide.fr']);
    expect(manifest).not.toMatch(/CAMERA|RECORD_AUDIO|LOCATION|READ_CONTACTS/);
    const gradle = read('mobile/android/app/build.gradle');
    expect(gradle).toContain("System.getenv('ADA_ANDROID_KEYSTORE_PASSWORD')");
    expect(gradle).not.toMatch(/storePassword\s+['"]/);
  });

  it('iOS: app-bound domains and associated domains name only the site (and the visio provider for app-bound frames)', () => {
    const plist = read('mobile/ios/App/App/Info.plist');
    const bound = plist.split('<key>WKAppBoundDomains</key>')[1].split('</array>')[0];
    expect([...bound.matchAll(/<string>([^<]+)<\/string>/g)].map((m) => m[1])).toEqual(['www.accesdirectaide.fr', 'accesdirectaide.fr', '8x8.vc']);
    expect(plist).toContain('<key>ITSAppUsesNonExemptEncryption</key>');
    const ent = read('mobile/ios/App/App/App.entitlements');
    expect([...ent.matchAll(/<string>([^<]+)<\/string>/g)].map((m) => m[1])).toEqual(['applinks:www.accesdirectaide.fr', 'applinks:accesdirectaide.fr']);
  });
});

describe('B14 store listings', () => {
  const { listings } = JSON.parse(read('mobile/store/listings.json'));

  it('has the six interface languages', () => {
    expect(Object.keys(listings).sort()).toEqual([...LANGS].sort());
  });

  for (const lang of LANGS) {
    it(`${lang}: store length limits and no entitlement claim`, () => {
      const l = listings[lang];
      expect([...l.title].length).toBeLessThanOrEqual(30);
      expect([...l.subtitle].length).toBeLessThanOrEqual(30);
      expect([...l.shortDescription].length).toBeLessThanOrEqual(80);
      expect([...l.promotionalText].length).toBeLessThanOrEqual(170);
      expect([...l.fullDescription].length).toBeLessThanOrEqual(4000);
      expect(Buffer.byteLength(l.keywords, 'utf8')).toBeLessThanOrEqual(100);
      expect(claimsEntitlement([l.shortDescription, l.promotionalText, l.fullDescription])).toBe(false);
      expect(l.fullDescription).toContain('https://www.accesdirectaide.fr/politique-confidentialite');
    });
  }

  it('French says ADA is not an administration and that only the competent body decides', () => {
    expect(listings.fr.fullDescription).toContain("n'est pas une administration");
    expect(listings.fr.fullDescription).toContain('vous pouvez vérifier si vous avez droit');
    expect(listings.fr.fullDescription).toContain("seul l'organisme compétent décide");
  });
});
