/**
 * R12.1 on REAL PostgreSQL — the support route and its limits (synthetic data only; skipped without DATABASE_URL):
 *   D4-§67-04 / §47-10  a PARTNER (a structure's member, synthetic) asks for help through the real public handler POST /api/support: the request is stored
 *                       sealed, acknowledged with a reference, reaches the ADA queue and is linked to no structure, account, case or dossier;
 *   D4-§23-03           handling it (list, update, thread, reply record, closure) never grants the support handler access to any citizen dossier: the
 *                       dossier-access tables are byte-for-byte unchanged and no access is created for the handler;
 *   D4-§24-01           the deterministic automation: categorisation to a queue (defaultRole), acknowledgement reference, priority for security,
 *                       privacy hand-off, unresolved detection (request-deadlines watchdog), help pages to point to (helpPaths, by category);
 *   D4-§24-02           the reply limits: recording a REPLY never changes the state (no auto-close because a response was sent), closing needs a
 *                       human note, nothing is generated (the reply is the administrator's own text).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: async () => ({ allowed: true }), getClientIp: () => '203.0.113.9', getRateLimitStatus: () => 429 }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const ACTOR = `r121sg-adm-${TS}@example.test`;
const OPEN_ENV = { ADA_CAPABILITY_ENFORCEMENT: '1', ADA_CAPABILITIES_OPEN: 'support.tickets' };
/** every table through which someone can read a citizen's dossier or case */
const ACCESS_TABLES = ['SharedDossierGrant', 'SharedDossierInvite', 'DossierReferent', 'ProCase', 'ProCaseNote', 'CitizenDocument'];

