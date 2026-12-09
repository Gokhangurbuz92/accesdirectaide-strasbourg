// @ts-nocheck
/**
 * R13 — RGAA-oriented accessibility SWEEP of every route of the router (e2e-a11y/sweep/routes.mjs) in the six interface languages, against the LAB server
 * (e2e-r47/admin/serve.mjs: built app + real API, synthetic sessions, disposable database) started by e2e-a11y/sweep/run.sh. Never :3000, never Production.
 * Automated checks + scripted manual-style checks only. It is NOT an RGAA audit (no qualified auditor, no user test) and never a conformity statement:
 * criteria a machine cannot judge are not covered. Every row goes to SWEEP_OUT (JSON); e2e-a11y/sweep/report.mjs turns it into the Markdown report.
 *
 * Per route × language: axe (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa), <title> present / meaningful / distinct (8.5, 8.6), html lang + dir (8.3, 8.4),
 * one h1 and no skipped level (9.1), landmarks (12.6), images (1.1–1.3), fields named (11.1, 11.2), link purpose (6.1), reduced motion (13.8),
 * reflow 320 px (10.11), text spacing at 320 px (10.12). In the « full » languages (SWEEP_FULL_LANGS, default fr + ar) also: skip link (12.7), a keyboard-only
 * walk to the end of the page (every interactive element reached, focus visible — 12.8, 10.7 — no trap, 12.9), 200 % zoom (10.4), text spacing at 1280 px,
 * forced colours (icon-only controls keep the system text colour, 10.x / 3.x), status messages in a live region (7.5). Forms of the sample are submitted empty
 * (11.10, 11.11) in French.
 */
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import * as otp from 'otplib';
import { inventory, fill } from './routes.mjs';

const C = JSON.parse(fs.readFileSync(process.env.R47_CREDS, 'utf8'));
const B = C.base;
if (new URL(B).hostname !== '127.0.0.1' || new URL(B).port === '3000') throw new Error('loopback LAB only, never :3000');
const LANGS = (process.env.SWEEP_LANGS || 'fr,en,tr,ar,de,uk').split(',').filter(Boolean);
const FULL = new Set((process.env.SWEEP_FULL_LANGS || 'fr,ar').split(',').filter(Boolean));
const SHOTS = process.env.SWEEP_SHOTS || '';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SPACING = '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }';
const DEFAULT_TITLE = /^AccesDirectAide — aides sociales, démarches et lieux d.accueil à Strasbourg$/;   // index.html: the generic site title

let ROUTES = inventory().map((r) => ({ ...r, url: fill(r.path, C) })).filter((r) => r.url);
ROUTES.push({ path: '/admin/*', surface: 'Admin', url: '/admin/sweep-page-qui-n-existe-pas' }, { path: '/pro/*', surface: 'Pro', url: '/pro/sweep-page-qui-n-existe-pas' });
if (process.env.SWEEP_ONLY) { const only = process.env.SWEEP_ONLY.split(','); ROUTES = ROUTES.filter((r) => only.some((o) => r.path === o || r.url === o || (o.endsWith('*') && r.url.startsWith(o.slice(0, -1))))); }

const rows = [];
const rec = (r) => { rows.push(r); if (!r.pass && process.env.SWEEP_VERBOSE) console.log(`FINDING ${r.lang} ${r.route} ${r.check} [${r.rgaa}] — ${String(r.detail).slice(0, 200)}`); };

