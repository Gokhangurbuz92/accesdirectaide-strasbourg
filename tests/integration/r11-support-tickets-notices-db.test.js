/**
 * R11 / 0067 on REAL PostgreSQL — the code that uses the migration:
 *   support tickets   with support.tickets open (LAB: enforcement off): complaint categories, the requester reference, priority / queue, independent routing
 *                     of a complaint about the current professional, the sealed append-only thread (journaled reads, no text in the audit), reopening clears
 *                     the closing date; with the capability closed (Production without OD-10) the 0026 queue is served unchanged and every ticket field
 *                     answers CAPABILITY_NOT_OPEN — nothing is written.
 *   notice ledger     REQUEST_UPDATE / WAITLIST_OFFER / WAITLIST_UPDATE are recorded (no longer skipped as UNKNOWN_KIND); a structure-level notice
 *                     without an appointment is skipped as NO_APPOINTMENT (counted).
 * Synthetic data only; skipped without DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const ACTOR = `r11t-adm-${TS}@example.test`;
const CLOSED_ENV = { VERCEL_ENV: 'production', ADA_CAPABILITIES_OPEN: '' };   // enforcement on, support.tickets not listed
const OPEN_ENV = { ADA_CAPABILITY_ENFORCEMENT: '1', ADA_CAPABILITIES_OPEN: 'support.tickets' };

describe.skipIf(!hasDatabase)('R11 / 0067: support tickets and the notice ledger (real DB)', () => {
  let db, support, notices, features, dk;
  const ids = [];
  const one = async (q) => (await db.execute(q)).rows[0];

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    support = await import('../../api/_services/support.js'); notices = await import('../../api/_services/appointment-notices.js');
    features = await import('../../api/_utils/schema-features.js'); dk = await import('../../api/lib/data-keys.js');
    features.forgetSupportTicketSchema(db); features.forgetNoticeLedgerKinds(db);
    await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, "updatedAt", "createdAt")
      VALUES (${'r11t-s-' + TS}, 'Org R11T', ${'r11t-s-' + TS}, 'CCAS', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['x'], ARRAY['x'], 'actif', now(), now())`);
    await db.execute(sql`INSERT INTO "ProRdvService" (id, "structureId", name, "durationMinutes", "updatedAt") VALUES (${'r11t-sv-' + TS}, ${'r11t-s-' + TS}, 'Accueil', 30, now())`);
    await db.execute(sql`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "updatedAt")
      VALUES (${'r11t-ap-' + TS}, ${'r11t-s-' + TS}, ${'r11t-sv-' + TS}, now() + interval '2 days', now() + interval '2 days 30 minutes', 'requested', 'Particulier', now())`);
  }, 60000);
  afterAll(async () => {
    if (!db) return;
    for (const id of ids) await db.execute(sql`DELETE FROM "SupportRequest" WHERE id = ${id}`).catch(() => {});
    await db.execute(sql`DELETE FROM "AuditLog" WHERE actor = ${ACTOR}`).catch(() => {});
    await db.execute(sql`DELETE FROM "ProAppointment" WHERE id = ${'r11t-ap-' + TS}`).catch(() => {});
    await db.execute(sql`DELETE FROM "ProRdvService" WHERE id = ${'r11t-sv-' + TS}`).catch(() => {});
    await db.execute(sql`DELETE FROM "Structure" WHERE id = ${'r11t-s-' + TS}`).catch(() => {});
  });

  it('capability closed: the 0026 queue unchanged (six categories, 8-character reference, no ticket field); ticket fields refused, nothing written', async () => {
    expect(await support.ticketMode(db, CLOSED_ENV)).toBe(false);
    expect((await support.createRequest({ category: 'COMPLAINT', message: 'Réclamation de test synthétique' }, db, CLOSED_ENV)).code).toBe('INVALID_CATEGORY');
    const r = await support.createRequest({ category: 'ACCOUNT', message: 'Demande de test synthétique', contact: 'x@example.test' }, db, CLOSED_ENV);
    expect(r.ok).toBe(true); ids.push(r.id); expect(r.reference).toBe(r.id.slice(0, 8));
    expect(await one(sql`SELECT priority, reference, "independentRouting" FROM "SupportRequest" WHERE id = ${r.id}`)).toEqual({ priority: 'NORMAL', reference: null, independentRouting: false });
    const list = await support.listRequests({ actor: ACTOR }, db, CLOSED_ENV);
    expect(list.tickets).toBe(false);
    const mine = list.requests.find((x) => x.id === r.id); expect(mine.message).toBe('Demande de test synthétique'); expect(mine).not.toHaveProperty('priority');
    expect((await support.updateRequest(r.id, { priority: 'HIGH' }, ACTOR, db, CLOSED_ENV)).code).toBe('CAPABILITY_NOT_OPEN');
    expect((await support.updateRequest(r.id, { status: 'ESCALATED' }, ACTOR, db, CLOSED_ENV)).code).toBe('INVALID_STATUS');
    expect((await support.addMessage(r.id, { visibility: 'INTERNAL', body: 'note' }, ACTOR, db, CLOSED_ENV)).code).toBe('CAPABILITY_NOT_OPEN');
    expect((await support.getThread(r.id, ACTOR, db, CLOSED_ENV)).code).toBe('CAPABILITY_NOT_OPEN');
    expect((await one(sql`SELECT count(*)::int AS n FROM "SupportMessage" WHERE "requestId" = ${r.id}`)).n).toBe(0);
    expect((await one(sql`SELECT priority FROM "SupportRequest" WHERE id = ${r.id}`)).priority).toBe('NORMAL');
  });

  it('capability open: a complaint about the current professional gets a reference, the SUPPORT queue and independent routing; security goes HIGH to SECURITY', async () => {
    expect(await support.ticketMode(db, OPEN_ENV)).toBe(true);
    const c = await support.createRequest({ category: 'complaint', message: 'Mon accompagnant ne répond plus (test synthétique)', contact: 'c@example.test', concernsCurrentProfessional: true }, db, OPEN_ENV);
    const s = await support.createRequest({ category: 'SECURITY', message: 'Faille supposée (test synthétique)' }, db, OPEN_ENV);
    ids.push(c.id, s.id);
    expect(c.reference).toMatch(/^S-[0-9A-HJKMNP-TV-Z]{10}$/); expect(c.independentRouting).toBe(true);
    expect(await one(sql`SELECT category, priority, "assigneeRole", "independentRouting", reference FROM "SupportRequest" WHERE id = ${c.id}`)).toEqual({ category: 'COMPLAINT', priority: 'NORMAL', assigneeRole: 'SUPPORT', independentRouting: true, reference: c.reference });
    expect(await one(sql`SELECT priority, "assigneeRole" FROM "SupportRequest" WHERE id = ${s.id}`)).toEqual({ priority: 'HIGH', assigneeRole: 'SECURITY' });
    const list = await support.listRequests({ actor: ACTOR }, db, OPEN_ENV);
    expect(list.tickets).toBe(true);
    const mc = list.requests.find((x) => x.id === c.id);
    expect(mc).toMatchObject({ reference: c.reference, routedTo: 'PLATFORM_ONLY', independentRouting: true, messageCount: 0 });
    const order = list.requests.map((x) => x.id);
    expect(order.indexOf(s.id)).toBeLessThan(order.indexOf(c.id));   // HIGH before NORMAL
    expect((await support.listRequests({ actor: ACTOR, role: 'SECURITY' }, db, OPEN_ENV)).requests.every((x) => x.assigneeRole === 'SECURITY')).toBe(true);
  });

  it('ticket updates: priority, queue, follow-up hint, states; independent routing only for a complaint; reopening dates it and clears the closing date', async () => {
    const [c, s] = ids.slice(1);
    expect((await support.updateRequest(c, { priority: 'URGENT', assigneeRole: 'PRIVACY', followUpAt: '2026-12-15T09:00:00Z', status: 'AWAITING_REQUESTER' }, ACTOR, db, OPEN_ENV)).ok).toBe(true);
    expect(await one(sql`SELECT priority, "assigneeRole", status, to_char("followUpAt", 'YYYY-MM-DD HH24:MI') AS f FROM "SupportRequest" WHERE id = ${c}`)).toEqual({ priority: 'URGENT', assigneeRole: 'PRIVACY', status: 'AWAITING_REQUESTER', f: '2026-12-15 09:00' });
    expect((await support.updateRequest(s, { independentRouting: true }, ACTOR, db, OPEN_ENV)).code).toBe('INDEPENDENT_ROUTING_COMPLAINT_ONLY');
    expect((await support.updateRequest(c, { priority: 'SOMETIMES' }, ACTOR, db, OPEN_ENV)).code).toBe('INVALID_PRIORITY');
    expect((await support.updateRequest(c, { status: 'CLOSED' }, ACTOR, db, OPEN_ENV)).code).toBe('NOTE_REQUIRED');
    expect((await support.updateRequest(s, { status: 'CLOSED', resolutionNote: 'Traitée (test).' }, ACTOR, db, OPEN_ENV)).ok).toBe(true);
    expect((await one(sql`SELECT "closedAt" FROM "SupportRequest" WHERE id = ${s}`)).closedAt).not.toBeNull();
    expect((await support.updateRequest(s, { status: 'OPEN' }, ACTOR, db, OPEN_ENV)).ok).toBe(true);
    const reopened = await one(sql`SELECT status, "closedAt", "reopenedAt" FROM "SupportRequest" WHERE id = ${s}`);
    expect(reopened.status).toBe('OPEN'); expect(reopened.closedAt).toBeNull(); expect(reopened.reopenedAt).not.toBeNull();
    // reclassifying a complaint away from COMPLAINT drops its independent routing
    expect((await support.updateRequest(c, { category: 'OTHER' }, ACTOR, db, OPEN_ENV)).ok).toBe(true);
    expect((await one(sql`SELECT "independentRouting" FROM "SupportRequest" WHERE id = ${c}`)).independentRouting).toBe(false);
    await support.updateRequest(c, { category: 'COMPLAINT', independentRouting: true }, ACTOR, db, OPEN_ENV);
    const audit = (await db.execute(sql`SELECT details FROM "AuditLog" WHERE actor = ${ACTOR} AND action = 'SUPPORT_REQUEST_UPDATED' AND entity_id = ${c}`)).rows;
    expect(audit.length).toBeGreaterThanOrEqual(3);
  });

  it('thread: internal notes and reply records are sealed and append-only; reading is journaled without text; a closed request takes no message', async () => {
    const c = ids[1];
    expect((await support.addMessage(c, { visibility: 'INTERNAL', body: 'Appeler la personne lundi (note synthétique)' }, ACTOR, db, OPEN_ENV)).ok).toBe(true);
    expect((await support.addMessage(c, { visibility: 'REPLY', body: 'Réponse envoyée par e-mail (synthétique)' }, ACTOR, db, OPEN_ENV)).ok).toBe(true);
    expect((await support.addMessage(c, { visibility: 'PUBLIC', body: 'x' }, ACTOR, db, OPEN_ENV)).code).toBe('INVALID_VISIBILITY');
    const raw = (await db.execute(sql`SELECT "bodySealed" FROM "SupportMessage" WHERE "requestId" = ${c}`)).rows;
    expect(raw).toHaveLength(2); for (const r of raw) { expect(r.bodySealed.startsWith('v2:')).toBe(true); expect(r.bodySealed).not.toContain('synthétique'); }
    const th = await support.getThread(c, ACTOR, db, OPEN_ENV);
    expect(th.messages.map((m) => [m.visibility, m.body])).toEqual([['INTERNAL', 'Appeler la personne lundi (note synthétique)'], ['REPLY', 'Réponse envoyée par e-mail (synthétique)']]);
    expect(dk.openText(raw[0].bodySealed, { purpose: 'support-request', context: `support-message:${c}` })).toMatch(/synthétique/);
    const journal = (await db.execute(sql`SELECT action, details::text AS d FROM "AuditLog" WHERE actor = ${ACTOR} AND entity_id = ${c} AND action IN ('SUPPORT_MESSAGE_ADDED', 'SUPPORT_THREAD_READ')`)).rows;
    expect(journal.map((j) => j.action).sort()).toEqual(['SUPPORT_MESSAGE_ADDED', 'SUPPORT_MESSAGE_ADDED', 'SUPPORT_THREAD_READ']);
    for (const j of journal) expect(j.d).not.toMatch(/synthétique|Appeler/);
    await expect(db.execute(sql`UPDATE "SupportMessage" SET visibility = 'INTERNAL' WHERE "requestId" = ${c}`)).rejects.toThrow();
    expect((await support.updateRequest(c, { status: 'CLOSED', resolutionNote: 'Close (test).' }, ACTOR, db, OPEN_ENV)).ok).toBe(true);
    expect((await support.addMessage(c, { visibility: 'INTERNAL', body: 'après clôture' }, ACTOR, db, OPEN_ENV)).code).toBe('REQUEST_CLOSED');
  });

  it('AUD-401: a thread keeps the order written even when messages are appended within the same millisecond', async () => {
    const r = await support.createRequest({ category: 'OTHER', message: 'Demande de test synthétique (ordre du fil)', contact: 'x@example.test' }, db, OPEN_ENV);
    expect(r.ok).toBe(true); ids.push(r.id);
    const bodies = Array.from({ length: 12 }, (_, i) => `Message ${i + 1} (synthétique)`);
    for (const [i, body] of bodies.entries()) expect((await support.addMessage(r.id, { visibility: i % 2 ? 'REPLY' : 'INTERNAL', body }, ACTOR, db, OPEN_ENV)).ok).toBe(true);
    const at = (await db.execute(sql`SELECT "createdAt" AS t FROM "SupportMessage" WHERE "requestId" = ${r.id} ORDER BY "createdAt"`)).rows.map((x) => new Date(x.t).getTime());
    expect(new Set(at).size, 'every message has its own instant').toBe(bodies.length);
    expect((await support.getThread(r.id, ACTOR, db, OPEN_ENV)).messages.map((m) => m.body)).toEqual(bodies);
  });

  it('notice ledger: the three R11 kinds are recorded on a 0067 database; a notice without an appointment is skipped and counted (NO_APPOINTMENT)', async () => {
    const ap = 'r11t-ap-' + TS;
    const before = notices.ledgerSkipCounts();
    for (const k of ['REQUEST_UPDATE', 'WAITLIST_OFFER', 'WAITLIST_UPDATE']) await notices.recordNotice(ap, k, 'citizen', 'email', 'TEST_RECORDED', db);
    await notices.recordNotice(null, 'WAITLIST_UPDATE', 'structure', 'in_app', 'DELIVERED', db);
    const kinds = (await db.execute(sql`SELECT kind FROM "AppointmentNotice" WHERE "appointmentId" = ${ap} ORDER BY kind`)).rows.map((r) => r.kind);
    expect(kinds).toEqual(['REQUEST_UPDATE', 'WAITLIST_OFFER', 'WAITLIST_UPDATE']);
    const after = notices.ledgerSkipCounts(); const d = (k) => (after[k] || 0) - (before[k] || 0);
    expect(d('WAITLIST_UPDATE:NO_APPOINTMENT')).toBe(1);
    for (const k of ['REQUEST_UPDATE', 'WAITLIST_OFFER', 'WAITLIST_UPDATE']) { expect(d(`${k}:UNKNOWN_KIND`)).toBe(0); expect(d(`${k}:MIGRATION_0067_NOT_APPLIED`)).toBe(0); }
  });
});
