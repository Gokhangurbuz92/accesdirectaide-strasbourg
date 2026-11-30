#!/usr/bin/env node
/**
 * B14 deep links: writes the two verification files the website must serve so that links to www.accesdirectaide.fr open the app.
 *   ADA_ANDROID_CERT_SHA256 = SHA-256 fingerprint of the APP SIGNING key (Play Console › Test and release › App integrity › App signing),
 *                             « AA:BB:… »; several values may be separated by commas (e.g. the upload key too, for side-loaded test builds)
 *   ADA_APPLE_TEAM_ID       = the 10-character Team ID of the Apple Developer membership
 * Both are public identifiers, not secrets. Output: public/.well-known/assetlinks.json and public/.well-known/apple-app-site-association
 * (then released with the website; vercel.json must serve the second one as application/json, without redirect — see the owner package).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_ID = 'fr.accesdirectaide.app';
const sha = (process.env.ADA_ANDROID_CERT_SHA256 || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
const team = (process.env.ADA_APPLE_TEAM_ID || '').trim();
if (!sha.length || !sha.every((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s))) throw new Error('ADA_ANDROID_CERT_SHA256: 32 hex bytes separated by « : » expected');
if (!/^[A-Z0-9]{10}$/.test(team)) throw new Error('ADA_APPLE_TEAM_ID: 10 upper-case letters or digits expected');

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', '.well-known');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'assetlinks.json'), JSON.stringify([
  { relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: APP_ID, sha256_cert_fingerprints: sha } },
], null, 2) + '\n');
writeFileSync(join(dir, 'apple-app-site-association'), JSON.stringify({
  applinks: { details: [{ appIDs: [`${team}.${APP_ID}`], components: [{ '/': '/*' }] }] },
}, null, 2) + '\n');
console.log('public/.well-known/assetlinks.json and apple-app-site-association written');
