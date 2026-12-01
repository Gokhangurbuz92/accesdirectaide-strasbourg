/**
 * R11 UX / accessibility review in real Chromium — every R11 screen and the main existing ones of the seven surfaces (e2e-r11/screens.mjs), on the BUILT
 * app + REAL API of a disposable synthetic LAB (e2e-r47/journeys/serve.mjs, capability enforcement OFF so every R11 surface is reachable; seeded by
 * scripts/lab/seed-cdgg-conseil.mjs, e2e-r47/quality/seed.mjs and scripts/lab/r11-ux-seed.mjs; sessions from e2e-r47/quality/mint.mjs).
 *
 * Per screen, five passes:
 *   fr-desktop  1280×800, French: axe (WCAG 2.0/2.1/2.2 A + AA tags), console errors, raw i18n keys, junk values, keyboard walk (25 Tab stops: each stop
 *               has a visible focus indicator, focus never stays stuck on one element, a skip link is the first stop), one h1
 *   fr-320      320×640 (WCAG 1.4.10 reflow): no horizontal page scroll, no element pushed off-screen; axe again (mobile navigation)
 *   zoom-200    640×400 CSS px (= 1280×800 at 200 % browser zoom, WCAG 1.4.4): no horizontal scroll
 *   ar-rtl      Arabic at 1280: html lang="ar" dir="rtl", no horizontal scroll, no raw key, axe
 *   de-320      German (a long-translation language) at 320: no horizontal scroll, no element off-screen, no raw key, untranslated visible French text
 * Case detail: every tab is opened by keyboard (Arrow / Enter) and checked by axe.
 * Each pass writes one JSON line to R11UX_OUT/results.jsonl; the test FAILS on: axe serious/critical violations, console errors, overflow, a missing
 * RTL direction, raw keys, a keyboard stop with no focus indicator — unless R11UX_REPORT_ONLY=1 (baseline recording).
 * R11UX_SHOTS=<dir> also captures the D3 §37.3 screenshots (desktop 1440 + mobile 390, plus Arabic RTL and FALC variants).
 * Automated axe checks are NOT an RGAA audit: they find a subset of the WCAG failures (no judgement of alternative texts, reading order, meaning).
 * Env: R11UX_BASE (default http://127.0.0.1:4175), R11UX_TOKENS (file, mint.mjs), R11UX_SEED (file, r11-ux-seed.mjs --out), R11UX_OUT, R11UX_ONLY (regexp).
 */
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';
import { screens } from './screens.mjs';

const BASE = process.env.R11UX_BASE || 'http://127.0.0.1:4175';
if (/:3000\b/.test(BASE)) throw new Error('port 3000 is the owner LAB');
const TOKENS = JSON.parse(fs.readFileSync(String(process.env.R11UX_TOKENS), 'utf8'));
const SEED = process.env.R11UX_SEED ? JSON.parse(fs.readFileSync(process.env.R11UX_SEED, 'utf8')) : {};
const OUT = process.env.R11UX_OUT || 'test-results/r11-ux';
const SHOTS = process.env.R11UX_SHOTS || '';
const REPORT_ONLY = process.env.R11UX_REPORT_ONLY === '1';
const ONLY = process.env.R11UX_ONLY ? new RegExp(process.env.R11UX_ONLY) : null;
fs.mkdirSync(OUT, { recursive: true });
const write = (/** @type {any} */ row) => fs.appendFileSync(path.join(OUT, 'results.jsonl'), `${JSON.stringify(row)}\n`);
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