// ── sessions (as e2e-r47/rgaa/rgaa-audit.pw.mjs)
const CSRF = crypto.randomUUID(); let ipn = 0; const xff = () => `10.51.${Math.floor((ipn += 1) / 250) % 250}.${(ipn % 250) + 1}`;
let adminToken = null;
async function adminSession(request) {
  if (adminToken) return adminToken;
  const A = C.admins[0]; const h = () => ({ 'x-forwarded-for': xff(), 'x-csrf-token': CSRF, cookie: `__csrf=${CSRF}` });
  const l = await (await request.fetch(`${B}/api/admin/login`, { method: 'POST', headers: h(), data: { email: A.email, password: A.password } })).json();
  const v = await (await request.fetch(`${B}/api/admin/mfa-verify`, { method: 'POST', headers: { ...h(), authorization: `Bearer ${l.token}` }, data: { code: otp.generateSync({ secret: A.secret }) } })).json();
  adminToken = v.token; expect(adminToken, 'admin session').toBeTruthy();
  return adminToken;
}
async function contextFor(browser, request, surface, lang) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', locale: lang, extraHTTPHeaders: { 'x-forwarded-for': xff() } });
  await ctx.addInitScript((l) => { try { localStorage.setItem('ada_lang', l); localStorage.setItem('ada_onboarding_done', '1');
    localStorage.setItem('ada_cookie_consent', JSON.stringify({ necessary: true, analytics: false, date: new Date().toISOString() })); } catch { /* */ } }, lang);
  if (surface === 'Citizen') await ctx.addCookies([{ name: 'ada_user_session', value: C.citizen.cookie, url: B, httpOnly: true, sameSite: 'Strict' }]);
  if (surface === 'Pro') await ctx.addInitScript((t) => { try { localStorage.setItem('pro_token', t); } catch { /* */ } }, C.pro.token);
  if (surface === 'Admin') { const t = await adminSession(request); await ctx.addInitScript((x) => { try { sessionStorage.setItem('access_token', x); } catch { /* */ } }, t); }
  return ctx;
}
async function open(page, url) {
  const resp = await page.goto(B + url, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming?.().iterations === Infinity), null, { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(300);
  return resp;
}
async function institutionSignIn(page) {
  if (!(await page.locator('#inst-email').count())) return true;
  await page.locator('#inst-email').fill(C.institution.email); await page.locator('#inst-pass').fill(C.institution.password);
  await page.locator('form').filter({ has: page.locator('#inst-email') }).getByRole('button').first().click();
  return page.locator('#inst-email').waitFor({ state: 'detached', timeout: 20000 }).then(() => true, () => false);
}
const shot = async (page, name) => { if (!SHOTS) return ''; fs.mkdirSync(SHOTS, { recursive: true }); const p = path.join(SHOTS, `${name.replace(/[^a-z0-9-]+/gi, '_').slice(0, 120)}.png`); await page.screenshot({ path: p }).catch(() => {}); return p; };

// ── checks
async function axeRun(page, R, { forcedColors = false } = {}) {
  const b = new AxeBuilder({ page }).withTags(AXE_TAGS);
  const r = await (forcedColors ? b.disableRules(['color-contrast']) : b).analyze();
  const check = forcedColors ? 'axe-forced-colors' : 'axe';
  for (const v of r.violations) rec({ ...R, check, rule: v.id, impact: v.impact, rgaa: 'auto', wcag: v.tags.filter((t) => /^wcag\d{3,}$/.test(t)).join(' '), pass: false, nodes: v.nodes.length,
    selector: v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | '), detail: `${v.help} — ${v.nodes[0]?.failureSummary?.split('\n').slice(0, 2).join(' ').slice(0, 220) || ''}` });
  if (!r.violations.length) rec({ ...R, check, rgaa: 'auto', pass: true, detail: '' });
}

async function structural(page, R) {
  const s = await page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const name = (e) => (e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ') || e.textContent || e.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
    const hn = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')].filter((h) => vis(h) || h.classList.contains('sr-only'));
    const hs = hn.map((h) => Number(h.getAttribute('aria-level') || h.tagName.slice(1)));
    const skips = []; for (let i = 1; i < hs.length; i += 1) if (hs[i] > hs[i - 1] + 1) skips.push(`h${hs[i - 1]}→h${hs[i]} « ${(hn[i].textContent || '').trim().slice(0, 40)} »`);
    const firstLevel = hs[0] ?? 0;
    const mains = [...document.querySelectorAll('main, [role="main"]')].length;
    const banner = [...document.querySelectorAll('header, [role="banner"]')].filter((h) => !h.closest('article, aside, main, nav, section')).length;
    const contentinfo = [...document.querySelectorAll('footer, [role="contentinfo"]')].filter((h) => !h.closest('article, aside, main, nav, section')).length;
    const navs = document.querySelectorAll('nav, [role="navigation"]').length;
    const fields = [...document.querySelectorAll('input:not([type="hidden"]), select, textarea')].filter(vis).filter((f) => !f.closest('[aria-hidden="true"]') && f.getAttribute('tabindex') !== '-1');
    const labelOf = (f) => { const id = f.id; const lab = (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) || f.closest('label'); return lab && lab.textContent.trim(); };
    const unnamed = fields.filter((f) => !labelOf(f) && !f.getAttribute('aria-label') && !(f.getAttribute('aria-labelledby') || '').split(/\s+/).some((id) => document.getElementById(id)?.textContent.trim()) && !f.getAttribute('title'))
      .map((f) => `${f.tagName.toLowerCase()}[${f.type || ''}]#${f.id || f.name || ''}`);
    const placeholderOnly = fields.filter((f) => !labelOf(f) && !f.getAttribute('aria-labelledby') && f.getAttribute('placeholder') && (!f.getAttribute('aria-label') || f.getAttribute('aria-label') === f.getAttribute('placeholder')) && f.type !== 'search')
      .map((f) => `${f.tagName.toLowerCase()}#${f.id || f.name || ''}`);
    // images (RGAA 1.1 / 1.2): <img> without alt, alt-less role=img, decorative image that still exposes a title / aria-label
    const imgs = [...document.querySelectorAll('img')].filter(vis);
    const noAlt = imgs.filter((i) => !i.hasAttribute('alt') && i.getAttribute('role') !== 'presentation' && i.getAttribute('aria-hidden') !== 'true' && !i.getAttribute('aria-label')).map((i) => (i.getAttribute('src') || '').slice(-50));
    const decoLeak = imgs.filter((i) => i.getAttribute('alt') === '' && (i.getAttribute('title') || i.getAttribute('aria-label'))).map((i) => (i.getAttribute('src') || '').slice(-50));
    const svgImg = [...document.querySelectorAll('svg[role="img"], [role="img"]:not(svg):not(img)')].filter(vis).filter((e) => !name(e) && !e.querySelector('title')).map((e) => `${e.tagName}.${String(e.className?.baseVal ?? e.className).slice(0, 40)}`);
    // link purpose (RGAA 6.1 / 6.2): a link with no name; the same generic text leading to different places with no context in its name
    const GENERIC = /^(ici|cliquez ici|en savoir plus|lire la suite|voir|voir plus|plus|détails|here|click here|read more|more|learn more|details|mehr|weiter|hier|devamı|daha fazla|buraya|детальніше|тут|більше|المزيد|هنا|اقرأ المزيد)$/i;
    const links = [...document.querySelectorAll('a[href]')].filter(vis).filter((a) => !a.closest('[aria-hidden="true"]'));
    const nameless = links.filter((a) => !name(a) && !a.querySelector('img[alt]:not([alt=""])')).map((a) => a.getAttribute('href'));
    const gen = {}; for (const a of links) { const n = name(a); if (GENERIC.test(n)) (gen[n.toLowerCase()] ??= new Set()).add(a.getAttribute('href')); }
    const ambiguous = Object.entries(gen).filter(([, h]) => h.size > 1).map(([n, h]) => `« ${n} » → ${h.size} destinations`);
    const posTab = [...document.querySelectorAll('[tabindex]')].filter((e) => Number(e.getAttribute('tabindex')) > 0).length;
    const iframes = [...document.querySelectorAll('iframe')].filter((f) => !f.getAttribute('title')).length;
    const mainEl = document.querySelector('main, [role="main"]');
    const beforeMain = mainEl ? [...document.querySelectorAll('nav, header, aside, [role="navigation"]')].filter((x) => !mainEl.contains(x) && (x.compareDocumentPosition(mainEl) & Node.DOCUMENT_POSITION_FOLLOWING)).length : 0;
    const h1 = (hn.find((h) => h.tagName === 'H1')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    return { h1text: h1, lang: document.documentElement.lang, dir: document.documentElement.dir, title: document.title.trim(), h1: hs.filter((x) => x === 1).length, firstLevel, skips, mains, banner, contentinfo, navs,
      unnamed, placeholderOnly, noAlt, decoLeak, svgImg, nameless, ambiguous, posTab, iframes, beforeMain, path: location.pathname };
  });
  rec({ ...R, check: 'title-present', rgaa: '8.5', wcag: '2.4.2', pass: s.title.length > 0, detail: s.title, h1: s.h1text });
  rec({ ...R, check: 'title-meaningful', rgaa: '8.6', wcag: '2.4.2', pass: R.url === '/' || (!DEFAULT_TITLE.test(s.title) && s.title.length > 12), detail: s.title });
  R.title = s.title;
  rec({ ...R, check: 'lang-dir', rgaa: '8.3/8.4', wcag: '3.1.1', pass: s.lang === R.lang && s.dir === (R.lang === 'ar' ? 'rtl' : 'ltr'), detail: `${s.lang}/${s.dir}` });
  rec({ ...R, check: 'one-h1', rgaa: '9.1', wcag: '1.3.1', pass: s.h1 === 1, detail: `${s.h1} h1` });
  rec({ ...R, check: 'heading-levels', rgaa: '9.1', wcag: '1.3.1', pass: s.skips.length === 0, detail: s.skips.join(' ') });
  // the public layout has header, navigation and footer zones; the /pro and /admin layouts (and their sign-in / 404 pages) have a main zone and, when
  // signed in, a side navigation — only the zones a page HAS must be identified (RGAA 12.6)
  const publicLayout = !/^\/(admin|pro)(\/|$)/.test(s.path);
  rec({ ...R, check: 'landmarks', rgaa: '12.6', wcag: '1.3.1', pass: s.mains === 1 && (publicLayout ? s.banner >= 1 && s.contentinfo >= 1 && s.navs >= 1 : true), detail: `main ${s.mains}, banner ${s.banner}, contentinfo ${s.contentinfo}, nav ${s.navs}` });
  rec({ ...R, check: 'images-alt', rgaa: '1.1/1.2', wcag: '1.1.1', pass: !s.noAlt.length && !s.decoLeak.length && !s.svgImg.length, detail: [s.noAlt.length && `no alt: ${s.noAlt.slice(0, 3).join(', ')}`, s.decoLeak.length && `decorative with title: ${s.decoLeak.slice(0, 3).join(', ')}`, s.svgImg.length && `role=img without name: ${s.svgImg.slice(0, 3).join(', ')}`].filter(Boolean).join(' ; ') });
  rec({ ...R, check: 'fields-named', rgaa: '11.1/11.2', wcag: '1.3.1 3.3.2', pass: !s.unnamed.length && !s.placeholderOnly.length, detail: `${s.unnamed.length ? `unnamed: ${s.unnamed.slice(0, 4).join(', ')} ` : ''}${s.placeholderOnly.length ? `placeholder as only label: ${s.placeholderOnly.slice(0, 4).join(', ')}` : ''}` });
  rec({ ...R, check: 'link-purpose', rgaa: '6.1/6.2', wcag: '2.4.4', pass: !s.nameless.length && !s.ambiguous.length, detail: `${s.nameless.length ? `no name: ${s.nameless.slice(0, 3).join(', ')} ` : ''}${s.ambiguous.join(' ; ')}` });
  rec({ ...R, check: 'no-positive-tabindex', rgaa: '12.8', wcag: '2.4.3', pass: s.posTab === 0, detail: `${s.posTab}` });
  rec({ ...R, check: 'iframe-title', rgaa: '2.1', wcag: '4.1.2', pass: s.iframes === 0, detail: `${s.iframes}` });
  return s;
}

async function keyboard(page, R, beforeMain) {
  await page.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); document.querySelectorAll('[data-sweep-reached]').forEach((e) => e.removeAttribute('data-sweep-reached')); });
  await page.keyboard.press('Tab');
  const skip = await page.evaluate(() => { const a = document.activeElement; return a && a.tagName === 'A' && /^#/.test(a.getAttribute('href') || '') && document.getElementById((a.getAttribute('href') || '').slice(1)) ? a.getAttribute('href') : null; });
  rec({ ...R, check: 'skip-link-first', rgaa: '12.7', wcag: '2.4.1', pass: !!skip || !beforeMain, detail: skip || (beforeMain ? `first stop is not a skip link (${beforeMain} navigation block(s) before main)` : 'NA: no repeated block before the content') });
  if (skip) {
    const vis = await page.evaluate(() => { const a = document.activeElement; const b = a.getBoundingClientRect(); return b.width > 2 && b.height > 2 && b.bottom > 0 && b.top < innerHeight; });
    rec({ ...R, check: 'skip-link-visible-on-focus', rgaa: '12.7', wcag: '2.4.7', pass: vis, detail: '' });
    await page.keyboard.press('Enter'); await page.waitForTimeout(150);
    const ok = await page.evaluate((h) => { const t = document.getElementById(h.slice(1)); const a = document.activeElement; return !!t && (a === t || t.contains(a) || !!a?.closest('main')); }, skip);
    rec({ ...R, check: 'skip-link-moves-focus', rgaa: '12.7', wcag: '2.4.1', pass: ok, detail: '' });
  }
  // restart the sequential focus navigation from the top of the document: blur() keeps Chrome's starting point where the focus was (in main after the
  // skip link), so a temporary unfocusable-by-Tab anchor at the very start of <body> is focused, then the walk begins
  await page.evaluate(() => { const s = document.createElement('span'); s.id = 'sweep-start'; s.tabIndex = -1; document.body.prepend(s); s.focus(); window.scrollTo(0, 0); });
  // candidates: every visible, enabled, focusable element (one per radio group)
  const total = await page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('[inert], [aria-hidden="true"], details:not([open]) > :not(summary)'); };
    const seenRadio = new Set();
    const c = [...document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]')]
      .filter((e) => !e.disabled && e.getAttribute('tabindex') !== '-1' && vis(e))
      .filter((e) => { if (e.type !== 'radio' || !e.name) return true; const k = `${e.form?.id || ''}|${e.name}`; if (seenRadio.has(k)) return false;
        // Tab enters a radio group once, on its checked radio (or the first one): that radio stands for the group
        const group = [...document.querySelectorAll(`input[type="radio"][name="${CSS.escape(e.name)}"]`)].filter((r) => r.form === e.form);
        if (group.some((r) => r.checked) && !e.checked) return false; seenRadio.add(k); return true; });
    c.forEach((e, i) => e.setAttribute('data-sweep-cand', String(i)));
    return c.length;
  });
  const max = Math.min(260, total + 25);
  const invisible = []; const seq = []; let trap = null; let first = null; let wrapped = false;
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press('Tab');
    const f = await page.evaluate(() => { const a = document.activeElement; if (!a || a === document.body) return null; const s = getComputedStyle(a);
      a.setAttribute('data-sweep-reached', '1'); const cand = a.closest('[data-sweep-cand]'); if (cand) cand.setAttribute('data-sweep-reached', '1');
      const pickerFocus = /^(date|time|datetime-local|month|week)$/.test(a.type || '') && !a.matches(':focus');
      const visible = pickerFocus || (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
      const r = a.getBoundingClientRect(); const id = `${a.tagName}#${a.id}.${(a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 30)}@${Math.round(r.top + scrollY)}:${Math.round(r.left)}`;
      const label = `${a.tagName.toLowerCase()}${a.id ? `#${a.id}` : ''} « ${(a.getAttribute('aria-label') || a.textContent || a.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim().slice(0, 40)} »`;
      return { visible, id, label, segmented: /^(date|time|datetime-local|month|week)$/.test(a.type || ''), offscreen: r.width < 2 || r.height < 2 }; });
    if (!f) { if (seq.length) { wrapped = true; break; } continue; }
    if (first === null) first = f.id; else if (f.id === first && seq.length > 2) { wrapped = true; break; }
    if (!f.visible && !f.offscreen) invisible.push(f.label);
    seq.push(f.id);
    const need = f.segmented ? 7 : 4;
    if (seq.length >= need && seq.slice(-need).every((x) => x === seq[seq.length - 1])) { trap = f.label; break; }
  }
  const unreached = await page.evaluate(() => [...document.querySelectorAll('[data-sweep-cand]:not([data-sweep-reached])')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; })
    .map((e) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''} « ${(e.getAttribute('aria-label') || e.textContent || e.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim().slice(0, 40)} »`));
  rec({ ...R, check: 'keyboard-focus-visible', rgaa: '10.7', wcag: '2.4.7', pass: invisible.length === 0, selector: [...new Set(invisible)].slice(0, 6).join(' | '), detail: `${new Set(invisible).size} element(s) without a visible focus indicator` });
  rec({ ...R, check: 'keyboard-no-trap', rgaa: '12.9', wcag: '2.1.2', pass: !trap, detail: trap || `${new Set(seq).size} distinct stops` });
  // only judged when the walk went round the whole page (wrapped) — otherwise the cap was hit and the remainder is reported as « not walked »
  await page.evaluate(() => document.getElementById('sweep-start')?.remove());
  rec({ ...R, check: 'keyboard-reaches-all', rgaa: '12.8', wcag: '2.1.1', pass: !wrapped ? total <= max : unreached.length === 0, selector: unreached.slice(0, 6).join(' | '),
    detail: wrapped ? `${total} interactive, ${unreached.length} never reached by Tab` : `walk capped at ${max} stops (${total} interactive)` });
  await page.keyboard.press('Escape');
}

async function layout(page, R, full) {
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const culprits = () => page.evaluate(() => { const vw = document.documentElement.clientWidth;
    return [...document.querySelectorAll('body *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > vw + 1 || b.left < -1) && ![...e.children].some((c) => { const cb = c.getBoundingClientRect(); return cb.right > vw + 1 || cb.left < -1; }); })
      .filter((e) => !e.closest('[class*="overflow-x-auto"], [class*="overflow-auto"], .sr-only')).slice(0, 3).map((e) => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(' ').slice(0, 4).join('.')} « ${(e.textContent || '').trim().slice(0, 30)} »`).join(' | '); });
  const at = async (w, h, check, rgaa, wcag, css) => {
    await page.setViewportSize({ width: w, height: h }); const st = css ? await page.addStyleTag({ content: css }) : null; await page.waitForTimeout(250);
    const o = await over(); const extra = o > 1 ? await culprits(page) : '';
    const s = o > 1 ? await shot(page, `${R.lang}-${R.url}-${check}`) : '';
    rec({ ...R, check, rgaa, wcag, pass: o <= 1, selector: extra, shot: s || undefined, detail: `${o}px sideways scroll` });
    if (st) await st.evaluate((n) => n.remove());
  };
  await at(320, 800, 'reflow-320', '10.11', '1.4.10');
  await at(320, 800, 'text-spacing-320', '10.12', '1.4.12', SPACING);
  if (full) {
    await page.setViewportSize({ width: 640, height: 450 }); await page.waitForTimeout(250);
    const z = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      clipped: [...document.querySelectorAll('p, li, label, button, a, h1, h2, h3, td, th, dd, span')].filter((e) => { const cs = getComputedStyle(e);
        const b = e.getBoundingClientRect(); if (b.width <= 2 || b.height <= 2 || (cs.clip && cs.clip !== 'auto') || (cs.position === 'absolute' && cs.clipPath !== 'none')) return false;
        return e.children.length === 0 && e.textContent.trim().length > 3 && /(hidden|clip)/.test(cs.overflowX + cs.overflow) && cs.textOverflow !== 'ellipsis' && e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0; })
        .slice(0, 5).map((e) => e.textContent.trim().slice(0, 30)) }));
    rec({ ...R, check: 'zoom-200', rgaa: '10.4', wcag: '1.4.4', pass: z.over <= 1 && z.clipped.length === 0, detail: `${z.over}px; clipped: ${z.clipped.join(' | ')}` });
    await at(1280, 900, 'text-spacing-1280', '10.12', '1.4.12', SPACING);
  }
  await page.setViewportSize({ width: 1280, height: 900 }); await page.waitForTimeout(150);
}

