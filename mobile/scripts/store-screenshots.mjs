#!/usr/bin/env node
/**
 * B14 store preparation: turns the emulator captures in mobile/evidence/android/<lang>-<page>.png (1080 x 2400) into Google Play phone
 * screenshots (1080 x 2160, ratio 2:1 as Play requires at most 2:1): the status bar and the gesture bar are cropped, nothing is retouched.
 */
import { createRequire } from 'node:module';
import { mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const mobileDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const sharp = createRequire(join(mobileDir, '..', 'package.json'))('sharp');
const pages = ['home', 'aides', 'situation'];
for (const lang of ['fr', 'en', 'tr', 'ar', 'de', 'uk']) {
  const out = join(mobileDir, 'store', 'screenshots', 'android', lang);
  mkdirSync(out, { recursive: true });
  for (const [i, page] of pages.entries()) {
    const src = join(mobileDir, 'evidence', 'android', `${lang}-${page}.png`);
    if (!existsSync(src)) { console.warn('missing', src); continue; }
    await sharp(src).extract({ left: 0, top: 130, width: 1080, height: 2160 }).png().toFile(join(out, `0${i + 1}-${page}.png`));
  }
}
console.log('store screenshots written to mobile/store/screenshots/android/<lang>/');