let visitor = 0;
/** a browser context carrying the role's session, the interface language and (optionally) FALC */
async function open(/** @type {import('@playwright/test').Browser} */ browser, /** @type {string} */ role, /** @type {{ lang: string, width: number, height: number, falc?: boolean, own?: boolean, failApi?: boolean }} */ o) {
  visitor += 1;
  // one member per visit (the per-member read limits are sized for a person, not for a review opening hundreds of pages): the screens showing the
  // synthetic professional's OWN caseload (own: true) keep that professional; every other professional screen rotates over the pilot's members
  const proTok = o.own || !TOKENS.pros?.length ? TOKENS.pro : TOKENS.pros[visitor % TOKENS.pros.length];
  const admTok = TOKENS.structureAdmins?.length ? TOKENS.structureAdmins[visitor % TOKENS.structureAdmins.length] : TOKENS.structureAdmin;
  const context = await browser.newContext({ viewport: { width: o.width, height: o.height }, locale: 'fr-FR', timezoneId: 'Europe/Paris', reducedMotion: 'reduce',
    extraHTTPHeaders: { 'X-Forwarded-For': `192.0.2.${(visitor % 250) + 1}` } });
  await context.addInitScript(([lang, r, t, falc]) => {
    try {
      localStorage.setItem('ada_lang', lang); localStorage.setItem('ada_onboarding_done', '1');
      localStorage.setItem('ada_cookie_consent', JSON.stringify({ necessary: true, analytics: false, date: new Date().toISOString() }));
      if (falc) localStorage.setItem('falc-mode', 'true');
      if (r === 'admin') sessionStorage.setItem('access_token', t.admin);
      if (r === 'pro') localStorage.setItem('pro_token', t.pro);
      if (r === 'structureAdmin') localStorage.setItem('pro_token', t.structureAdmin);
      if (r === 'institution') sessionStorage.setItem('institution_token', t.institution);
    } catch { /* storage refused */ }
  }, [o.lang, role, { admin: TOKENS.admin, pro: proTok, structureAdmin: admTok, institution: TOKENS.institution }, !!o.falc]);
  if (role === 'citizen') await context.addCookies([{ name: 'ada_user_session', value: encodeURIComponent(TOKENS.citizen), url: BASE, httpOnly: true, sameSite: 'Lax' }]);
  const page = await context.newPage();
  const consoleErrors = []; const fiveXX = []; const api4xx = [];
  // degraded state: every data call of the product API answers 503 (the session, CSRF and capability probes stay real)
  if (o.failApi) await page.route(/\/api\//, (route) => (/\/api\/(auth|user\/me|me\b|csrf|capabilit|features|flags|status|health|i18n|session)/.test(route.request().url())
    ? route.continue() : route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'SERVICE_UNAVAILABLE', message: 'Service momentanément indisponible.' }) })));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on('response', (r) => { if (!r.url().startsWith(BASE)) return; const p = new URL(r.url()).pathname; if (r.status() >= 500 && !o.failApi) fiveXX.push(`${r.status()} ${p}`); else if (r.status() >= 400 && r.status() < 500) api4xx.push(`${r.status()} ${r.request().method()} ${p}`); });
  return { context, page, consoleErrors, fiveXX, api4xx };
}

async function settle(/** @type {import('@playwright/test').Page} */ page) {
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"], .animate-pulse, .animate-spin'), null, { timeout: 5000 }).catch(() => {});
}
/** open the page; when the per-member read limit answered 429 (the review opens the same professional's caseload many times a minute — a person never
 * does), wait for the limit window and load it again, so the rendered state measured is the page's, not the limiter's */
async function load(/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ url) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let limited = false; const on = (/** @type {any} */ r) => { if (r.status() === 429) limited = true; };
    page.on('response', on);
    await page.goto(url, { waitUntil: 'load' }).catch(() => {}); await settle(page);
    page.off('response', on);
    if (!limited) return attempt;
    await page.waitForTimeout(62000);
  }
  return 3;
}

