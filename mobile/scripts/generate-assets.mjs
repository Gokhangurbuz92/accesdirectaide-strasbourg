#!/usr/bin/env node
/**
 * B14 mobile: app icons and splash screens for Android and iOS, generated from the current ADA logo (public/logo.svg).
 * Re-run after a logo change: node mobile/scripts/generate-assets.mjs (uses sharp from the repository's own dependencies).
 * Every existing splash/icon file keeps its size; only its pixels are replaced.
 */
import { createRequire } from 'node:module';
import { readdirSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const mobileDir = join(here, '..');
const repoRoot = join(mobileDir, '..');
const require = createRequire(join(repoRoot, 'package.json'));
const sharp = require('sharp');

const LOGO = join(repoRoot, 'public', 'logo.svg');
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };

/** The logo, fitted in a square of `inner` px, centred on a white canvas of `width` x `height`. */
async function logoOn(width, height, inner) {
  const mark = await sharp(LOGO, { density: 300 }).resize(inner, inner, { fit: 'contain', background: WHITE }).flatten({ background: WHITE }).png().toBuffer();
  return sharp({ create: { width, height, channels: 4, background: WHITE } })
    .composite([{ input: mark, left: Math.round((width - inner) / 2), top: Math.round((height - inner) / 2) }])
    .flatten({ background: WHITE });
}

async function write(img, file) {
  mkdirSync(dirname(file), { recursive: true });
  await img.png().toFile(file);
}

async function roundIcon(size, file) {
  const base = await (await logoOn(size, size, Math.round(size * 0.78))).png().toBuffer();
  const mask = Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`);
  await sharp(base).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toFile(file);
}

const res = join(mobileDir, 'android', 'app', 'src', 'main', 'res');
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [d, k] of Object.entries(densities)) {
  const dir = join(res, `mipmap-${d}`);
  await write(await logoOn(48 * k, 48 * k, Math.round(48 * k * 0.86)), join(dir, 'ic_launcher.png'));
  await roundIcon(48 * k, join(dir, 'ic_launcher_round.png'));
  // adaptive icon foreground: 108 dp canvas, the logo inside the 66 dp safe zone; background colour stays @color/ic_launcher_background (white)
  await write(await logoOn(108 * k, 108 * k, Math.round(108 * k * 0.58)), join(dir, 'ic_launcher_foreground.png'));
}
for (const dir of readdirSync(res).filter((n) => n.startsWith('drawable'))) {
  const file = join(res, dir, 'splash.png');
  if (!existsSync(file)) continue;
  const { width, height } = await sharp(file).metadata();
  await write(await logoOn(width, height, Math.round(Math.min(width, height) * 0.36)), file);
}

const xc = join(mobileDir, 'ios', 'App', 'App', 'Assets.xcassets');
// App Store icon: 1024 px, no transparency
await (await logoOn(1024, 1024, 860)).removeAlpha().png().toFile(join(xc, 'AppIcon.appiconset', 'AppIcon-512@2x.png'));
for (const name of readdirSync(join(xc, 'Splash.imageset')).filter((n) => n.endsWith('.png'))) {
  await write(await logoOn(2732, 2732, 900), join(xc, 'Splash.imageset', name));
}

// Store artwork (listing assets, not packaged in the apps)
const store = join(mobileDir, 'store', 'graphics');
mkdirSync(store, { recursive: true });
await (await logoOn(512, 512, 440)).removeAlpha().png().toFile(join(store, 'play-icon-512.png'));
// Google Play feature graphic (1024 x 500): the logo only, no text, so one image serves the six languages
await (await logoOn(1024, 500, 380)).removeAlpha().png().toFile(join(store, 'play-feature-graphic-1024x500.png'));
console.log('icons and splash screens generated from public/logo.svg');