async function motion(page, R) {
  const r = await page.evaluate(() => {
    const inf = document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming?.().iterations === Infinity);
    const secs = (v) => Math.max(0, ...String(v).split(',').map((x) => (x.trim().endsWith('ms') ? parseFloat(x) / 1000 : parseFloat(x) || 0)));
    const long = [...document.querySelectorAll('body *')].filter((e) => { const cs = getComputedStyle(e); return secs(cs.animationDuration) > 0.2 && cs.animationName !== 'none' && cs.animationPlayState === 'running'; }).length;
    return { inf: inf.length, targets: inf.slice(0, 3).map((a) => String(a.effect?.target?.className?.baseVal ?? a.effect?.target?.className ?? '').slice(0, 40)), long, smooth: getComputedStyle(document.documentElement).scrollBehavior === 'smooth' };
  });
  rec({ ...R, check: 'reduced-motion', rgaa: '13.8', wcag: '2.3.3 2.2.2', pass: !r.inf && !r.long && !r.smooth, selector: r.targets.join(' | '), detail: `${r.inf} infinite, ${r.long} > 0.2 s, smooth scroll ${r.smooth}` });
}

async function forcedColors(page, R) {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' }); await page.waitForTimeout(150);
  const bad = await page.evaluate(() => {
    const visible = (e) => { const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return b.width > 0 && b.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; };
    const textOf = (e) => [...e.childNodes].map((n) => (n.nodeType === 3 ? n.textContent : n.nodeType === 1 && !n.matches('svg, .sr-only, [aria-hidden="true"]') ? n.textContent : '')).join('').trim();
    const out = [];
    for (const c of document.querySelectorAll('button, a[href], [role="button"]')) {
      if (!visible(c) || textOf(c)) continue;
      const svgs = [...c.querySelectorAll('svg')].filter(visible); if (!svgs.length) continue;
      const color = getComputedStyle(c).color;
      const ok = svgs.some((s) => [s, ...s.querySelectorAll('path, circle, rect, line, polyline, polygon, ellipse')].some((p) => { const cs = getComputedStyle(p); return (cs.stroke !== 'none' && cs.stroke === color && parseFloat(cs.strokeWidth) > 0) || (cs.fill !== 'none' && cs.fill === color); }));
      if (!ok) out.push(`${c.tagName.toLowerCase()} « ${c.getAttribute('aria-label') || c.getAttribute('title') || ''} »`);
    }
    return out;
  });
  rec({ ...R, check: 'forced-colors-icons', rgaa: '3.2/10.x', wcag: '1.4.11', pass: !bad.length, selector: bad.slice(0, 5).join(' | '), detail: `${bad.length} icon-only control(s) not in the forced text colour` });
  await page.emulateMedia({ forcedColors: 'none', reducedMotion: 'reduce' });
}

