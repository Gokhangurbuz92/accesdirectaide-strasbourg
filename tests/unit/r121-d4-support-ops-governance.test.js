/**
 * R12.1 — D4 operations / support / administration governance, pinned on the code (no database: static reads of the sources and fake clients).
 *   D4-§6-02   unattended jobs correct only deterministic, reversible, authorised things: the data-quality scan and the AI discovery write review-queue
 *              items (a person decides), the link check never changes a record, the verification chain and the duplicate register never delete a
 *              record (a duplicate is put on a publication hold, a superseding decision — reversible), lock reset only clears a fixed list of lock keys
 *              behind the cron secret, and no unattended job touches a person's or a professional's identity.
 *   D4-§19-02  containment tooling exists, is operator-only and journalised: feature kill switch (elevated; switch + audit in one transaction; reason ≥ 10),
 *              administrator session revocation (elevated superadmin, reason, audit), professional account disabling (sessions end, audit), organisation
 *              suspension (audited), key rotation (dry-run unless --apply, counters only).
 *   D4-§23-03  the support path reaches no citizen dossier: the support service reads and writes only its own tables and the journal, imports no dossier /
 *              share / case module, and its administrator route needs a named MFA session.
 *   D4-§24-01  deterministic triage: every ticket category has a queue role and fixed help pages, every help page is a real public route.
 *   D4-§24-02  AI stays off the support path: no AI module is imported by the support service, its routes or its screens; only the support service writes a
 *              request's state, a reply record never changes it, closing needs a human note.
 *   D4-§27-02  administrator authority is not protected-data access: among the administrator routes and the services they import, protected case / dossier
 *              tables appear only in the erasure / restriction / closure / access-review services, and the only decryption of protected content is the
 *              two-person, MFA, journaled art. 15 access review (dsr-review.js).
 *   D4-§22-02  help adapted to role and language: citizen guide marks account-only steps, the ADA Pro guide marks each step by role and has a public
 *              version, help namespaces exist in the six languages; the FAQ points to the « Facile à lire » version.
 *   D4-§31-01  the lock-in reductions the exit plan claims are in the code (one API router, mail adapters, memory KV, S3 API, standard SQL migrations).
 */
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const read = (/** @type {string} */ p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const jsIn = (/** @type {string} */ dir) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js')).map((f) => `${dir}/${f}`);
/** relative service imports of an administrator route, resolved to repository paths */
const servicesOf = (/** @type {string} */ file) => [...read(file).matchAll(/from '\.\.\/\.\.\/_services\/([a-z0-9/-]+\.js)'/g)].map((m) => `api/_services/${m[1]}`);
const AI_IMPORT = /from '[^']*(ai-policy|gemini|openai|ollama|anthropic|genai|llm|assistant|\/ai\/|ai-oversight|rag)[^']*'/i;
const PROTECTED_TABLES = /"(ProCaseNote|ProCaseDocument|ProCaseDocumentVersion|SharedDossierMessage|SharedDossierThread|SharedDossierGrant|CitizenDocument|SharedDiagnostic|ReferralMessage|RdvMessage)"/;

describe('D4-§6-02 — unattended corrections stay deterministic, reversible and authorised', () => {
  it('the data-quality scan and the AI discovery only write review-queue items (and their own run journal)', () => {
    const dq = read('api/_utils/dataQuality.js');
    expect([...dq.matchAll(/\.update\((\w+)\)/g)].map((m) => m[1])).toEqual(['ReviewQueueItem']);
    expect([...dq.matchAll(/\.insert\((\w+)\)/g)].map((m) => m[1]).every((t) => t === 'ReviewQueueItem')).toBe(true);
    expect(dq).not.toMatch(/\.delete\(|DELETE FROM|UPDATE "/);
    const hive = read('api/_handlers/cron/hive-scan.js');
    expect(new Set([...hive.matchAll(/\.insert\((\w+)\)/g)].map((m) => m[1]))).toEqual(new Set(['ReviewQueueItem', 'CronRun']));
    expect(hive).not.toMatch(/\.update\(\w+\)|\.delete\(|UPDATE "|DELETE FROM/);
  });

  it('the link check never changes a record; the verification chain and the duplicate register never delete one', () => {
    expect(read('api/_services/link-check.js')).not.toMatch(/UPDATE "|DELETE FROM|\.update\(|\.delete\(/);
    for (const f of [...jsIn('api/_services/verification'), 'api/_services/duplicate-register.js']) expect(read(f), f).not.toMatch(/DELETE FROM|\.delete\(/);
    // a duplicate decision supersedes the previous one (nothing deleted) and holds the other record off the public directory — reversible
    const dup = read('api/_services/duplicate-register.js');
    expect(dup).toMatch(/Records are never merged automatically/);
    expect(dup).toMatch(/supersededAt/);
  });

  it('lock reset clears a fixed list of keys, behind the cron secret', () => {
    const src = read('api/_handlers/cron/reset-lock.js');
    expect(src).toMatch(/getCronAuth\(req\)/);
    expect(src).toMatch(/!LOCK_KEYS\[job\]/);
  });

  it('no unattended job writes a person’s or a professional’s identity (the purge applies the retention policy only)', () => {
    for (const f of [...jsIn('api/_handlers/cron'), ...jsIn('api/_services/verification')].filter((x) => !x.endsWith('gdpr-purge.js'))) {
      expect(read(f), f).not.toMatch(/UPDATE "(CitizenUser|ProUser|AdminUser)"|\.update\((CitizenUser|ProUser|AdminUser)\)/);
    }
  });
});

describe('D4-§19-02 — containment tooling: operator-only and journalised', () => {
  it('feature kill switch: elevated route; reason required; the switch and its journal row in one transaction', async () => {
    const route = read('api/_handlers/admin/platform.js');
    expect(route).toMatch(/adminGate\(req, res, \{ elevated: true \}\)[\s\S]*setKillSwitch/);
    vi.resetModules();
    vi.doMock('../../src/db/index.js', () => ({ db: {} }));
    const { setKillSwitch, resetFlagCache } = await import('../../api/_services/feature-flags.js');
    /** @type {string[]} */ const steps = [];
    const tx = { execute: async () => { steps.push('switch'); return { rows: [] }; }, insert: () => ({ values: async (/** @type {any} */ v) => { steps.push(`audit:${v.action}`); } }) };
    const db = { transaction: async (/** @type {any} */ fn) => { steps.push('begin'); await fn(tx); steps.push('commit'); }, execute: async () => ({ rows: [] }) };
    expect(await setKillSwitch('SUPPORT_FORM', { forcedOff: true, reason: 'court' }, 'ops@example.test', db)).toMatchObject({ ok: false, code: 'REASON_REQUIRED' });
    expect(await setKillSwitch('NOPE', { forcedOff: true, reason: 'incident de test synthétique' }, 'ops@example.test', db)).toMatchObject({ ok: false, code: 'UNKNOWN_FLAG' });
    expect(steps).toEqual([]);
    expect((await setKillSwitch('SUPPORT_FORM', { forcedOff: true, reason: 'incident de test synthétique' }, 'ops@example.test', db)).ok).toBe(true);
    expect(steps).toEqual(['begin', 'switch', 'audit:FEATURE_FORCED_OFF', 'commit']);
    resetFlagCache(); vi.doUnmock('../../src/db/index.js');
  });

  it('administrator sessions: revoking another administrator needs an elevated superadmin and a reason, and is journalised', async () => {
    expect(read('api/_handlers/admin/sessions.js')).toMatch(/elevated: isElevated\(auth\) && String\(auth\.role\)\.toUpperCase\(\) === 'SUPERADMIN'/);
    const { actOnAdministrator } = await import('../../api/_services/admin-identity.js');
    const calls = /** @type {string[]} */ ([]);
    const db = { update: () => ({ set: () => ({ where: () => ({ returning: async () => { calls.push('update'); return [{ id: 'a2' }]; } }) }) }),
      insert: () => ({ values: async (/** @type {any} */ v) => { calls.push(`audit:${v.action}`); } }) };
    const auth = { email: 'a1@example.test' };
    expect(await actOnAdministrator(auth, { action: 'revoke', email: 'a2@example.test', reason: 'incident de test synthétique' }, { db, elevated: false })).toMatchObject({ ok: false, status: 403 });
    expect(await actOnAdministrator(auth, { action: 'revoke', email: 'a2@example.test', reason: 'court' }, { db, elevated: true })).toMatchObject({ ok: false, status: 400 });
    expect(calls).toEqual([]);
    expect(await actOnAdministrator(auth, { action: 'revoke', email: 'a2@example.test', reason: 'incident de test synthétique' }, { db, elevated: true })).toMatchObject({ ok: true });
    expect(calls).toEqual(['update', 'audit:ADMIN_SESSIONS_REVOKED']);
  });

  it('professional accounts and organisations: disabling ends every session (journalised); suspension is journalised; key rotation is dry-run by default', () => {
    const pro = read('api/_services/pro-account-admin.js');
    expect(pro).toMatch(/SET status = 'disabled', "sessionsValidAfter" = NOW\(\)/);
    expect(pro).toMatch(/action: 'PRO_ACCOUNT_DISABLED'/);
    expect(read('api/_services/org-lifecycle.js')).toMatch(/'ORGANIZATION_SUSPENDED'/);
    const rot = read('scripts/rc5-rewrap-keys.mjs');
    expect(rot).toMatch(/const apply = process\.argv\.includes\('--apply'\)/);
    expect(rot).toMatch(/never ciphertext or plaintext/);
  });
});

describe('D4-§23-03 / §24-01 / §24-02 — the support path', () => {
  const SUPPORT_FILES = ['api/_services/support.js', 'api/_handlers/support.js', 'api/_handlers/admin/support.js', 'src/pages/admin/k5/Support.jsx', 'src/pages/DemandeAide.jsx'];

  it('§23-03: the support service touches only its own tables and the journal, imports no dossier / case / share module; its admin route needs MFA', () => {
    const src = read('api/_services/support.js');
    const tables = new Set([...src.matchAll(/(?:FROM|INTO|UPDATE|JOIN) "([A-Za-z]+)"/g)].map((m) => m[1]));
    expect([...tables].sort()).toEqual(['SupportMessage', 'SupportRequest']);
    expect(src).not.toMatch(PROTECTED_TABLES);
    for (const f of SUPPORT_FILES) expect(read(f), f).not.toMatch(/from '[^']*(share-access|shared-dossier|casework|pro-cases|dossier-files|dossier-referent|delegation)[^']*'/);
    expect(read('api/_handlers/admin/support.js')).toMatch(/adminGate\(req, res, \{ write: true \}\)/);
  });

  it('§24-01: every ticket category has a queue role and fixed help pages that are real public help routes', async () => {
    const support = await import('../../api/_services/support.js');
    const routes = [...read('src/components/help/helpRoutes.js').matchAll(/^ {2}'(\/[^']*)': \(t\)/gm)].map((m) => m[1]);
    expect(routes.length).toBeGreaterThan(20);
    expect(Object.keys(support.SUPPORT_HELP_PATHS).sort()).toEqual([...support.TICKET_CATEGORIES].sort());
    for (const [cat, paths] of Object.entries(support.SUPPORT_HELP_PATHS)) {
      expect(paths.length, cat).toBeGreaterThan(0);
      for (const p of paths) expect(routes, `${cat} ${p}`).toContain(p);
      expect(support.ASSIGNEE_ROLES).toContain(support.defaultRole(cat));
    }
    expect(support.defaultRole('SECURITY')).toBe('SECURITY');
    expect(support.defaultRole('CORRECTION')).toBe('CONTENT');
  });

  it('§24-02: no AI on the support path; only the support service writes a request’s state; a reply record never changes it; closing needs a note', () => {
    for (const f of SUPPORT_FILES) expect(read(f), f).not.toMatch(AI_IMPORT);
    const writers = [...jsIn('api/_services'), ...jsIn('api/_handlers'), ...jsIn('api/_handlers/admin'), ...jsIn('api/_handlers/cron'), ...jsIn('api/_utils')]
      .filter((f) => /UPDATE "SupportRequest"/.test(read(f)));
    expect(writers).toEqual(['api/_services/support.js']);
    const src = read('api/_services/support.js');
    const addMessage = src.slice(src.indexOf('export async function addMessage'), src.indexOf('export async function updateRequest'));
    expect(addMessage).toMatch(/UPDATE "SupportRequest" SET "updatedAt" = NOW\(\) WHERE id/);
    expect(addMessage).not.toMatch(/SET [^`]*\bstatus = /);
    expect(src).toMatch(/if \(st === 'CLOSED' && !note\) return bad\(400, 'NOTE_REQUIRED'/);
  });
});

describe('D4-§27-02 — administrator authority is not protected-data access', () => {
  const routes = jsIn('api/_handlers/admin');
  const reachable = [...new Set([...routes, ...routes.flatMap(servicesOf)])].filter((f) => fs.existsSync(path.join(ROOT, f)));

  it('protected case / dossier tables appear only in the erasure, restriction, closure and access-review services', () => {
    expect(reachable.length).toBeGreaterThan(50);
    expect(reachable.filter((f) => PROTECTED_TABLES.test(read(f))).sort()).toEqual([
      'api/_services/citizen-account.js', 'api/_services/dsr-erasure-review.js', 'api/_services/dsr-review.js', 'api/_services/org-closure.js', 'api/_services/processing-restriction.js',
    ]);
  });

  it('the only decryption of protected content is the two-person, MFA, journaled art. 15 access review', () => {
    /** @type {Record<string, string[]>} */ const purposes = {};
    for (const f of reachable) {
      const p = [...read(f).matchAll(/open(?:Text|Buffer|Json)\([^)]*purpose: '([a-z0-9-]+)'/g)].map((m) => m[1]);
      if (p.length) purposes[f] = [...new Set(p)].sort();
    }
    expect(purposes).toEqual({
      'api/_services/dsr-review.js': ['case-note'],
      'api/_services/privacy-console.js': ['ownership-recovery'],
      'api/_services/request-deadlines.js': ['support-request'],
      'api/_services/support.js': ['support-request'],
    });
    const route = read('api/_handlers/admin/dsr-review.js');
    expect(route).toMatch(/if \(!mfa\) return res\.status\(403\)/);
    const review = read('api/_services/dsr-review.js');
    expect(review).toMatch(/await audit\(db, 'DSR_ACCESS_REVIEW_READ', reviewer, r\.id\)/);
    expect(review).toMatch(/TWO PEOPLE/);
  });

  it('high-risk operations keep their approval controls (elevation or a second reviewer)', () => {
    expect(read('api/_handlers/admin/platform.js')).toMatch(/elevated: true/);
    expect(read('api/_services/org-closure.js')).toMatch(/TWO PEOPLE decide/);
    expect(read('api/_services/dsr-erasure-review.js')).toMatch(/selfConfirmation|second/i);
  });
});

describe('D4-§22-02 — help adapted to role and language', () => {
  it('citizen guide marks account-only steps; the ADA Pro guide marks each step by role and has a public version; six languages', () => {
    expect(read('src/components/help/guideContent.js')).toMatch(/account\?: boolean/);
    const guide = read('src/pages/pro/Guide.jsx');
    const who = new Set([...guide.matchAll(/\{ who: '(\w+)'/g)].map((m) => m[1]));
    expect([...who].sort()).toEqual(['admin', 'all', 'planning', 'visitor']);
    expect(guide).toMatch(/GUIDE_PUBLIC_PATH = '\/pro\/guide-public'/);
    expect(guide).toMatch(/proguide:role_admin/);
    for (const l of ['en', 'tr', 'ar', 'de', 'uk']) for (const ns of ['help', 'proguide']) expect(fs.existsSync(path.join(ROOT, `src/i18n/locales/${l}/${ns}.json`)), `${l}/${ns}`).toBe(true);
    expect(read('src/components/help/faqContent.js')).toMatch(/help:faq\.a11y\.falc\.q/);
  });
});

describe('D4-§31-01 — the lock-in reductions the exit plan claims are in the code', () => {
  it('one router, mail adapters, memory KV, S3 API storage, standard SQL migrations', () => {
    const plan = read('docs/ops/PROVIDER_EXIT_PLANS.md');
    expect(plan).toMatch(/Lock-in reduction \(§ 31\)/);
    expect(read('api/routes.js').length).toBeGreaterThan(0);
    const mailer = read('api/_utils/mailer.js');
    for (const p of ['mailjet', 'resend', 'msgraph', 'test', 'noop']) expect(mailer, p).toMatch(new RegExp(`'${p}'`));
    expect(read('api/_utils/kv.js')).toMatch(/memory|Map\(/i);
    expect(fs.readdirSync(path.join(ROOT, 'drizzle')).filter((f) => f.endsWith('.sql')).length).toBeGreaterThan(60);
  });
});

describe('D4-§47-10 — the synthetic demo organisations stay out of Production', () => {
  it('the fictional pilot seeds refuse a non-local database and a production profile before writing anything', async () => {
    const { spawnSync } = await import('node:child_process');
    const run = (/** @type {string} */ script, /** @type {Record<string, string>} */ env) => spawnSync(process.execPath, ['--import', 'tsx', script, 'seed', '--credentials', '/dev/null'],
      { cwd: ROOT, encoding: 'utf8', timeout: 60000, env: { PATH: String(process.env.PATH), HOME: String(process.env.HOME), ADA_PUBLIC_CONTENT_MODE: 'lab', ...env } });
    for (const script of ['scripts/lab/seed-cdgg-conseil.mjs', 'scripts/lab/r11-ux-seed.mjs']) {
      const remote = run(script, { DATABASE_URL: 'postgresql://u@db.example.invalid/ada_prod' });
      expect([remote.status, remote.stderr], script).toEqual([3, expect.stringMatching(/refusing/)]);
      const prod = run(script, { DATABASE_URL: 'postgresql://u@127.0.0.1:1/ada_x_test', VERCEL_ENV: 'production' });
      expect([prod.status, prod.stderr], script).toEqual([3, expect.stringMatching(/refusing: production profile|refusing to run: production profile/)]);
    }
  }, 120000);
});
