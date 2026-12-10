/**
 * A18 (owner decision 09/12/2026; docs/adr/ADR-024-first-party-audience-measurement.md) — first-party, cookieless, aggregate audience measurement.
 * Pure: no database (the real-database cases are in tests/integration/a18-audience-counter-db.test.js).
 *   N  path normalisation: templates of the allow-list only (ids / slugs / query / fragment stripped), unknown → 'other'; every template is a router path
 *   X  excluded sections send nothing; Do Not Track / GPC / objection / flag off send nothing
 *   H  POST public/hit: capability closed → 503 CAPABILITY_NOT_OPEN; 405 / 400 / 413; the record gets (template, language) only — never IP or UA; rate limit
 *   K  k ≥ 5 on the read side and the CSV export; admin route MFA-gated and capability-gated
 *   G  capability, route map, beta surface; purge step decided, not approved; migration 0073 additive with a rollback
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { PgDialect } from 'drizzle-orm/pg-core';

vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn(async () => ({ allowed: true })), getClientIp: () => '203.0.113.9', getRateLimitStatus: () => 429 }));

const R = await import('../../src/lib/audienceRoutes.js');
const C = await import('../../src/lib/audienceMeasurement.js');
const rate = await import('../../api/_utils/rateLimit.js');
const { default: hit, HIT_MAX_BYTES } = await import('../../api/_handlers/public/hit.js');
const { default: adminAudience } = await import('../../api/_handlers/admin/audience.js');
const S = await import('../../api/_services/audience.js');
const { CAPABILITIES, capabilitiesOfRoute, capabilityState } = await import('../../api/_utils/capabilities.js');
const { isAllowedInPublicBeta, surfaceOf } = await import('../../api/_utils/public-beta.js');
const { RETENTION_POLICY, stepApprovalProblem } = await import('../../api/_services/retention-policy.js');
const { PURGE_STEPS } = await import('../../api/_handlers/cron/gdpr-purge.js');

const res = () => { const r = { statusCode: 0, body: undefined, headers: {}, status(c) { r.statusCode = c; return r; }, json(b) { r.body = b; return r; }, send(b) { r.body = b; return r; }, end() { return r; }, setHeader(k, v) { r.headers[k.toLowerCase()] = v; } }; return r; };
const OPEN = { ADA_CAPABILITY_ENFORCEMENT: '1', ADA_CAPABILITIES_OPEN: 'public.audience_measurement' };
const PROD = { VERCEL_ENV: 'production' };
const post = (body, headers = {}) => ({ method: 'POST', url: '/api/public/hit', headers: { 'x-forwarded-for': '198.51.100.7', 'user-agent': 'Mozilla/5.0 UA-SECRET', ...headers }, body });

describe('A18 N path normalisation', () => {
  it('ids, slugs, query strings and fragments are stripped; literal routes win over parameters; unknown → other', () => {
    expect(R.routeTemplate('/aides/rsa-revenu-solidarite?from=search#eligibilite')).toBe('/aides/:slug');
    expect(R.routeTemplate('/aides/0b7c5f6e-1d2a-4c3b-9e8f-112233445566')).toBe('/aides/:slug');
    expect(R.routeTemplate('/structures/comparer')).toBe('/structures/comparer');
    expect(R.routeTemplate('/structures/caf-du-bas-rhin/')).toBe('/structures/:slug');
    expect(R.routeTemplate('/aides/theme/logement/strasbourg')).toBe('/aides/theme/:categorySlug/:territorySlug');
    expect(R.routeTemplate('/')).toBe('/');
    expect(R.routeTemplate('/?q=rsa')).toBe('/');
    expect(R.routeTemplate('/nimporte/quoi/123')).toBe('other');
    expect(R.routeTemplate('/rdv/structure-x/sans-compte/gerer')).toBe('other');
    expect(R.routeTemplate('https://evil.example/aides')).toBe('other');
    expect(R.routeTemplate('/compte/profil')).toBe('other');
    expect(R.routeTemplate(42)).toBe('other');
  });
  it('every template of the allow-list is a route of the router, and none is in an excluded section', () => {
    const router = fs.readFileSync('src/pages/index.jsx', 'utf8');
    for (const t of R.AUDIENCE_ROUTES) {
      expect(router.includes(`path="${t}"`), t).toBe(true);
      expect(R.isExcludedPath(t), t).toBe(false);
      expect(t.length).toBeLessThanOrEqual(R.PATH_MAX);
      expect(t).toMatch(/^\/[A-Za-z0-9:/_-]{0,118}$/);   // the CHECK of drizzle/0073
    }
  });
  it('languages: the six site languages, regional variants reduced, anything else other', () => {
    expect(['fr', 'en-GB', 'TR', 'ar', 'de-DE', 'uk_UA'].map(R.audienceLang)).toEqual(['fr', 'en', 'tr', 'ar', 'de', 'uk']);
    expect(['es', '', null, 'fr<script>'].map(R.audienceLang)).toEqual(['other', 'other', 'other', 'other']);
  });
});

describe('A18 X the browser sends nothing when it must not', () => {
  const nav = {};
  it('excluded sections: /compte, /pro, /admin, /institution, /partage, /share, /passport (and token links) — but not look-alike public pages', () => {
    for (const p of ['/compte', '/compte/coffre', '/pro', '/pro/dossiers/abc', '/admin/audit', '/institution', '/partage', '/share/xyz', '/passport/abc', '/passeport-social', '/r/tok/messages', '/appointments/cancel/tok', '/auth/login']) {
      expect(R.isExcludedPath(p), p).toBe(true);
      expect(C.hitFor(p, 'fr', { enabled: true, nav, objected: false }), p).toBeNull();
    }
    expect(R.isExcludedPath('/proposer-une-structure')).toBe(false);
    expect(R.isExcludedPath('/partenaires')).toBe(false);
  });
  it('Do Not Track and Global Privacy Control are respected; flag off and objection send nothing', () => {
    expect(C.hitFor('/aides/x', 'fr', { enabled: true, nav: { doNotTrack: '1' }, objected: false })).toBeNull();
    expect(C.hitFor('/aides/x', 'fr', { enabled: true, nav: {}, win: { doNotTrack: '1' }, objected: false })).toBeNull();
    expect(C.hitFor('/aides/x', 'fr', { enabled: true, nav: { globalPrivacyControl: true }, objected: false })).toBeNull();
    expect(C.hitFor('/aides/x', 'fr', { enabled: false, nav, objected: false })).toBeNull();
    expect(C.hitFor('/aides/x', 'fr', { enabled: true, nav, objected: true })).toBeNull();
    expect(C.hitFor('/aides/x?id=1', 'de-DE', { enabled: true, nav: { doNotTrack: '0' }, objected: false })).toEqual({ p: '/aides/:slug', l: 'de' });
  });
  it('sendHit posts only { p, l } to the first-party endpoint, and nothing on an excluded page or with DNT', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true }));
    expect(await C.sendHit('/compte/profil', 'fr', { enabled: true, fetchImpl, nav, objected: false })).toBe(false);
    expect(await C.sendHit('/aides/x', 'fr', { enabled: true, fetchImpl, nav: { doNotTrack: '1' }, objected: false })).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await C.sendHit('/demarches/carte-vitale', 'ar', { enabled: true, fetchImpl, nav, objected: false })).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/api/public/hit');
    expect(JSON.parse(init.body)).toEqual({ p: '/demarches/:slug', l: 'ar' });
    expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', keepalive: true });
  });
  it('the app mounts no third-party measurement script any more; the hit component sits inside the router', () => {
    const app = fs.readFileSync('src/App.jsx', 'utf8');
    expect(app).not.toMatch(/@vercel\/analytics|@vercel\/speed-insights|<Analytics|<SpeedInsights/);
    expect(fs.readFileSync('src/pages/index.jsx', 'utf8')).toMatch(/<RouteFocus \/>\n\s*<AudienceHit \/>/);
    const comp = fs.readFileSync('src/components/navigation/AudienceHit.jsx', 'utf8');
    expect(comp).toMatch(/useServerFeature\('audienceMeasurement', frontendEnv\.flags\.audienceMeasurement\)/);   // R13: flag AND server
    expect(comp).toMatch(/if \(!served\) return;/);
    expect(comp).not.toMatch(/localStorage|document\.cookie|sendBeacon\(/);
    expect(fs.readFileSync('src/lib/audienceMeasurement.js', 'utf8')).not.toMatch(/localStorage\.setItem|document\.cookie/);
  });
});

describe('A18 H POST /api/public/hit', () => {
  beforeEach(() => { rate.checkRateLimit.mockClear(); rate.checkRateLimit.mockImplementation(async () => ({ allowed: true })); });

  it('capability closed (enforced environment, not listed) → 503 CAPABILITY_NOT_OPEN, nothing recorded, no rate-limit key taken', async () => {
    const record = vi.fn(async () => 1);
    for (const env of [PROD, { ADA_CAPABILITY_ENFORCEMENT: '1' }, { ...PROD, ADA_PUBLIC_BETA_RESTRICTED: '1', ADA_CAPABILITIES_OPEN: 'public.audience_measurement' }]) {
      const r = res();
      await hit(post({ p: '/aides/:slug', l: 'fr' }), r, { record, env });
      expect(r.statusCode).toBe(503);
      expect(r.body).toMatchObject({ error: 'CAPABILITY_NOT_OPEN', capability: 'public.audience_measurement' });
    }
    expect(record).not.toHaveBeenCalled();
    expect(rate.checkRateLimit).not.toHaveBeenCalled();
  });
  it('the route map refuses both routes before their handler while closed', async () => {
    const { routes } = await import('../../api/routes.js');
    const prev = process.env.VERCEL_ENV; process.env.VERCEL_ENV = 'production';
    try {
      for (const path of ['public/hit', 'admin/audience']) {
        const route = routes.find((x) => x.path === path);
        const mod = await route.handler();
        const r = res();
        await mod.default({ method: path === 'public/hit' ? 'POST' : 'GET', url: `/api/${path}`, headers: {}, body: { p: '/', l: 'fr' } }, r);
        expect(r.statusCode, path).toBe(503);
        expect(r.body.code).toBe('CAPABILITY_NOT_OPEN');
      }
    } finally { if (prev === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = prev; }
  });
  it('records the template and the language only — never the IP address, the user agent or the raw address', async () => {
    const record = vi.fn(async () => 1);
    const cases = [[{ p: '/aides/:slug', l: 'fr' }, ['/aides/:slug', 'fr']], [{ p: '/aides/rsa-123?utm=x', l: 'tr-TR' }, ['/aides/:slug', 'tr']],
      [{ p: '/compte/coffre/doc-1', l: 'en' }, ['other', 'en']], [{ p: 'javascript:alert(1)', l: 'xx' }, ['other', 'other']], [{ p: 12, l: 3 }, ['other', 'other']], [{}, ['other', 'other']]];
    for (const [body, expected] of cases) {
      const r = res();
      await hit(post(body), r, { record, env: OPEN });
      expect(r.statusCode).toBe(204);
      expect(record).toHaveBeenLastCalledWith(...expected);
    }
    const seen = JSON.stringify(record.mock.calls);
    expect(seen).not.toMatch(/198\.51\.100\.7|203\.0\.113\.9|UA-SECRET|Mozilla|rsa-123|utm|coffre/);
    expect(rate.checkRateLimit).toHaveBeenCalledWith('PUBLIC_AUDIENCE_HIT', expect.any(String));
  });
  it('POST only; exactly p and l; tiny body', async () => {
    const record = vi.fn(async () => 1);
    let r = res(); await hit({ ...post(null), method: 'GET' }, r, { record, env: OPEN }); expect(r.statusCode).toBe(405);
    r = res(); await hit(post({ p: '/', l: 'fr', uid: 'abc' }), r, { record, env: OPEN }); expect(r).toMatchObject({ statusCode: 400, body: { error: 'FIELD_NOT_ALLOWED', fields: ['uid'] } });
    r = res(); await hit(post([1]), r, { record, env: OPEN }); expect(r.statusCode).toBe(400);
    r = res(); await hit(post({ p: '/'.padEnd(HIT_MAX_BYTES + 10, 'a'), l: 'fr' }), r, { record, env: OPEN }); expect(r.statusCode).toBe(413);
    r = res(); await hit(post({ p: '/', l: 'fr' }, { 'content-length': '5000' }), r, { record, env: OPEN }); expect(r.statusCode).toBe(413);
    r = res(); await hit(post('{"p":"/aides/x","l":"fr"}'), r, { record, env: OPEN }); expect(r.statusCode).toBe(204);
    expect(record).toHaveBeenCalledTimes(1);
  });
  it('rate limit: a refused key answers 429 and records nothing; the action is configured', async () => {
    const actual = await vi.importActual('../../api/_utils/rateLimit.js');
    expect(actual.RATE_LIMITS?.PUBLIC_AUDIENCE_HIT ?? fs.readFileSync('api/_utils/rateLimit.js', 'utf8').match(/PUBLIC_AUDIENCE_HIT: \{ limit: (\d+), window: 60 \}/)?.[1]).toBeTruthy();
    rate.checkRateLimit.mockImplementation(async () => ({ allowed: false, error: { code: 'RATE_LIMITED' } }));
    const record = vi.fn(async () => 1);
    const r = res(); await hit(post({ p: '/', l: 'fr' }), r, { record, env: OPEN });
    expect(r.statusCode).toBe(429);
    expect(record).not.toHaveBeenCalled();
  });
  it('the handler writes nothing to the logs and reads no cookie', () => {
    const src = fs.readFileSync('api/_handlers/public/hit.js', 'utf8').replace(/\/\*\*[\s\S]*?\*\//g, '');   // code only, not the comments
    expect(src).not.toMatch(/logger|console\.|cookie|user-agent/i);
  });
});

describe('A18 K read side: k ≥ 5, page views, MFA', () => {
  const fakeDb = (rows) => {
    let first = true;
    return { execute: vi.fn(async () => { if (first) { first = false; return { rows: [{ n: 1 }] }; } return { rows }; }) };
  };
  const NOW = new Date('2026-12-09T12:00:00Z');
  const rows = [
    { day: '2026-12-08', path: '/aides/:slug', lang: 'fr', hits: 40 }, { day: '2026-12-08', path: '/aides/:slug', lang: 'ar', hits: 3 },
    { day: '2026-12-08', path: '/', lang: 'fr', hits: 12 }, { day: '2026-12-09', path: '/', lang: 'uk', hits: 4 }, { day: '2026-12-09', path: '/', lang: 'tr', hits: 2 },
  ];
  it('every cell below 5 is suppressed; marginals below 5 or with a single suppressed cell too; no grand total', async () => {
    const rep = await S.audienceReport({ db: fakeDb(rows), days: 7, now: NOW });
    expect(rep).toMatchObject({ available: true, kMin: 5, days: 7, from: '2026-12-03', to: '2026-12-09' });
    expect(rep).not.toHaveProperty('total');
    const cell = (d, p, l) => rep.cells.find((c) => c.day === d && c.path === p && c.lang === l);
    expect(cell('2026-12-08', '/aides/:slug', 'fr')).toMatchObject({ hits: 40, suppressed: false });
    expect(cell('2026-12-08', '/aides/:slug', 'ar')).toMatchObject({ hits: null, suppressed: true });
    expect(cell('2026-12-09', '/', 'uk')).toMatchObject({ hits: null, suppressed: true });
    for (const c of rep.cells) expect(c.hits === null || c.hits >= 5).toBe(true);
    // 2026-12-08 has ONE suppressed cell (ar 3): its day total 55 would reveal it → suppressed
    expect(rep.byDay.find((d) => d.day === '2026-12-08')).toMatchObject({ hits: null, suppressed: true });
    // 2026-12-09 = 4 + 2 = 6 ≥ 5 with TWO suppressed cells: shown (reveals only their sum)
    expect(rep.byDay.find((d) => d.day === '2026-12-09')).toMatchObject({ hits: 6, suppressed: false });
    expect(rep.byLang.find((d) => d.lang === 'ar')).toMatchObject({ hits: null, suppressed: true });
    for (const list of [rep.byDay, rep.byPath, rep.byLang]) for (const m of list) expect(m.hits === null || m.hits >= 5).toBe(true);
  });
  it('the CSV export keeps the suppression (empty count), and the table missing answers « not available »', async () => {
    const csv = S.audienceCsv(await S.audienceReport({ db: fakeDb(rows), days: 7, now: NOW }));
    expect(csv.split('\n')[0]).toBe('day,path,lang,hits');
    expect(csv).toContain('2026-12-08,/aides/:slug,ar,\n');
    expect(csv).toContain('2026-12-08,/aides/:slug,fr,40\n');
    expect(csv).not.toMatch(/,[1-4]\n/);
    const none = await S.audienceReport({ db: { execute: async () => ({ rows: [{ n: 0 }] }) }, now: NOW });
    expect(none).toMatchObject({ available: false, cells: [] });
  });
  it('recordHit binds exactly (day, template, language) — no other value reaches the database', async () => {
    const calls = [];
    const db = { execute: vi.fn(async (q) => { calls.push(q); return { rows: [{ n: 1 }] }; }) };
    S.forgetAudienceSchema(db);
    expect(await S.recordHit('/aides/:slug', 'fr-FR', { db, now: NOW })).toBe(1);
    expect(await S.recordHit('/aides/raw-slug', 'fr', { db, now: NOW })).toBe(1);
    const q = new PgDialect().sqlToQuery(calls[1]);
    expect(q.sql).toMatch(/INSERT INTO "AudienceDailyCounter" \(day, path, lang, hits\)/);
    expect(q.params).toEqual(['2026-12-09', '/aides/:slug', 'fr']);
    expect(new PgDialect().sqlToQuery(calls[2]).params).toEqual(['2026-12-09', 'other', 'fr']);
  });
  it('the admin route needs the MFA administrator gate and serves JSON or CSV', async () => {
    let r = res();
    await adminAudience({ method: 'GET', url: '/api/admin/audience', headers: {} }, r, { gate: async (_q, rr) => { rr.status(403).json({ error: 'HUMAN_MFA_SESSION_REQUIRED' }); return null; } });
    expect(r.statusCode).toBe(403);
    expect(fs.readFileSync('api/_handlers/admin/audience.js', 'utf8')).toMatch(/adminGate\)\(req, res, \{ write: true \}\)/);
    const report = vi.fn(async () => ({ from: '2026-12-03', to: '2026-12-09', cells: [{ day: '2026-12-08', path: '/', lang: 'fr', hits: null }] }));
    r = res(); await adminAudience({ method: 'GET', url: '/api/admin/audience?days=7&format=csv', headers: {} }, r, { gate: async () => ({ role: 'admin' }), report, db: {} });
    expect(report).toHaveBeenCalledWith({ db: {}, days: 7 });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    expect(r.body).toBe('day,path,lang,hits\n2026-12-08,/,fr,\n');
  });
});

describe('A18 G capability, beta surface, retention, migration', () => {
  it('public.audience_measurement: outside the AIPD, closed by default where enforced, both routes mapped, surface « audience »', () => {
    expect(CAPABILITIES['public.audience_measurement']).toMatchObject({ aipd: 'out', requiresHds: false, surface: 'audience' });
    expect(capabilitiesOfRoute('public/hit')).toEqual(['public.audience_measurement']);
    expect(capabilitiesOfRoute('admin/audience')).toEqual(['public.audience_measurement']);
    expect(capabilityState('public.audience_measurement', PROD)).toEqual({ open: false, reason: 'NOT_LISTED_IN_ADA_CAPABILITIES_OPEN' });
    expect(capabilityState('public.audience_measurement', { ...PROD, ADA_CAPABILITIES_OPEN: 'public.audience_measurement' })).toEqual({ open: true, reason: null });
    expect(surfaceOf('public/hit')).toBe('audience');
    expect(surfaceOf('admin/audience')).toBe('audience');
    const beta = { ADA_PUBLIC_BETA_RESTRICTED: '1' };
    expect(isAllowedInPublicBeta('POST', 'public/hit', beta)).toBe(false);
    expect(isAllowedInPublicBeta('POST', 'public/hit', { ...beta, ADA_BETA_OPEN_SURFACES: 'admin' })).toBe(false);
    expect(isAllowedInPublicBeta('POST', 'public/hit', { ...beta, ADA_BETA_OPEN_SURFACES: 'audience' })).toBe(true);
  });
  it('purge step audienceCountersDeleted: 13 months (≤ 25), decided 09/12/2026, NOT approved', () => {
    const step = PURGE_STEPS.find((s) => s.id === 'audienceCountersDeleted');
    expect(step).toMatchObject({ table: 'AudienceDailyCounter', durationKey: 'AUDIENCE_COUNTER_DAYS', kind: 'delete', summaryKey: 'audience_counters_deleted' });
    expect(RETENTION_POLICY.durations.AUDIENCE_COUNTER_DAYS.days).toBe(396);
    expect(RETENTION_POLICY.durations.AUDIENCE_COUNTER_DAYS.days).toBeLessThanOrEqual(25 * 31);
    expect(RETENTION_POLICY.decidedSteps.audienceCountersDeleted).toMatchObject({ decidedOn: '2026-12-09' });
    expect(Object.keys(RETENTION_POLICY.approvedSteps)).not.toContain('audienceCountersDeleted');
    expect(stepApprovalProblem(RETENTION_POLICY, step)).toBe('STEP_NOT_APPROVED_IN_POLICY');
  });
  it('migration 0073 is additive only (one new table, no identifier column) and its rollback forgets its journal row', () => {
    const up = fs.readFileSync('drizzle/0073_a18_audience_daily_counter.sql', 'utf8').replace(/^--.*$/gm, '');
    expect(up).toMatch(/CREATE TABLE "AudienceDailyCounter"/);
    expect(up).not.toMatch(/\b(DROP|ALTER|UPDATE|DELETE|TRUNCATE|RENAME)\b/i);
    expect(up).not.toMatch(/\b(ip|user_?agent|ua|url|session|user_?id|cookie)\b/i);
    expect(up).toMatch(/PRIMARY KEY\("day","path","lang"\)/);
    const j = JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries.find((e) => e.tag === '0073_a18_audience_daily_counter');
    expect(j).toMatchObject({ idx: 73, when: 1795150000000 });
    expect(fs.readFileSync('drizzle/rollback/0073_down.sql', 'utf8')).toContain(`DELETE FROM drizzle.__drizzle_migrations WHERE created_at = ${j.when};`);
    const snap = JSON.parse(fs.readFileSync('drizzle/meta/0073_snapshot.json', 'utf8'));
    expect(Object.keys(snap.tables['public.AudienceDailyCounter'].columns).sort()).toEqual(['day', 'hits', 'lang', 'path']);
  });
  it('ADR-024 supersedes ADR-022 and is « proposed » until the AIPD extension is signed', () => {
    const adr = fs.readFileSync('docs/adr/ADR-024-first-party-audience-measurement.md', 'utf8');
    expect(adr).toMatch(/\*\*Proposed\*\*/);
    expect(adr).toMatch(/Supersedes `docs\/ADR-022-audience-measurement\.md`/);
    expect(fs.readFileSync('docs/ADR-022-audience-measurement.md', 'utf8')).toMatch(/\*\*Superseded\*\* .* by `docs\/adr\/ADR-024-first-party-audience-measurement\.md`/);
  });
});