describe.skipIf(!hasDatabase)('R12.1 — support route, automation and limits (real DB)', () => {
  /** @type {any} */ let db; /** @type {any} */ let support; /** @type {any} */ let handler; /** @type {any} */ let deadlines;
  /** @type {string[]} */ const ids = [];
  const one = async (/** @type {any} */ q) => (await db.execute(q)).rows[0];
  /** a fingerprint of every dossier-access table (count + md5 of the rows) */
  const accessFingerprint = async () => {
    /** @type {Record<string, string>} */ const out = {};
    for (const t of ACCESS_TABLES) {
      const r = await one(sql.raw(`SELECT count(*)::int AS n, coalesce(md5(string_agg(md5(x::text), ',' ORDER BY md5(x::text))), '') AS h FROM "${t}" x`));
      out[t] = `${r.n}:${r.h}`;
    }
    return out;
  };
  const post = async (/** @type {any} */ body) => {
    /** @type {any} */ const res = { statusCode: 0, body: null, headers: {}, setHeader(/** @type {string} */ k, /** @type {any} */ v) { this.headers[k] = v; },
      status(/** @type {number} */ c) { this.statusCode = c; return this; }, json(/** @type {any} */ b) { this.body = b; return this; } };
    await handler({ method: 'POST', headers: {}, body }, res);
    return res;
  };

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    support = await import('../../api/_services/support.js');
    deadlines = await import('../../api/_services/request-deadlines.js');
    (await import('../../api/_utils/schema-features.js')).forgetSupportTicketSchema(db);
    ({ default: handler } = await import('../../api/_handlers/support.js'));
  }, 60000);
  afterAll(async () => {
    if (!db) return;
    for (const id of ids) {
      await db.execute(sql`DELETE FROM "SupportMessage" WHERE "requestId" = ${id}`).catch(() => {});
      await db.execute(sql`DELETE FROM "SupportRequest" WHERE id = ${id}`).catch(() => {});
    }
    await db.execute(sql`DELETE FROM "AuditLog" WHERE actor = ${ACTOR}`).catch(() => {});
  });

  it('§67-04: a partner’s help request through the public route is stored sealed, acknowledged and queued — linked to nothing', async () => {
    const before = await one(sql`SELECT count(*)::int AS n FROM "SupportRequest"`);
    const text = 'Structure partenaire synthétique : notre administratrice ne reçoit pas le code de double authentification.';
    const r = await post({ category: 'ACCOUNT', message: text, contact: 'partenaire@example.test' });
    expect(r.statusCode).toBe(201);
    expect(r.body).toMatchObject({ ok: true, privacy: false });
    expect(String(r.body.reference)).toMatch(/^(S-[0-9A-HJKMNP-TV-Z]{10}|[0-9a-f]{8})$/);   // ticket reference (LAB: support.tickets served) or the 0026 one
    expect((await one(sql`SELECT count(*)::int AS n FROM "SupportRequest"`)).n).toBe(before.n + 1);
    const row = await one(sql`SELECT * FROM "SupportRequest" WHERE reference = ${r.body.reference} OR left(id, 8) = ${r.body.reference} ORDER BY "createdAt" DESC LIMIT 1`);
    ids.push(row.id);
    expect(row.status).toBe('OPEN');
    expect(String(row.messageEncrypted)).not.toContain('synthétique');
    expect(String(row.contactEncrypted)).not.toContain('partenaire@');
    // the schema has no column that could tie it to a structure, an account, a case or a dossier
    const cols = (await db.execute(sql`SELECT column_name AS c FROM information_schema.columns WHERE table_name = 'SupportRequest'`)).rows.map((/** @type {any} */ x) => x.c);
    expect(cols.filter((/** @type {string} */ c) => /structure|citizen|prouser|case|dossier|share|user/i.test(c))).toEqual([]);
    const listed = (await support.listRequests({ actor: ACTOR })).requests.find((/** @type {any} */ x) => x.id === row.id);
    expect(listed).toMatchObject({ category: 'ACCOUNT', message: text, contact: 'partenaire@example.test', routedTo: null });
    // honeypot and validation on the same route
    expect((await post({ category: 'ACCOUNT', message: 'court' })).statusCode).toBe(400);
    expect((await post({ category: 'NOPE', message: 'Une demande de test synthétique' })).body.error).toBe('INVALID_CATEGORY');
  });

  it('§24-01: deterministic triage — queue by category, reference, HIGH for security, privacy hand-off, help pages; open items are watched', async () => {
    const mk = async (/** @type {string} */ category) => { const x = await support.createRequest({ category, message: `Demande synthétique ${category} (triage)` }, db, OPEN_ENV); ids.push(x.id); return x; };
    const sec = await mk('SECURITY'); const priv = await mk('PRIVACY'); const a11y = await mk('ACCESSIBILITY'); const acc = await mk('ACCOUNT');
    expect(sec.reference).toMatch(/^S-[0-9A-HJKMNP-TV-Z]{10}$/);
    const rows = (await db.execute(sql`SELECT id, priority, "assigneeRole" FROM "SupportRequest" WHERE id IN (${sec.id}, ${priv.id}, ${a11y.id}, ${acc.id})`)).rows;
    const by = Object.fromEntries(rows.map((/** @type {any} */ x) => [x.id, [x.priority, x.assigneeRole]]));
    expect([by[sec.id], by[priv.id], by[a11y.id], by[acc.id]]).toEqual([['HIGH', 'SECURITY'], ['NORMAL', 'PRIVACY'], ['NORMAL', 'ACCESSIBILITY'], ['NORMAL', 'SUPPORT']]);
    const list = (await support.listRequests({ actor: ACTOR }, db, OPEN_ENV)).requests;
    const get = (/** @type {string} */ id) => list.find((/** @type {any} */ x) => x.id === id);
    expect(get(priv.id).routedTo).toBe('PRIVACY_CONSOLE');
    expect(get(priv.id).helpPaths).toEqual(support.SUPPORT_HELP_PATHS.PRIVACY);
    expect(get(a11y.id).helpPaths).toContain('/accessibilite');
    expect(get(acc.id).helpPaths).toContain('/auth/forgot');
    // unresolved detection: every open request carries its internal due date in the operator's watchdog
    const items = await deadlines.listOpenItems(db, { env: OPEN_ENV });
    for (const x of [sec, priv, a11y, acc]) expect(items.find((/** @type {any} */ i) => i.id === x.id)).toMatchObject({ kind: 'SUPPORT', overdue: false });
    expect(items.find((/** @type {any} */ i) => i.id === priv.id).statutory).toBe(true);
  });

  it('§24-02 / §23-03: a reply record changes no state, closing needs a human note; handling never touches dossier access', async () => {
    const access = await accessFingerprint();
    const x = await support.createRequest({ category: 'OTHER', message: 'Demande synthétique (limites de la réponse)' }, db, OPEN_ENV); ids.push(x.id);
    await support.updateRequest(x.id, { status: 'IN_PROGRESS', assignToMe: true }, ACTOR, db, OPEN_ENV);
    expect((await support.addMessage(x.id, { visibility: 'REPLY', body: 'Réponse rédigée et envoyée par l’administrateur (synthétique).' }, ACTOR, db, OPEN_ENV)).ok).toBe(true);
    expect((await one(sql`SELECT status, "closedAt" FROM "SupportRequest" WHERE id = ${x.id}`))).toEqual({ status: 'IN_PROGRESS', closedAt: null });
    expect((await support.updateRequest(x.id, { status: 'CLOSED' }, ACTOR, db, OPEN_ENV)).code).toBe('NOTE_REQUIRED');
    expect((await support.updateRequest(x.id, { status: 'CLOSED', resolutionNote: '   ' }, ACTOR, db, OPEN_ENV)).code).toBe('NOTE_REQUIRED');
    await support.getThread(x.id, ACTOR, db, OPEN_ENV);
    await support.listRequests({ actor: ACTOR }, db, OPEN_ENV);
    expect((await support.updateRequest(x.id, { status: 'CLOSED', resolutionNote: 'Répondu par e-mail (synthétique).' }, ACTOR, db, OPEN_ENV)).ok).toBe(true);
    expect(await accessFingerprint()).toEqual(access);
    // the handler's journal names support entities only
    const entities = (await db.execute(sql`SELECT DISTINCT entity FROM "AuditLog" WHERE actor = ${ACTOR}`)).rows.map((/** @type {any} */ r) => r.entity);
    expect(entities.sort()).toEqual(['SupportRequest']);
  });
});