/** a visible result count / status text must sit in a live region (RGAA 7.5): checked on the pages that show one */
async function statusMessages(page, R) {
  const r = await page.evaluate(() => {
    if (!/^\/(recherche|aides|demarches|structures|dispositifs|ressources|actualites|bonnes-pratiques|outils|academie|evenements|glossaire|questions-frequentes|temoignages|histoires|offres-emploi|admin\/[a-z-]+|pro\/(dossiers|orientations|annuaire|ressources|selections|taches))\/?$/.test(location.pathname)) return [];
    // a count that answers a search / filter (« 12 résultats », « 3 aides trouvées », « 2 fiche(s) affichée(s) »), not a static figure (« 1 aide vérifiée »)
    const RX = /^\s*\d+\s+\S*\s*(résultats?|trouvée?s?|trouvés?|affichée?s?(\(s\))?|affiché\(e\)\(s\))/i;
    const leaves = [...document.querySelectorAll('main p, main span, main div, main h2, main output')].filter((e) => e.children.length === 0 && RX.test(e.textContent || '') && e.getBoundingClientRect().height > 0);
    const norm = (x) => String(x || '').replace(/\s+/g, ' ').trim();
    const regions = [...document.querySelectorAll('[role="status"], [aria-live]:not([aria-live="off"]), output, [role="alert"], [role="log"]')].map((e) => norm(e.textContent));
    return leaves.map((e) => ({ text: norm(e.textContent).slice(0, 50), live: !!e.closest('[role="status"], [aria-live]:not([aria-live="off"]), output, [role="alert"], [role="log"]') || regions.some((r) => r.includes(norm(e.textContent))) }));
  });
  if (!r.length) return;
  const notLive = r.filter((x) => !x.live);
  rec({ ...R, check: 'status-message-live', rgaa: '7.5', wcag: '4.1.3', pass: !notLive.length, detail: notLive.length ? notLive.slice(0, 3).map((x) => x.text).join(' | ') : `${r.length} in a live region` });
}

