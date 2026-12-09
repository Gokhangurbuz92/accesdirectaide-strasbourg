#!/usr/bin/env node
// @ts-nocheck
/**
 * R13 RGAA sweep — turns the sweep JSON (SWEEP_OUT) into a Markdown report: per route × language counts, then each distinct issue with its RGAA criterion,
 * WCAG success criterion, impact, selectors and the routes / languages where it appears. Usage: node e2e-a11y/sweep/report.mjs <sweep.json> <report.md> [title]
 */
import fs from 'node:fs';

const [, , IN, OUT, TITLE = 'Balayage d’accessibilité orienté RGAA (automatisé + scripté)'] = process.argv;
if (!IN || !OUT) { console.error('usage: report.mjs <sweep.json> <report.md> [title]'); process.exit(2); }
const J = JSON.parse(fs.readFileSync(IN, 'utf8'));
const rows = J.rows;
const LANGS = J.langs;
const SERIOUS = new Set(['serious', 'critical']);
const NA = (r) => /^NA\b/.test(String(r.detail || ''));

const fails = rows.filter((r) => !r.pass && r.check !== 'redirect');
const audited = rows.filter((r) => r.check === 'reachable');
const redirects = rows.filter((r) => r.check === 'redirect');

// distinct issues: axe rule id, or scripted check (+ a normalised detail so that two different problems of one check stay apart)
const keyOf = (r) => (r.check.startsWith('axe') ? `${r.check}:${r.rule}` : r.check);
const groups = new Map();
for (const r of fails) { const k = keyOf(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }

const by = (arr, f) => arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
const L = [];
L.push(`# ${TITLE}`, '');
L.push(`Exécution : ${J.ranAt} — environnement : ${J.base}. Langues : ${LANGS.join(', ')} ; vérifications complètes (clavier, zoom 200 %, couleurs forcées, espacement 1280 px) en : ${J.full.join(', ')}.`, '');
L.push('**Ce document n’est pas un audit RGAA** et ne vaut pas déclaration de conformité : il rassemble des tests automatisés (axe-core, WCAG 2.0/2.1/2.2 A et AA) et des vérifications scriptées rattachées à des critères RGAA 4.1.2. Les critères qu’une machine ne sait pas juger (pertinence des alternatives, cohérence de la navigation, compréhension, restitution réelle par un lecteur d’écran) ne sont pas couverts. La déclaration d’accessibilité reste « non conforme ».', '');
L.push('## Synthèse', '');
L.push(`- Routes du routeur balayées : ${J.routes.length} (paramètres remplis avec les données synthétiques du LAB) ; pages auditées (route × langue) : ${audited.length - redirects.length} ; redirections vers une page déjà auditée : ${redirects.length}.`);
L.push(`- Lignes de vérification : ${rows.length} ; constats : ${fails.length} ; dont axe serious/critical : ${fails.filter((r) => r.check.startsWith('axe') && SERIOUS.has(r.impact)).length}.`);
L.push(`- Problèmes distincts : ${groups.size}.`, '');
L.push('| Vérification | RGAA | WCAG | Conformes | Constats |', '|---|---|---|---:|---:|');
const checks = {};
for (const r of rows) { if (r.check === 'redirect') continue; const c = checks[r.check] ??= { rgaa: r.rgaa, wcag: r.wcag || '', pass: 0, fail: 0 }; if (r.pass) c.pass += 1; else c.fail += 1; if (r.wcag && !c.wcag.includes(r.wcag)) c.wcag = c.wcag ? `${c.wcag} ${r.wcag}`.split(' ').filter((v, i, a) => a.indexOf(v) === i).join(' ') : r.wcag; }
for (const [k, c] of Object.entries(checks).sort()) L.push(`| ${k} | ${c.rgaa} | ${c.wcag.split(' ').slice(0, 6).join(' ')} | ${c.pass} | ${c.fail} |`);
L.push('');

L.push('## Problèmes distincts', '');
if (!groups.size) L.push('Aucun constat.', '');
const sorted = [...groups.entries()].sort((a, b) => (SERIOUS.has(b[1][0].impact) - SERIOUS.has(a[1][0].impact)) || b[1].length - a[1].length);
let n = 0;
for (const [k, list] of sorted) {
  n += 1; const r0 = list[0];
  const langs = Object.entries(by(list, (r) => r.lang)).map(([l, c]) => `${l} ${c}`).join(', ');
  const routes = [...new Set(list.map((r) => r.url))];
  L.push(`### ${n}. ${k}${r0.impact ? ` (${r0.impact})` : ''}`, '');
  L.push(`- RGAA : ${r0.rgaa} — WCAG : ${r0.wcag || '—'} — occurrences (route × langue) : ${list.length} (${langs})`);
  L.push(`- Description : ${String(r0.detail || '').replace(/\|/g, '\\|').slice(0, 300)}`);
  const sels = [...new Set(list.map((r) => r.selector).filter(Boolean))].slice(0, 4);
  if (sels.length) L.push(`- Sélecteurs : ${sels.map((s) => `\`${String(s).slice(0, 160).replace(/`/g, "'")}\``).join(' ; ')}`);
  L.push(`- Routes (${routes.length}) : ${routes.slice(0, 25).map((u) => `\`${u}\``).join(', ')}${routes.length > 25 ? ' …' : ''}`);
  const shots = [...new Set(list.map((r) => r.shot).filter(Boolean))].slice(0, 3);
  if (shots.length) L.push(`- Captures : ${shots.join(' ; ')}`);
  L.push('');
}

L.push('## Détail par route et par langue', '', 'Chaque cellule : constats axe serious/critical · autres constats axe · constats scriptés (— = redirection vers une page déjà auditée, ∅ = non balayée).', '');
L.push(`| Route | ${LANGS.join(' | ')} |`, `|---|${LANGS.map(() => '---').join('|')}|`);
for (const rt of J.routes) {
  const cells = LANGS.map((l) => {
    const mine = rows.filter((r) => r.lang === l && r.route === rt.path);
    if (!mine.length) return '∅';
    if (mine.some((r) => r.check === 'redirect')) return '—';
    const f = mine.filter((r) => !r.pass && !NA(r));
    const sc = f.filter((r) => r.check.startsWith('axe') && SERIOUS.has(r.impact)).length;
    const ax = f.filter((r) => r.check.startsWith('axe') && !SERIOUS.has(r.impact)).length;
    const sp = f.filter((r) => !r.check.startsWith('axe')).length;
    return `${sc}·${ax}·${sp}`;
  });
  L.push(`| \`${rt.url}\` | ${cells.join(' | ')} |`);
}
L.push('');
const forms = rows.filter((r) => r.check === 'form-errors');
if (forms.length) {
  L.push('## Formulaires — soumission vide (fr)', '', '| Page | Résultat | Détail |', '|---|---|---|');
  for (const r of forms) L.push(`| \`${r.url}\` | ${r.pass ? 'conforme' : 'constat'} | ${String(r.detail).replace(/\|/g, '\\|').slice(0, 160)} |`);
  L.push('');
}
fs.writeFileSync(OUT, `${L.join('\n')}\n`);
console.log(`${fails.length} findings, ${groups.size} distinct → ${OUT}`);
