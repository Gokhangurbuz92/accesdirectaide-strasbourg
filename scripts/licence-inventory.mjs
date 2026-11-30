#!/usr/bin/env node
/**
 * Maintainability (Q09) — the licences of what ships: every package of the PRODUCTION dependency tree (npm ls --omit=dev, the lockfile's resolution) with its
 * declared licence, read from the installed package. Writes docs/reports/licences-production.json and prints the count per licence; a package whose
 * licence is copyleft (GPL / AGPL / LGPL / SSPL / EUPL / CC-BY-SA / MPL), missing or « UNLICENSED » is listed for a person to review — the script decides
 * nothing, except the dual-licence ELECTIONS recorded below (B16, 30/11/2026), which say which of the offered licences the product uses.
 * The data the product publishes have their own licences (Licence Ouverte 2.0 for the official sources), recorded with each source (SourceRegistryEntry).
 *   node scripts/licence-inventory.mjs [--check] [--dev] [--notices]
 *   --check    exit 1 when a package needs a review
 *   --dev      also writes docs/reports/licences-dev.json: the packages used only to build / test (never shipped), with their licences
 *   --notices  writes public/licences-tiers.txt: name, version, licence and the licence TEXT of every production package (identical texts printed once),
 *              served with the site — the browser bundle redistributes MIT / BSD / ISC / Apache code, whose licences require their notice to accompany it
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tree = JSON.parse(execFileSync('npm', ['ls', '--omit=dev', '--all', '--json', '--long'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }));
const seen = new Map();
(function walk(deps, at) {
  for (const [name, d] of Object.entries(deps || {})) {
    const key = `${name}@${d.version}`;
    if (d.extraneous) continue;   // B16: installed locally but not in the lockfile — never deployed (e.g. a stray @img/sharp-wasm32)
    if (!seen.has(key) && d.version) {
      const dir = d.path || path.join(at, 'node_modules', name);
      let licence = null; let repo = null;
      try { const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); licence = typeof pj.license === 'string' ? pj.license : pj.license?.type || (Array.isArray(pj.licenses) ? pj.licenses.map((l) => l.type || l).join(' OR ') : null); repo = typeof pj.repository === 'string' ? pj.repository : pj.repository?.url || null; } catch { /* not installed here */ }
      seen.set(key, { name, version: d.version, licence, repository: repo, dir });
    }
    walk(d.dependencies, d.path || path.join(at, 'node_modules', name));
  }
})(tree.dependencies, ROOT);
const items = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
const REVIEW = /(^|[^L])GPL|AGPL|LGPL|SSPL|EUPL|CC-BY-SA|MPL|UNLICENSED/i;
/** B16: dual-licensed packages — the licence the product elects (a permissive one offered by the authors); own workspaces are the product itself */
const ELECTIONS = { jszip: 'MIT', dompurify: 'Apache-2.0', rgbcolor: 'MIT' };
const OWN = new Set(['acces-direct-aide', '@ada/shared']);
for (const i of items) if (ELECTIONS[i.name] && i.licence && i.licence.includes(ELECTIONS[i.name])) i.elected = ELECTIONS[i.name];
const review = items.filter((i) => !OWN.has(i.name) && !i.elected && (!i.licence || REVIEW.test(i.licence)));
const byLicence = {}; for (const i of items) byLicence[i.licence || '(non déclarée)'] = (byLicence[i.licence || '(non déclarée)'] || 0) + 1;
/** the report never carries the local install path */
const publicRow = (/** @type {Record<string, any>} */ i) => Object.fromEntries(Object.entries(i).filter(([k]) => k !== 'dir'));
const out = { generatedAt: new Date().toISOString(), scope: 'npm ls --omit=dev --all (production dependency tree)', packages: items.length, byLicence, elections: ELECTIONS, toReview: review.map(publicRow), items: items.map(publicRow) };
fs.mkdirSync(path.join(ROOT, 'docs', 'reports'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', 'reports', 'licences-production.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`${items.length} paquets de production :`, Object.entries(byLicence).sort((a, b) => b[1] - a[1]).map(([l, n]) => `${l} ${n}`).join(', '));
console.log(review.length ? `À revoir par une personne (${review.length}) : ${review.map((r) => `${r.name}@${r.version} (${r.licence || 'non déclarée'})`).join(', ')}` : 'Aucune licence copyleft ou absente.');
if (process.argv.includes('--dev')) {
  const full = JSON.parse(execFileSync('npm', ['ls', '--all', '--json', '--long'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }));
  const all = new Map();
  (function walkAll(deps, at) { for (const [name, d] of Object.entries(deps || {})) { const key = `${name}@${d.version}`; if (d.version && !d.extraneous && !all.has(key)) { const dir = d.path || path.join(at, 'node_modules', name); let licence = null; try { const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); licence = typeof pj.license === 'string' ? pj.license : pj.license?.type || (Array.isArray(pj.licenses) ? pj.licenses.map((l) => l.type || l).join(' OR ') : null); } catch { /* absent */ } all.set(key, { name, version: d.version, licence }); } walkAll(d.dependencies, d.path || path.join(at, 'node_modules', name)); } })(full.dependencies, ROOT);
  const devOnly = [...all.entries()].filter(([k]) => !seen.has(k)).map(([, v]) => v).sort((a, b) => a.name.localeCompare(b.name));
  const byDev = {}; for (const i of devOnly) byDev[i.licence || '(non déclarée)'] = (byDev[i.licence || '(non déclarée)'] || 0) + 1;
  const devReview = devOnly.filter((i) => !OWN.has(i.name) && (!i.licence || REVIEW.test(i.licence)));
  fs.writeFileSync(path.join(ROOT, 'docs', 'reports', 'licences-dev.json'), JSON.stringify({ generatedAt: out.generatedAt, scope: 'npm ls --all minus the production tree: build / test tools, never shipped', packages: devOnly.length, byLicence: byDev, toReview: devReview, items: devOnly }, null, 1) + '\n');
  console.log(`${devOnly.length} paquets de développement seulement ; à revoir : ${devReview.map((r) => `${r.name}@${r.version} (${r.licence || 'non déclarée'})`).join(', ') || 'aucun'}`);
}