test.describe.configure({ mode: 'serial' });
test.afterAll(() => { if (process.env.SWEEP_OUT) fs.writeFileSync(process.env.SWEEP_OUT, JSON.stringify({ base: 'LAB 127.0.0.1 (synthetic)', ranAt: new Date().toISOString(), langs: LANGS, full: [...FULL], routes: ROUTES, rows }, null, 1)); });

const ORDER = ['Public', 'Institution', 'Citizen', 'Pro-anon', 'Pro', 'Admin-anon', 'Admin'];
for (const lang of LANGS) {
  test(`sweep — ${lang}`, async ({ browser, request }) => {
    test.setTimeout(6 * 3600 * 1000);
    const full = FULL.has(lang);
    const audited = new Map();   // final path → route already audited in this language
    for (const surface of ORDER) {
      const list = ROUTES.filter((r) => r.surface === surface); if (!list.length) continue;
      const ctx = await contextFor(browser, request, surface, lang);
      for (const route of list) {
        const page = await ctx.newPage(); const errors = [];
        page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 120)));
        const R = { lang, surface, route: route.path, url: route.url };
        try {
          const resp = await open(page, route.url);
          if (surface === 'Institution') {
            await axeRun(page, { ...R, route: '/institution (connexion)' }); await structural(page, { ...R, route: '/institution (connexion)' });
            rec({ ...R, check: 'institution-signed-in', rgaa: '-', pass: await institutionSignIn(page), detail: '' }); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {}); await page.waitForTimeout(400);
          }
          const landed = new URL(page.url()).pathname + new URL(page.url()).search;
          R.landed = new URL(page.url()).pathname;
          rec({ ...R, check: 'reachable', rgaa: '-', pass: !!resp && resp.status() < 500, detail: `${resp?.status()} → ${landed}` });
          const key = R.landed;
          // a route that lands on a page already audited in this language (a redirect, or an alias of the same URL) is recorded, not audited twice
          if (audited.has(key)) { rec({ ...R, check: 'redirect', rgaa: '-', pass: true, detail: `redirects to ${landed}, audited as ${audited.get(key)}` }); await page.close(); continue; }
          audited.set(key, route.path);
          await axeRun(page, R);
          const s = await structural(page, R);
          await motion(page, R);
          if (lang === 'fr') await statusMessages(page, R);
          if (full) { await keyboard(page, R, s.beforeMain); await forcedColors(page, R); }
          await layout(page, R, full);
          rec({ ...R, check: 'no-page-error', rgaa: '-', pass: errors.length === 0, detail: errors.join(' | ') });
        } catch (e) {
          rec({ ...R, check: 'sweep-ran', rgaa: '-', pass: false, detail: String(e.message).split('\n')[0].slice(0, 200) });
        }
        await page.close();
      }
      await ctx.close();
    }
    // titles distinct within the language (8.6): the same title on two different pages (404 / not-found states excepted)
    // two addresses showing the SAME content (same h1: a not-found state, an alias, a closed-feature screen) may share a title; different content may not
    const titles = new Map(); const heads = new Map();
    for (const r of rows.filter((x) => x.lang === lang && x.check === 'title-present' && x.pass)) {
      titles.set(r.detail, [...new Set([...(titles.get(r.detail) || []), r.landed || r.url])]); heads.set(r.detail, new Set([...(heads.get(r.detail) || []), r.h1 || '']));
    }
    for (const [t, urls] of titles) if (urls.length > 1 && heads.get(t).size > 1) rec({ lang, surface: '-', route: urls.join(' + '), url: urls[0], check: 'title-distinct', rgaa: '8.6', wcag: '2.4.2', pass: false, detail: t });
  });
}

