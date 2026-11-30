#!/usr/bin/env node
/**
 * B14 mobile: builds mobile/www, the only files bundled inside the Android and iOS apps.
 * The apps load https://www.accesdirectaide.fr (server.url); nothing of the web app is copied, so the website stays the single source.
 * Bundled: offline.html (the PWA offline page, copied unchanged from public/) shown when the first load fails without network, and an
 * index.html that only forwards to the website (iOS serves bundled files from capacitor://localhost, so the offline page's « Réessayer » link lands here).
 */
import { mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const mobileDir = join(here, '..');
const repoRoot = join(mobileDir, '..');
const www = join(mobileDir, 'www');
const SITE = 'https://www.accesdirectaide.fr';

rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });
copyFileSync(join(repoRoot, 'public', 'offline.html'), join(www, 'offline.html'));
writeFileSync(join(www, 'index.html'), `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=${SITE}/">
<title>AccesDirectAide</title>
<script>location.replace(${JSON.stringify(SITE)} + (location.pathname.startsWith('/') ? location.pathname : '/'));</script>
</head>
<body><p><a href="${SITE}/">AccesDirectAide</a></p></body>
</html>
`);
console.log('mobile/www ready: offline.html, index.html');