/** measured inside the page: overflow, off-screen elements, raw keys, junk values, h1, visible texts */
function measure() {
  const vw = document.documentElement.clientWidth;
  const visible = (/** @type {Element} */ el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const srOnly = (/** @type {Element} */ el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width <= 2 || r.height <= 2 || s.clipPath.includes('inset(50%)') || s.clip.startsWith('rect(0'); };
  const KEY = /^([a-z][a-zA-Z]*:)?[a-z][a-zA-Z0-9]*(?:[._][a-zA-Z0-9]+){1,}$/;
  const texts = []; const rawKeys = []; const junk = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement; if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName) || !visible(el)) continue;
    const s = String(n.nodeValue || '').replace(/\s+/g, ' ').trim(); if (!s) continue;
    const frPart = !!el.closest('[lang^="fr"]:not(html)');
    texts.push({ s, frPart });
    if (KEY.test(s) && /[_:]|\..*\./.test(s) && !/\.(fr|com|org|test|gouv|eu)$|@/.test(s)) rawKeys.push(s);
    if (/\b(undefined|NaN|\[object Object\]|Invalid Date)\b/.test(s)) junk.push(s.slice(0, 80));
  }
  for (const el of document.querySelectorAll('[aria-label],[placeholder],[title]')) for (const a of ['aria-label', 'placeholder', 'title']) {
    const v = (el.getAttribute(a) || '').trim(); if (v && KEY.test(v) && /[_:]|\..*\./.test(v) && !/\.(fr|com|org|test|gouv|eu)$|@/.test(v)) rawKeys.push(`${a}=${v}`);
  }
  const offscreen = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (offscreen.length >= 6) break;
    if (!visible(el) || srOnly(el)) continue;
    const r = el.getBoundingClientRect(); if (r.right <= vw + 1 && r.left >= -1) continue;
    let clipped = false; for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const ox = getComputedStyle(p).overflowX; if (ox !== 'visible') { const pr = p.getBoundingClientRect(); if (pr.right <= vw + 1 && pr.left >= -1) { clipped = true; break; } } }
    if (clipped) continue;
    if ([...el.children].some((ch) => { const cr = ch.getBoundingClientRect(); return visible(ch) && (cr.right > vw + 1 || cr.left < -1); })) continue;
    offscreen.push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${String(el.className || '').toString().split(' ').slice(0, 4).join('.')} [${Math.round(r.left)}..${Math.round(r.right)}] «${(el.textContent || '').trim().slice(0, 40)}»`);
  }
  const sw = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  return { finalPath: location.pathname, htmlLang: document.documentElement.lang, dir: document.documentElement.dir || 'ltr', h1: [...document.querySelectorAll('h1')].filter((h) => visible(h) || srOnly(h)).length,
    overflow: sw > vw + 1, scrollWidth: sw, viewport: vw, offscreen, rawKeys: [...new Set(rawKeys)], junk: [...new Set(junk)], texts,
    notFound: !!document.querySelector('[data-testid="page-not-found"]'), mainText: (document.querySelector('main') || document.body).textContent.trim().length };
}

async function axe(/** @type {import('@playwright/test').Page} */ page) {
  try {
    const r = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, targets: v.nodes.slice(0, 4).map((n) => String(n.target).slice(0, 120)) }));
  } catch (e) { return [{ id: 'axe-failed', impact: 'critical', nodes: 0, targets: [String(e).slice(0, 120)] }]; }
}

/** keyboard walk: Tab N times from the top; every stop must show a focus indicator; record the first stop (skip link) and a stuck focus */
async function keyboard(/** @type {import('@playwright/test').Page} */ page, stops = 25) {
  await page.evaluate(() => { window.scrollTo(0, 0); /** @type {HTMLElement} */ (document.activeElement)?.blur?.(); });
  const seen = []; const noRing = []; let stuck = 0; let prev = '';
  for (let i = 0; i < stops; i += 1) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      const el = /** @type {HTMLElement | null} */ (document.activeElement); if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (!!s.boxShadow && s.boxShadow !== 'none');
      const label = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} «${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}»`;
      const path = []; for (let p = el; p && p !== document.body; p = p.parentElement) path.push(p.tagName + [...(p.parentElement?.children || [])].indexOf(p));
      return { ring, label, key: path.join('/') };
    }).catch(() => null);
    if (!r) continue;
    if (r.key === prev) stuck += 1; prev = r.key;
    seen.push(r.label);
    if (!r.ring) noRing.push(r.label);
  }
  return { first: seen[0] || null, stops: seen.length, noRing: [...new Set(noRing)], stuck };
}

/** the first disclosure / dialog trigger of the page (mobile menu, filters sheet, …) opened by keyboard: focus moves into the dialog, Escape closes it
 * and focus returns to the trigger. Returns null when the page offers none. */