const FORMS = [   // empty submission (only forms with a required field: validation blocks them, nothing is sent)
  ['anon', '/auth/login'], ['anon', '/auth/signup'], ['anon', '/auth/forgot'], ['anon', '/contact'], ['anon', '/demande-aide'], ['anon', '/signaler-un-contenu'], ['anon', '/proposer-une-structure'],
  ['anon', '/pro/login'], ['anon', '/pro/register'], ['anon', '/pro/forgot-password'], ['anon', '/admin/login'], ['anon', '/institution'], ['anon', '/institution/mot-de-passe-oublie'],
  ['Citizen', '/compte/profil'],
];
test('forms — empty submission: errors announced and tied to their field (fr)', async ({ browser, request }) => {
  test.skip(!LANGS.includes('fr') || !!process.env.SWEEP_ONLY);
  test.setTimeout(20 * 60 * 1000);
  for (const [surface, url] of FORMS) {
    const ctx = await contextFor(browser, request, surface, 'fr'); const page = await ctx.newPage();
    const R = { lang: 'fr', surface, route: url, url };
    try {
      await open(page, url);
      const forms = page.locator('main form:has([required], [aria-required="true"])');
      if (!(await forms.count())) { rec({ ...R, check: 'form-errors', rgaa: '11.10', wcag: '3.3.1', pass: true, detail: 'NA: no form with a required field' }); await ctx.close(); continue; }
      const form = forms.first();
      const fields = form.locator('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea');
      for (let i = 0; i < await fields.count(); i += 1) { const f = fields.nth(i); if (await f.isVisible() && await f.isEditable()) await f.fill(''); }
      await form.locator('button[type="submit"], button:not([type])').last().click();
      await page.waitForTimeout(800);
      const r = await form.evaluate((f) => {
        const invalid = [...f.querySelectorAll('[aria-invalid="true"]')];
        const nativeInvalid = [...f.querySelectorAll('input, textarea, select')].filter((x) => x.willValidate && !x.checkValidity());
        const described = invalid.filter((x) => (x.getAttribute('aria-describedby') || x.getAttribute('aria-errormessage') || '').split(/\s+/).some((id) => id && document.getElementById(id)?.textContent.trim()));
        const live = [...document.querySelectorAll('[role="alert"], [aria-live="assertive"], [aria-live="polite"]')].filter((x) => x.textContent.trim()).map((x) => x.textContent.trim().slice(0, 60));
        const a = document.activeElement;
        return { invalid: invalid.length, described: described.length, native: nativeInvalid.length, live: live.length, focusInForm: !!(a && f.contains(a)) };
      });
      const ok = (r.invalid > 0 && r.described === r.invalid) || r.native > 0 || (r.live > 0 && r.focusInForm);
      rec({ ...R, check: 'form-errors', rgaa: '11.10/11.11', wcag: '3.3.1 3.3.3', pass: ok, detail: JSON.stringify(r) });
    } catch (e) { rec({ ...R, check: 'form-errors', rgaa: '11.10', wcag: '3.3.1', pass: false, detail: String(e.message).split('\n')[0].slice(0, 200) }); }
    await ctx.close();
  }
});

test('summary', async () => {
  const fail = rows.filter((r) => !r.pass);
  const by = {}; for (const r of rows) { by[r.check] ??= { pass: 0, fail: 0 }; by[r.check][r.pass ? 'pass' : 'fail'] += 1; }
  console.log(`RGAA_SWEEP ${JSON.stringify({ total: rows.length, findings: fail.length, byCheck: by })}`);
});