if (process.argv.includes('--notices')) {
  const texts = new Map(); const lines = []; let missing = 0;
  for (const i of items.filter((x) => !OWN.has(x.name))) {
    let text = null;
    try { const f = fs.readdirSync(i.dir).filter((n) => /^(licen[cs]e|copying|notice)(\.|-|$)/i.test(n)).sort(); text = f.map((n) => fs.readFileSync(path.join(i.dir, n), 'utf8').trim()).join('\n\n') || null; } catch { /* absent */ }
    const head = `${i.name}@${i.version} — ${i.elected ? `${i.elected} (choisie parmi ${i.licence})` : i.licence || 'licence non déclarée'}${i.repository ? ` — ${i.repository.replace(/^git\+/, '')}` : ''}`;
    if (!text) { missing += 1; lines.push({ head, ref: null }); continue; }
    const key = text.replace(/\s+/g, ' ');
    if (!texts.has(key)) texts.set(key, { n: texts.size + 1, text });
    lines.push({ head, ref: texts.get(key).n });
  }
  const doc = ['Accès Direct Aide — composants tiers distribués avec le site / third-party components shipped with the site', '',
    'Chaque composant reste sous sa propre licence. Liste produite par scripts/licence-inventory.mjs --notices à partir de l\'arbre de production npm ;',
    'les textes identiques sont imprimés une fois (« texte n° »). Polices Inter : /fonts/LICENSE.txt (SIL OFL 1.1).', '',
    ...lines.map((l) => `${l.head}${l.ref ? ` — texte n° ${l.ref}` : ' — aucun texte de licence fourni dans le paquet'}`), '',
    ...[...texts.values()].flatMap((t) => [`===== texte n° ${t.n} =====`, t.text, ''])].join('\n');
  fs.writeFileSync(path.join(ROOT, 'public', 'licences-tiers.txt'), doc);
  console.log(`public/licences-tiers.txt : ${lines.length} paquets, ${texts.size} textes distincts, ${missing} sans texte fourni`);
}
if (process.argv.includes('--check') && review.length) process.exit(1);