async function dialogCheck(/** @type {import('@playwright/test').Page} */ page) {
  // a handle, not a locator: a locator on [aria-expanded="false"] would re-resolve to ANOTHER button once this one is expanded
  const trigger = await page.locator('button[aria-haspopup="dialog"]:visible, header button[aria-expanded="false"]:visible, [data-testid="read-aloud-toggle"]:visible').first().elementHandle().catch(() => null);
  if (!trigger) return null;
  const name = ((await trigger.getAttribute('aria-label')) || (await trigger.textContent()) || '').trim().slice(0, 40);
  await trigger.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  const st = await page.evaluate(() => {
    const d = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].find((x) => x.getBoundingClientRect().width > 0);
    const a = document.activeElement;
    return { dialog: !!d, modal: d?.getAttribute('aria-modal') === 'true', named: !!(d && (d.getAttribute('aria-label') || d.getAttribute('aria-labelledby'))), focusInside: !!(d && a && d.contains(a)),
      expanded: null };
  });
  const expanded = await trigger.getAttribute('aria-expanded');
  const problems = [];
  if (st.dialog) {
    if (!st.focusInside) problems.push(`« ${name} »: focus not moved into the dialog`);
    if (!st.named) problems.push(`« ${name} »: dialog without an accessible name`);
    // Tab 15 times: in a modal dialog the focus must stay inside
    if (st.modal) { for (let i = 0; i < 15; i += 1) await page.keyboard.press('Tab');
      const inside = await page.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].find((x) => x.getBoundingClientRect().width > 0); return !!(d && d.contains(document.activeElement)); });
      if (!inside) problems.push(`« ${name} »: focus escapes the modal dialog`); }
  } else if (expanded !== 'true') problems.push(`« ${name} »: aria-expanded not updated`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const back = await page.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"]')].find((x) => x.getBoundingClientRect().width > 0); return { closed: !d, focus: document.activeElement?.tagName || null }; });
  const focusOnTrigger = await trigger.evaluate((el) => el === document.activeElement).catch(() => false);
  if (st.dialog && !back.closed) problems.push(`« ${name} »: Escape does not close the dialog`);
  if (st.dialog && back.closed && !focusOnTrigger) problems.push(`« ${name} »: focus not returned to the trigger (${back.focus})`);
  return { trigger: name, ...st, expanded, closedByEscape: back.closed, focusReturned: focusOnTrigger, problems };
}

const LIST = screens(SEED).filter((s) => !ONLY || ONLY.test(s.id));
test.describe.configure({ mode: 'parallel' });

