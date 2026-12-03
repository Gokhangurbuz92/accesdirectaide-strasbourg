/**
 * R12 S2 (support AIPD risk S2) on REAL PostgreSQL — the deadlines of support and rights requests for a single-operator platform, without a migration:
 *   items       open DSRs (DELETE) and — only with support.tickets served — open support requests, one month from receipt; the objection's queue entry once
 *   watchdog    one digest per newly reached threshold, nothing recorded when the provider did not take it, nothing sent twice; references and dates only
 *   extension   art. 12(3): statutory only, before the first month ends, once; the person is told FIRST (citizen e-mail in their language / the support
 *               contact + a REPLY in the thread / « informed otherwise » for a telephone); no notice → no extension; the person's own view shows the new
 *               date and the reason; the admin DSR list shows the extended date
 *   absence     a planned absence is refused while a rights request falls due before the return; an unplanned one is recorded with warnings; the public
 *               availability says so; clearing it ends it; the ops overview counts
 * Synthetic data only; skipped without DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const ACTOR = `r12s2-adm-${TS}@example.test`;
const OPEN_ENV = { ADA_CAPABILITY_ENFORCEMENT: '1', ADA_CAPABILITIES_OPEN: 'support.tickets', ALERT_EMAIL: `ops-${TS}@example.test` };
const CLOSED_ENV = { VERCEL_ENV: 'production', ADA_CAPABILITIES_OPEN: '' };
const DAY = 86_400_000;
const NOW = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate(), 10, 0, 0));
const ago = (d) => new Date(NOW.getTime() - d * DAY);
const U = { id: `r12s2-u-${TS}`, email: `r12s2-u-${TS}@example.test` };
const ID = { dsr: `r12s2-dsr-${TS}`, dsrOld: `r12s2-dsr-old-${TS}`, dsrFail: `r12s2-dsr-fail-${TS}`, pEmail: null, pPhone: null, pNone: null, other: null };
const accepted = async () => ({ outcome: 'PROVIDER_ACCEPTED', delivered: true });
const refused = async () => ({ outcome: 'NOT_DELIVERED', delivered: false });

describe.skipIf(!hasDatabase)('R12 S2: request deadlines, art. 12(3) extension, operator absence (real DB)', () => {
  let db, svc, support, features, ops;
  const one = async (q) => (await db.execute(q)).rows[0];
  const ours = () => Object.values(ID).filter(Boolean);
  const mine = (items) => items.filter((i) => ours().includes(i.id));

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    svc = await import('../../api/_services/request-deadlines.js'); support = await import('../../api/_services/support.js');
    features = await import('../../api/_utils/schema-features.js'); ops = await import('../../api/_services/ops-overview.js');
    features.forgetSupportTicketSchema(db);
    await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${U.id}, ${U.email}, 'x', NOW(), NOW())`);
    const dsr = (id, d) => db.execute(sql`INSERT INTO "DSRRequest" (id, "subjectType", "subjectId", "requestType", status, "executionMode", "affectedDomains", "createdAt")
      VALUES (${id}, 'CITIZEN_USER', ${U.id}, 'DELETE', 'IN_REVIEW', 'HUMAN_REVIEW_REQUIRED', '[]'::jsonb, ${ago(d)})`);
    await dsr(ID.dsr, 24); await dsr(ID.dsrOld, 40); await dsr(ID.dsrFail, 20);
    const mk = async (category, contact, d) => {
      const r = await support.createRequest({ category, message: `Demande synthétique ${TS} ${category}`, contact }, db, OPEN_ENV);
      expect(r.ok).toBe(true);
      await db.execute(sql`UPDATE "SupportRequest" SET "createdAt" = ${ago(d)} WHERE id = ${r.id}`);
      return r.id;
    };
    ID.pEmail = await mk('PRIVACY', `p-${TS}@example.test`, 26);
    ID.pPhone = await mk('PRIVACY', '03 88 00 00 00', 26);
    ID.pNone = await mk('PRIVACY', '', 26);
    ID.other = await mk('OTHER', `o-${TS}@example.test`, 35);
  }, 60000);
  afterAll(async () => {
    if (!db) return;
    const keys = ours().flatMap((id) => [`DSR:${id}`, `SUPPORT:${id}`]);
    for (const k of keys) await db.execute(sql`DELETE FROM "AuditLog" WHERE entity = 'RequestDeadline' AND entity_id = ${k}`).catch(() => {});
    await db.execute(sql`DELETE FROM "AuditLog" WHERE actor = ${ACTOR} OR actor_id = ${ACTOR}`).catch(() => {});
    for (const id of [ID.pEmail, ID.pPhone, ID.pNone, ID.other].filter(Boolean)) {
      await db.execute(sql`DELETE FROM "SupportMessage" WHERE "requestId" = ${id}`).catch(() => {});   // append-only trigger: deletion with the request is allowed (E9b)
      await db.execute(sql`DELETE FROM "SupportRequest" WHERE id = ${id}`).catch(() => {});
    }
    for (const id of [ID.dsr, ID.dsrOld, ID.dsrFail]) await db.execute(sql`DELETE FROM "DSRRequest" WHERE id = ${id}`).catch(() => {});
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id = ${U.id}`).catch(() => {});
  });

  it('lists open DSRs and — with support.tickets served — open support requests, due one month after receipt; statutory = rights requests', async () => {
    const items = mine(await svc.listOpenItems(db, { env: OPEN_ENV, now: NOW }));
    expect(items.map((i) => i.id).sort()).toEqual(ours().sort());
    const d = items.find((i) => i.id === ID.dsr);
    expect(d).toMatchObject({ kind: 'DSR', category: 'DELETE', statutory: true, extended: false, canExtend: true, overdue: false });
    expect(d.dueAt).toBe(svc.deadlineOf(ago(24), undefined, NOW).dueAt);
    expect(items.find((i) => i.id === ID.dsrOld)).toMatchObject({ overdue: true, threshold: 'OVERDUE', canExtend: false });
    expect(items.find((i) => i.id === ID.other)).toMatchObject({ kind: 'SUPPORT', statutory: false, canExtend: false, threshold: 'OVERDUE' });
    expect(items.find((i) => i.id === ID.pEmail).reference).toMatch(/^S-[0-9A-HJKMNP-TV-Z]{10}$/);
    // capability closed: the support part is a no-op, the DSRs stay watched
    const closed = mine(await svc.listOpenItems(db, { env: CLOSED_ENV, now: NOW }));
    expect(closed.map((i) => i.kind)).toEqual(['DSR', 'DSR', 'DSR']);
  });

  it('watchdog: a digest the provider refused records nothing; once taken, each threshold is alerted once; no message or contact in it', async () => {
    const sent = [];
    const r0 = await svc.runDeadlineWatch({ db, env: OPEN_ENV, now: NOW, send: async (m) => { sent.push(m); return refused(); } });
    expect(r0.deadlineDigest).toBe('NOT_DELIVERED');
    expect((await one(sql`SELECT count(*)::int AS n FROM "AuditLog" WHERE action = ${svc.ALERT_ACTION} AND entity_id = ${'DSR:' + ID.dsr}`)).n).toBe(0);
    const r1 = await svc.runDeadlineWatch({ db, env: OPEN_ENV, now: NOW, send: async (m) => { sent.push(m); return accepted(); } });
    expect(r1).toMatchObject({ deadlineWatch: 'RAN', deadlineDigest: 'SENT' });
    const mail = sent[1];
    expect(mail.to).toBe(OPEN_ENV.ALERT_EMAIL);
    expect(mail.category).toBe('ops-deadline-digest');
    expect(mail.text).toContain(ID.dsr);
    expect(mail.text).toContain(`ÉCHÉANCE DÉPASSÉE · ${ID.dsrOld}`);
    expect(mail.text).not.toContain(`p-${TS}@example.test`); expect(mail.text).not.toContain('Demande synthétique'); expect(mail.text).not.toContain(U.email);
    expect((await one(sql`SELECT details AS d FROM "AuditLog" WHERE action = ${svc.ALERT_ACTION} AND entity_id = ${'DSR:' + ID.dsr}`)).d).toMatchObject({ kind: 'DSR', threshold: 'D10' });
    const r2 = await svc.runDeadlineWatch({ db, env: OPEN_ENV, now: new Date(NOW.getTime() + 3600_000), send: async (m) => { sent.push(m); return accepted(); } });
    expect(r2.deadlineDigest).toBe('NONE'); expect(sent).toHaveLength(2);
    // the next threshold (D-5) is a new alert
    const later = new Date(NOW.getTime() + 2 * DAY);
    const r3 = await svc.runDeadlineWatch({ db, env: OPEN_ENV, now: later, send: async (m) => { sent.push(m); return accepted(); } });
    expect(r3.deadlineDigest).toBe('SENT'); expect(sent[2].text).toContain(`J-5 · ${ID.dsr}`);
  });

  it('extension of a DSR: the person is e-mailed first (their language, reason, new date), then it is recorded; their view and the admin list follow', async () => {
    const sent = [];
    expect((await svc.extendDeadline({ kind: 'SUPPORT', id: ID.other, months: 1, reason: 'Raison synthétique suffisamment longue.' }, ACTOR, { db, env: OPEN_ENV, now: NOW, sendMail: accepted })).code).toBe('NOT_STATUTORY');
    expect((await svc.extendDeadline({ kind: 'DSR', id: ID.dsrOld, months: 2, reason: 'Raison synthétique suffisamment longue.' }, ACTOR, { db, env: OPEN_ENV, now: NOW, sendMail: accepted })).code).toBe('FIRST_MONTH_PASSED');
    const fail = await svc.extendDeadline({ kind: 'DSR', id: ID.dsrFail, months: 2, reason: 'Raison synthétique suffisamment longue.' }, ACTOR, { db, env: OPEN_ENV, now: NOW, sendMail: refused });
    expect(fail).toMatchObject({ ok: false, status: 503, code: 'NOTICE_NOT_DELIVERED' });
    expect((await svc.extensionsFor(db, [`DSR:${ID.dsrFail}`])).size).toBe(0);
    const reason = 'Votre demande concerne des données tenues par plusieurs structures.';
    const out = await svc.extendDeadline({ kind: 'DSR', id: ID.dsr, months: 2, reason }, ACTOR, { db, env: OPEN_ENV, now: NOW, sendMail: async (m) => { sent.push(m); return accepted(); } });
    expect(out).toMatchObject({ ok: true, item: { kind: 'DSR', id: ID.dsr, months: 2, notice: 'PROVIDER_ACCEPTED' } });
    expect(sent[0]).toMatchObject({ to: U.email, category: 'rights-extension', subject: 'Prolongation du délai de réponse à votre demande - Accès Direct Aide' });
    expect(sent[0].text).toContain(`Raison de cette prolongation : ${reason}`); expect(sent[0].text).toContain('prolongé de 2 mois');
    const row = await one(sql`SELECT actor, ip_hash, details AS d FROM "AuditLog" WHERE action = ${svc.EXTENSION_ACTION} AND entity_id = ${'DSR:' + ID.dsr}`);
    expect(row).toMatchObject({ actor: ACTOR, ip_hash: 'ADMIN_MFA', d: { months: 2, reason, notice: 'PROVIDER_ACCEPTED' } });
    const view = await svc.personDeadline(db, ID.dsr, ago(24), NOW);
    expect(view).toEqual({ dueAt: out.item.dueAt, extended: true, extensionReason: reason });
    expect(Date.parse(out.item.dueAt) - Date.parse(out.item.firstDueAt)).toBeGreaterThan(58 * DAY);
    expect((await svc.extendDeadline({ kind: 'DSR', id: ID.dsr, months: 1, reason }, ACTOR, { db, env: OPEN_ENV, now: NOW, sendMail: accepted })).code).toBe('ALREADY_EXTENDED');
    const it = mine(await svc.listOpenItems(db, { env: OPEN_ENV, now: NOW })).find((i) => i.id === ID.dsr);
    expect(it).toMatchObject({ extended: true, extendedMonths: 2, dueAt: out.item.dueAt, canExtend: false });
    const { listOpenErasures } = await import('../../api/_services/dsr-erasure-review.js');
    expect((await listOpenErasures(db)).requests.find((r) => r.id === ID.dsr)).toMatchObject({ dueAt: out.item.dueAt, extended: true, overdue: false });
  });

  it('extension of a support PRIVACY request: e-mail to the contact + REPLY in the thread; a telephone needs « informed otherwise »; no contact → refused', async () => {
    const sent = [];
    const reason = 'Le traitement demande de rassembler plusieurs éléments techniques.';
    const a = await svc.extendDeadline({ kind: 'SUPPORT', id: ID.pEmail, months: 1, reason }, ACTOR, { db, env: OPEN_ENV, now: NOW, sendMail: async (m) => { sent.push(m); return accepted(); } });
    expect(a.ok).toBe(true); expect(sent[0]).toMatchObject({ to: `p-${TS}@example.test`, category: 'support-extension' });
    const thread = await support.getThread(ID.pEmail, ACTOR, db, OPEN_ENV);
    expect(thread.messages).toHaveLength(1); expect(thread.messages[0]).toMatchObject({ visibility: 'REPLY', author: ACTOR }); expect(thread.messages[0].body).toContain(reason);
    const p1 = await svc.extendDeadline({ kind: 'SUPPORT', id: ID.pPhone, months: 1, reason }, ACTOR, { db, env: OPEN_ENV, now: NOW, sendMail: accepted });
    expect(p1).toMatchObject({ ok: false, status: 409, code: 'INFORM_OTHERWISE' }); expect(p1.noticeText).toContain('prolongé de 1 mois');
    const p2 = await svc.extendDeadline({ kind: 'SUPPORT', id: ID.pPhone, months: 1, reason, informedOtherwise: true }, ACTOR, { db, env: OPEN_ENV, now: NOW, sendMail: accepted });
    expect(p2).toMatchObject({ ok: true, item: { notice: 'INFORMED_BY_OPERATOR' } });
    expect((await svc.extendDeadline({ kind: 'SUPPORT', id: ID.pNone, months: 1, reason }, ACTOR, { db, env: OPEN_ENV, now: NOW, sendMail: accepted })).code).toBe('NO_CONTACT');
  });

  it('absence: planned refused while a rights request falls due before the return; unplanned recorded; the public notice; cleared', async () => {
    const dueOfFail = mine(await svc.listOpenItems(db, { env: OPEN_ENV, now: NOW })).find((i) => i.id === ID.dsrFail).dueAt.slice(0, 10);
    const today = NOW.toISOString().slice(0, 10);
    const refusedPlan = await svc.setAbsence({ from: today, until: dueOfFail, planned: true }, ACTOR, { db, env: OPEN_ENV, now: NOW });
    expect(refusedPlan).toMatchObject({ ok: false, status: 409, code: 'ABSENCE_CONFLICTS' });
    expect(refusedPlan.conflicts.map((c) => c.id)).toEqual(expect.arrayContaining([ID.dsrFail, ID.dsrOld]));
    expect(refusedPlan.conflicts.map((c) => c.id)).not.toContain(ID.dsr);   // extended: due after the return
    expect(refusedPlan.internal.map((c) => c.id)).toContain(ID.other);
    expect(Object.keys(refusedPlan.conflicts[0]).sort()).toEqual(['canExtend', 'category', 'dueAt', 'extended', 'id', 'kind', 'reference']);
    expect(await svc.readAbsence(db, NOW)).toBe(null);
    const until = new Date(NOW.getTime() + 40 * DAY).toISOString().slice(0, 10);
    const u = await svc.setAbsence({ from: today, until, planned: false }, ACTOR, { db, env: OPEN_ENV, now: NOW });
    expect(u.ok).toBe(true); expect(u.absence).toMatchObject({ from: today, until, planned: false, active: true });
    expect(u.warnings.blocking.map((c) => c.id)).toContain(ID.dsrFail);
    const pub = await svc.publicAvailability({ db, env: OPEN_ENV, now: NOW, fresh: true });
    expect(pub).toMatchObject({ absence: { until, planned: false }, dueBeforeReturn: true, delayed: true });   // a rights request (dsrOld) is overdue
    expect(JSON.stringify(pub)).not.toMatch(/r12s2|example\.test/);
    const o = await ops.buildOpsOverview({ db, kv: { get: async () => null }, env: OPEN_ENV, now: NOW });
    expect(o.deadlines).toMatchObject({ state: 'DEGRADED', reason: 'OVERDUE', absence: { until, active: true } });
    expect(o.deadlines.counts.overdue).toBeGreaterThanOrEqual(2);
    expect(o.nextActions.map((a) => a.item)).toContain('request-deadlines');
    expect((await svc.clearAbsence(ACTOR, { db })).ok).toBe(true);
    expect(await svc.readAbsence(db, NOW)).toBe(null);
    expect((await one(sql`SELECT count(*)::int AS n FROM "AuditLog" WHERE entity = 'OperatorAbsence' AND actor = ${ACTOR}`)).n).toBe(2);
  });
});
