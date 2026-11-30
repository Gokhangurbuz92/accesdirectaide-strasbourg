// Q09 / B16 — the site ships the notices of the third-party code its bundle redistributes (public/licences-tiers.txt, scripts/licence-inventory.mjs --notices)
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';

const notices = fs.readFileSync('public/licences-tiers.txt', 'utf8');
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const listed = new Set(notices.split('\n').map((l) => l.split(' — ')[0].replace(/@v(\d)/, '@$1')).filter((h) => /@\S+$/.test(h)));   // a package.json may write « v0.0.10 »

describe('third-party notices', () => {
  it('lists every production package of the lockfile (name@version), optional platform binaries aside', () => {
    const prod = Object.entries(lock.packages).filter(([p, e]) => p.startsWith('node_modules/') && !e.dev && !e.devOptional && !e.optional && !e.link)
      .map(([p, e]) => `${p.slice(p.lastIndexOf('node_modules/') + 'node_modules/'.length)}@${e.version}`);
    const missing = [...new Set(prod)].filter((k) => !listed.has(k));
    expect(missing, missing.slice(0, 20).join(', ')).toEqual([]);
  });
  it('records the dual-licence elections and carries licence texts', () => {
    expect(notices).toMatch(/^jszip@\S+ — MIT \(choisie parmi \(MIT OR GPL-3\.0-or-later\)\)/m);
    expect(notices).toMatch(/^dompurify@\S+ — Apache-2\.0 \(choisie parmi/m);
    expect(notices).toMatch(/===== texte n° 1 =====/);
    expect(notices).toMatch(/Permission is hereby granted, free of charge/);
  });
  it('never contains a local path', () => { expect(notices).not.toMatch(/\/Users\/|\/home\/|C:\\/); });
  it('the Inter fonts keep their OFL text next to them', () => { expect(fs.readFileSync('public/fonts/LICENSE.txt', 'utf8')).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/i); });
});