for (const s of LIST) {
  test(`${s.surface} ${s.id}`, async ({ browser }) => {
    test.setTimeout(240000);
    const problems = [];
    const url = `${BASE}${s.path}`;
    // 1. French desktop: axe, console, keyboard
    let frTexts = new Set();
    {
      const { context, page, consoleErrors, fiveXX, api4xx } = await open(browser, s.role, { own: s.own, lang: 'fr', width: 1280, height: 800 });
      await load(page, url);
      const m = await page.evaluate(measure); frTexts = new Set(m.texts.map((t) => t.s));
      const violations = await axe(page);
      const kb = await keyboard(page);   // before the tab walk: the sequential focus starting point is then the top of the page
      let tabs = null;
      if (s.tabs) {
        tabs = [];
        const tabCount = await page.locator('[role="tab"]').count();
        for (let i = 0; i < tabCount; i += 1) {
          const tab = page.locator('[role="tab"]').nth(i); const name = (await tab.textContent() || '').trim();
          await tab.focus(); await page.keyboard.press('Enter'); await settle(page);
          const selected = await tab.getAttribute('aria-selected');
          const v = await axe(page);
          const panel = await page.evaluate(() => { const p = document.querySelector('[role="tabpanel"]'); return p ? p.textContent.trim().length : -1; });
          tabs.push({ name, selected, panelText: panel, axe: v.filter((x) => x.impact === 'serious' || x.impact === 'critical') });
          if (selected !== 'true') problems.push(`tab ${name}: not selected by keyboard`);
          for (const x of v.filter((y) => y.impact === 'serious' || y.impact === 'critical')) problems.push(`tab ${name}: axe ${x.id}`);
        }
      }
      write({ screen: s.id, surface: s.surface, pass: 'fr-desktop', path: s.path, ...m, texts: undefined, axe: violations, keyboard: kb, consoleErrors, fiveXX, api4xx, tabs });
      for (const v of violations.filter((x) => x.impact === 'serious' || x.impact === 'critical')) problems.push(`fr-desktop axe ${v.id} (${v.nodes}) ${v.targets[0]}`);
      const appErrors = consoleErrors.filter((e) => !/^Failed to load resource: the server responded with a status of 4\d\d/.test(e));
      if (appErrors.length) problems.push(`console: ${appErrors[0]}`);
      const unexpected4xx = api4xx.filter((x) => !(s.role !== 'citizen' && /^401 GET \/api\/auth\/me$/.test(x))   // the layout asks whether a citizen is signed in
        && !(s.role === 'anonymous' && /^401 /.test(x)) && !/^429 /.test(x) && !(s.expect4xx && s.expect4xx.test(x))
        // a member who is not an administrator: the dashboard asks for the team and explains « administrators only » on 403 (handled state)
        && !(s.role === 'pro' && /^403 GET \/api\/pro\/team$/.test(x)));
      if (unexpected4xx.length) problems.push(`api 4xx: ${unexpected4xx.slice(0, 3).join(', ')}`);
      if (fiveXX.length) problems.push(`5xx: ${fiveXX.join(', ')}`);
      if (m.rawKeys.length) problems.push(`raw keys: ${m.rawKeys.slice(0, 3).join(', ')}`);
      if (m.junk.length) problems.push(`junk: ${m.junk[0]}`);
      if (kb.noRing.length) problems.push(`focus not visible: ${kb.noRing.slice(0, 3).join(', ')}`);
      if (kb.stuck > 2) problems.push(`focus stuck (${kb.stuck})`);
      if (kb.first && !/contenu principal/i.test(kb.first)) problems.push(`first Tab stop is not the skip link: ${kb.first}`);
      if (m.h1 !== 1) problems.push(`h1 count ${m.h1}`);
      await context.close();
    }
    // 2. 320 px reflow (French) + axe on the mobile layout
    {
      const { context, page } = await open(browser, s.role, { own: s.own, lang: 'fr', width: 320, height: 640 });
      await load(page, url);
      const m = await page.evaluate(measure); const v = await axe(page);
      const dialog = await dialogCheck(page);
      write({ screen: s.id, surface: s.surface, pass: 'fr-320', path: s.path, ...m, texts: undefined, axe: v, dialog });
      if (dialog && dialog.problems.length) problems.push(...dialog.problems.map((x) => `320 dialog: ${x}`));
      if (m.overflow) problems.push(`320: horizontal scroll ${m.scrollWidth}px; ${m.offscreen.slice(0, 2).join(' ; ')}`);
      for (const x of v.filter((y) => y.impact === 'serious' || y.impact === 'critical')) problems.push(`320 axe ${x.id} ${x.targets[0]}`);
      await context.close();
    }
    // 3. 200 % zoom (1280×800 at 200 % = 640×400 CSS px)
    {
      const { context, page } = await open(browser, s.role, { own: s.own, lang: 'fr', width: 640, height: 400 });
      await load(page, url);
      const m = await page.evaluate(measure);
      write({ screen: s.id, surface: s.surface, pass: 'zoom-200', path: s.path, ...m, texts: undefined });
      if (m.overflow) problems.push(`zoom 200 %: horizontal scroll ${m.scrollWidth}px; ${m.offscreen.slice(0, 2).join(' ; ')}`);
      await context.close();
    }
    // 4. Arabic RTL
    {
      const { context, page, consoleErrors } = await open(browser, s.role, { own: s.own, lang: 'ar', width: 1280, height: 800 });
      await load(page, url);
      const m = await page.evaluate(measure); const v = await axe(page);
      write({ screen: s.id, surface: s.surface, pass: 'ar-rtl', path: s.path, ...m, texts: undefined, axe: v, consoleErrors });
      if (m.htmlLang !== 'ar' || m.dir !== 'rtl') problems.push(`ar: lang=${m.htmlLang} dir=${m.dir}`);
      if (m.overflow) problems.push(`ar: horizontal scroll ${m.scrollWidth}px; ${m.offscreen.slice(0, 2).join(' ; ')}`);
      if (m.rawKeys.length) problems.push(`ar raw keys: ${m.rawKeys.slice(0, 3).join(', ')}`);
      for (const x of v.filter((y) => y.impact === 'serious' || y.impact === 'critical')) problems.push(`ar axe ${x.id} ${x.targets[0]}`);
      if (SHOTS && s.shot && ['citizen-dashboard', 'public-discovery-par-ou-commencer', 'pro-dashboard-bureau-du-jour', 'action-plan'].includes(s.shot)) {
        await page.screenshot({ path: path.join(SHOTS, `${s.shot}--arabic-rtl-desktop-1280.png`) });
      }
      await context.close();
    }
    // 5. German (long translations) at 320
    {
      const { context, page } = await open(browser, s.role, { own: s.own, lang: 'de', width: 320, height: 640 });
      await load(page, url);
      const m = await page.evaluate(measure);
      // visible text identical to the French rendering, outside lang="fr" fragments (proper nouns, numbers and synthetic data excluded by shape)
      const untranslated = [...new Set(m.texts.filter((t) => !t.frPart && frTexts.has(t.s) && /[a-zà-ÿ]{4,}\s+[a-zà-ÿ]{3,}/i.test(t.s) && !/synthétique|r47q|cdgg|@|Strasbourg|Fictif|AccesDirect|France Travail|France Services|Mission Locale|Région Grand Est|Collectivité européenne d|Code de l|DILA|Légifrance|Licence Ouverte|CASF/i.test(t.s)).map((t) => t.s.slice(0, 100)))];
      write({ screen: s.id, surface: s.surface, pass: 'de-320', path: s.path, ...m, texts: undefined, untranslated });
      if (m.overflow) problems.push(`de 320: horizontal scroll ${m.scrollWidth}px; ${m.offscreen.slice(0, 2).join(' ; ')}`);
      if (m.rawKeys.length) problems.push(`de raw keys: ${m.rawKeys.slice(0, 3).join(', ')}`);
      if (untranslated.length) problems.push(`de untranslated: ${untranslated.slice(0, 3).join(' | ')}`);
      await context.close();
    }
    // 6. degraded state (R11 screens): the product API unavailable → an explained state, never a blank page or a crash
    if (s.r11 && !s.noDegraded) {
      const { context, page, consoleErrors } = await open(browser, s.role, { own: s.own, lang: 'fr', width: 1280, height: 800, failApi: true });
      await load(page, url);
      // the data layer retries a failed read a few times before it shows the error: give it up to 15 s
      await page.waitForFunction(() => /indisponible|erreur|réessa|impossible|pas pu |pas encore ouvert|momentanément|problème/i.test((document.querySelector('main') || document.body).innerText), null, { timeout: 15000 }).catch(() => {});
      const d = await page.evaluate(() => {
        const main = document.querySelector('main') || document.body; const txt = main.innerText.replace(/\s+/g, ' ').trim();
        const announced = [...document.querySelectorAll('[role="alert"], [role="status"], [aria-live]')].map((e) => (e.textContent || '').trim()).filter(Boolean);
        return { h1: document.querySelectorAll('h1').length, textLength: txt.length, announced: announced.slice(0, 3).map((a) => a.slice(0, 100)),
          explains: /indisponible|erreur|réessa|impossible|pas pu |pas encore ouvert|momentanément|problème/i.test(txt), spinner: !!document.querySelector('[aria-busy="true"], .animate-spin') };
      });
      const crashes = consoleErrors.filter((e) => e.startsWith('pageerror'));
      write({ screen: s.id, surface: s.surface, pass: 'degraded', path: s.path, ...d, crashes });
      if (crashes.length) problems.push(`degraded: crash ${crashes[0]}`);
      if (!d.explains) problems.push('degraded: no explanation shown when the API is unavailable');
      if (d.spinner) problems.push('degraded: left loading');
      await context.close();
    }
    // screenshots: mobile 390, FALC
    if (SHOTS && s.shot) {
      // each screenshot in a fresh page at the top (never the page the keyboard walk scrolled and focused)
      const d = await open(browser, s.role, { own: s.own, lang: 'fr', width: 1440, height: 900 });
      await load(d.page, url);
      await d.page.screenshot({ path: path.join(SHOTS, `${s.shot}--desktop-1440.png`) });
      await d.context.close();
      const { context, page } = await open(browser, s.role, { own: s.own, lang: 'fr', width: 390, height: 844 });
      await load(page, url);
      await page.screenshot({ path: path.join(SHOTS, `${s.shot}--mobile-390.png`) });
      await context.close();
      if (['citizen-dashboard', 'public-discovery-par-ou-commencer', 'action-plan'].includes(s.shot)) {
        const f = await open(browser, s.role, { own: s.own, lang: 'fr', width: 1440, height: 900, falc: true });
        await load(f.page, url);
        await f.page.screenshot({ path: path.join(SHOTS, `${s.shot}--falc-desktop-1440.png`) });
        await f.context.close();
      }
    }
    write({ screen: s.id, surface: s.surface, pass: 'summary', problems });
    if (!REPORT_ONLY) expect(problems, problems.join('\n')).toEqual([]);
  });
}
