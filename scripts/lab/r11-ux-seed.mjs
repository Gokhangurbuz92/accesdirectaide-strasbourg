#!/usr/bin/env node
/**
 * R11 UX / accessibility review — a minimal SYNTHETIC R11 layer on top of the fictional « CDGG Conseil » pilot (scripts/lab/seed-cdgg-conseil.mjs seed),
 * so every R11 screen renders with content instead of only its empty state: an accompaniment (intake → follow-up proposal accepted by the person → goal,
 * tasks, contact, démarche), a case document (draft + finalised + shared for acknowledgement), a collective action, an anonymous reception count, an
 * organisation template applied, two « Mon plan d'action » steps, a support ticket. Every write goes through the REAL API of the running LAB server (--base,
 * e2e-r47/journeys/serve.mjs; capability enforcement OFF as in a development LAB), so the stored rows are exactly what the product writes. Idempotent enough for a disposable DB: run
 * it once on a fresh one. Ids « r11ux- », addresses …@example.test, texts « synthétique ».
 *
 *   DATABASE_URL=postgres://ada_test@127.0.0.1:55434/ada_hux_<…>_test ADA_PUBLIC_CONTENT_MODE=lab MAILER_PROVIDER=test \
 *     node --import tsx scripts/lab/r11-ux-seed.mjs [--base http://127.0.0.1:4175] [--out <file>]
 * Refuses anything but a loopback *_test database, a non-production profile, and ADA_CAPABILITY_ENFORCEMENT set.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

const u = new URL(process.env.DATABASE_URL || 'postgres://none/none');
if (!['127.0.0.1', 'localhost'].includes(u.hostname) || !u.pathname.endsWith('_test')) { console.error('refusing: loopback *_test database only'); process.exit(3); }
if (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production' || process.env.VERCEL_ENV === 'preview') { console.error('refusing: production profile'); process.exit(3); }
if (process.env.ADA_CAPABILITY_ENFORCEMENT) { console.error('refusing: this seed is for an enforcement-OFF LAB'); process.exit(3); }
const baseIdx = process.argv.indexOf('--base'); const BASE = baseIdx > 0 ? process.argv[baseIdx + 1] : 'http://127.0.0.1:4175';   // a flag, not an environment variable
if (/:3000\b/.test(BASE)) { console.error('refusing: port 3000 is the owner LAB'); process.exit(3); }
const outIdx = process.argv.indexOf('--out'); const out = outIdx > 0 ? process.argv[outIdx + 1] : null;

const { sql } = await import('drizzle-orm');
const { db } = await import('../../src/db/index.js');
const { signProToken } = await import('../../api/_utils/auth.js');
const userAuth = await import('../../api/_utils/user-auth.js');

const CSRF = crypto.randomUUID();
const key = () => crypto.randomUUID();
const day = (n, h = 0) => new Date(Date.now() + n * 864e5 + h * 3600e3).toISOString();
const row = async (q) => (await db.execute(q)).rows[0];
const pros = {};
for (const id of ['lab-cdgg-admin', 'lab-cdgg-p1', 'lab-cdgg-p2']) {
  const r = await row(sql`SELECT id, email, role, "structureId" FROM "ProUser" WHERE id = ${id}`);
  if (!r) { console.error('run scripts/lab/seed-cdgg-conseil.mjs seed first'); process.exit(4); }
  pros[id] = signProToken(r, { mfa: true });
}
const cit = { client: await row(sql`SELECT id, email FROM "CitizenUser" WHERE id = 'lab-cdgg-cit-client'`), second: await row(sql`SELECT id, email FROM "CitizenUser" WHERE id = 'lab-cdgg-cit-second'`) };

let n = 0;
/** one request to the running LAB server (BASE: e2e-r47/journeys/serve.mjs, the REAL api/index.js); `pro` = a professional id (Bearer), `citizen` = a
 * citizen row (session cookie + CSRF double-submit); each request from its own RFC 5737 address (the per-address limits stay active) */
async function call(method, url, { pro, citizen, body } = {}) {
  n += 1;
  const headers = { origin: BASE, 'x-forwarded-for': `192.0.2.${(n % 250) + 1}`, 'content-type': 'application/json', cookie: `__csrf=${CSRF}`, 'x-csrf-token': CSRF };
  if (pro) headers.authorization = `Bearer ${pros[pro]}`;
  if (citizen) headers.cookie = `${userAuth.buildUserSessionCookie(userAuth.signUserSessionToken({ userId: citizen.id, email: citizen.email })).split(';')[0]}; __csrf=${CSRF}`;
  const r = await fetch(`${BASE}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { json = text.slice(0, 200); }
  return { statusCode: r.status, body: json };
}
const results = {};
const step = async (name, fn) => {
  try { const r = await fn(); const ok = r && r.statusCode < 300; results[name] = ok ? 'ok' : `${r?.statusCode} ${JSON.stringify(r?.body).slice(0, 160)}`; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : ` → ${results[name]}`}`); return r?.body; }
  catch (e) { results[name] = `error ${e?.message}`; console.log(`FAIL ${name} → ${e?.message}`); return null; }
};

// appointments of the two synthetic citizens with the pilot (past: the intake source; future: preparation / waiting list views)
const appts = { a1: 'r11ux-appt-1', a2: 'r11ux-appt-2', f1: 'r11ux-appt-f1' };
for (const [id, citizen, days, status] of [[appts.a1, cit.client, -1, 'done'], [appts.a2, cit.second, -2, 'done'], [appts.f1, cit.client, 3, 'confirmed']]) {
  await db.execute(sql`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "citizenUserId", "citizenEmailSnapshot", "createdByProUserId", mode, "updatedAt")
    VALUES (${id}, 'lab-cdgg-conseil', 'lab-cdgg-svc-demarches', NOW() + make_interval(days => ${days}), NOW() + make_interval(days => ${days}) + interval '30 minutes', ${status},
      'Personne synthétique', ${citizen.id}, ${citizen.email}, 'lab-cdgg-p1', 'IN_PERSON', NOW()) ON CONFLICT (id) DO NOTHING`);
}

// 0. the synthetic catalogue (e2e-r47/quality/seed.mjs) stores the audience as a code (« tout_public »); the real directory stores the producer's label
//    (« Tout public », data·inclusion / Annuaire): give the synthetic places the real shape, so a raw code on screen is a product defect, not seed noise
await db.execute(sql`UPDATE "Structure" SET publics_accueillis = ARRAY['Tout public'] WHERE id LIKE 'r47q-str-%' AND publics_accueillis = ARRAY['tout_public']`);
// 1. accompaniment: intake → follow-up proposed → accepted in Mon Espace → plan, tasks, contact, démarche
const intake = await step('casework intake (follow-up proposed)', () => call('POST', '/api/pro/casework', { pro: 'lab-cdgg-p1', body: { action: 'intake', appointmentId: appts.a1, idempotencyKey: key(), channel: 'IN_PERSON',
  purposeCode: 'HOUSING', nextStep: 'FOLLOW_UP_PROPOSED', summary: 'Premier entretien synthétique : recherche de logement.', sharedItems: ['MEETING_RECORDS', 'PLAN_AND_GOALS'], personInChargeId: 'lab-cdgg-p1', followUpAt: day(7) } }));
await step('casework intake (one-off)', () => call('POST', '/api/pro/casework', { pro: 'lab-cdgg-p2', body: { action: 'intake', appointmentId: appts.a2, idempotencyKey: key(), channel: 'PHONE', purposeCode: 'ADMIN_HELP',
  nextStep: 'ONE_OFF_INTERVENTION', summary: 'Aide synthétique pour un formulaire.' } }));
const caseId = intake?.caseId; const episodeId = intake?.episode?.id;
if (caseId) {
  if (episodeId) await step('citizen accepts the accompaniment', () => call('POST', '/api/citizen/accompaniments', { citizen: cit.client, body: { action: 'decide', episodeId, decision: 'accept' } }));
  await step('goal', () => call('POST', '/api/pro/casework', { pro: 'lab-cdgg-p1', body: { action: 'goal', caseId, label: 'Trouver un logement adapté (synthétique)', status: 'ACTIVE', dueAt: day(60), domainCode: 'logement' } }));
  await step('goal 2', () => call('POST', '/api/pro/casework', { pro: 'lab-cdgg-p1', body: { action: 'goal', caseId, label: 'Mettre à jour les droits CAF (synthétique)', status: 'ACTIVE', dueAt: day(30), domainCode: 'droits' } }));
  await step('task', () => call('POST', '/api/pro/casework', { pro: 'lab-cdgg-p1', body: { action: 'task_create', caseId, taskTypeCode: 'OTHER', detail: 'Rappeler la personne (synthétique)', dueAt: day(2) } }));
  await step('contact', () => call('POST', '/api/pro/casework', { pro: 'lab-cdgg-p1', body: { action: 'contact', caseId, channel: 'PHONE', summary: 'Appel synthétique : rendez-vous confirmé.' } }));
  const dem = await row(sql`SELECT id FROM "Demarche" WHERE id LIKE 'r47q-dem-%' ORDER BY id LIMIT 1`);
  if (dem) await step('démarche', () => call('POST', '/api/pro/casework', { pro: 'lab-cdgg-p1', body: { action: 'demarche', caseId, catalogue: 'demarche', refId: dem.id, valueCode: 'SUBMITTED_BY_PERSON' } }));
  // 2. documents: a finalised citizen-facing summary shared for acknowledgement, an internal draft
  const d1 = await step('document create (accompaniment agreement)', () => call('POST', '/api/pro/case-documents', { pro: 'lab-cdgg-p1', body: { action: 'create', caseId, templateKey: 'accord_accompagnement', audience: 'CITIZEN', language: 'fr', idempotencyKey: key() } }));
  if (d1?.versionId) {
    const v = await call('GET', `/api/pro/case-documents?view=version&id=${d1.versionId}`, { pro: 'lab-cdgg-p1' });
    await step('document save draft', () => call('POST', '/api/pro/case-documents', { pro: 'lab-cdgg-p1', body: { action: 'save_draft', versionId: d1.versionId, expectedUpdatedAt: v.body?.version?.updatedAt,
      answers: { document_date: { value: new Date().toISOString().slice(0, 10) }, author_line: { value: 'Conseillère sociale (synthétique)' }, agreement_scope: { value: 'Aide synthétique au logement et aux démarches' }, agreement_duration: { value: 'P6M' } } } }));
    await step('document finalise', () => call('POST', '/api/pro/case-documents', { pro: 'lab-cdgg-p1', body: { action: 'finalise', versionId: d1.versionId, acknowledgeStale: true } }));
    await step('document share', () => call('POST', '/api/pro/case-documents', { pro: 'lab-cdgg-p1', body: { action: 'share', versionId: d1.versionId, purposeCode: 'FOR_YOUR_RECORDS', expiresInDays: 30 } }));
    await step('document request acknowledgement', () => call('POST', '/api/pro/case-documents', { pro: 'lab-cdgg-p1', body: { action: 'request_ack', versionId: d1.versionId, intent: 'AGREE_CONTENT', signers: [{ kind: 'CITIZEN' }, { kind: 'PROFESSIONAL', proUserId: 'lab-cdgg-p1' }] } }));
    results.versionId = d1.versionId;
  }
  await step('document create (internal note draft)', () => call('POST', '/api/pro/case-documents', { pro: 'lab-cdgg-p1', body: { action: 'create', caseId, templateKey: 'note_suivi', audience: 'INTERNAL', idempotencyKey: key() } }));
  results.caseId = caseId;
}
// 3. collective action (published) and an anonymous reception count
const coll = await step('collective create', () => call('POST', '/api/pro/collective', { pro: 'lab-cdgg-admin', body: { action: 'create', programmeCode: 'BUDGET', registrationMode: 'ONLINE', title: 'Atelier budget du foyer (synthétique)',
  summary: 'Un atelier collectif synthétique pour préparer son budget mensuel.', body: 'Programme synthétique : repérer les dépenses, préparer un budget, connaître les aides possibles.', startsAt: day(10), endsAt: day(10, 2),
  venueName: 'Salle synthétique', venueAddress: '1 rue Fictive', venueCommune: 'Strasbourg', capacity: 8, accessibilityFeatures: ['STEP_FREE_ACCESS', 'FALC_MATERIALS'] } }));
const collId = coll?.item?.id || coll?.id;
if (collId) await step('collective submit', () => call('POST', '/api/pro/collective', { pro: 'lab-cdgg-admin', body: { action: 'submit', id: collId } }));
await step('reception count', () => call('POST', '/api/pro/reception', { pro: 'lab-cdgg-p1', body: { action: 'count', channel: 'PERMANENCE', purpose: 'ADMIN_HELP', count: 3 } }));
// 4. organisation template (preview → confirmed apply)
const prev = await step('org template preview', () => call('GET', '/api/pro/org?view=preview&key=ccas', { pro: 'lab-cdgg-admin' }));
if (prev?.plan?.hash) await step('org template apply', () => call('POST', '/api/pro/org', { pro: 'lab-cdgg-admin', body: { op: 'template.apply', key: 'ccas', version: prev.plan.templateVersion, hash: prev.plan.hash, confirm: true } }));
// 5. « Mon plan d'action »: two steps for the first citizen
await step('action plan step RSA', () => call('POST', '/api/citizen/parcours', { citizen: cit.client, body: { action: 'add', stepType: 'RSA_DEMANDE' } }));
await step('action plan step logement', () => call('POST', '/api/citizen/parcours', { citizen: cit.client, body: { action: 'add', stepType: 'LOGEMENT_SOCIAL_DEMANDE' } }));
// 6. a support ticket for the administrator's queue
{
  const { createRequest } = await import('../../api/_services/support.js');
  const r = await createRequest({ category: 'ACCESSIBILITY', message: 'Demande synthétique : le contraste d’un bouton est faible.', contact: 'r11ux-support@example.test' });
  results['support ticket'] = r.ok ? 'ok' : r.code; console.log(`${r.ok ? 'OK  ' : 'FAIL'} support ticket`);
}
if (out) fs.writeFileSync(out, JSON.stringify(results, null, 1));
const failed = Object.entries(results).filter(([k, v]) => !['caseId', 'versionId'].includes(k) && v !== 'ok');
console.log(`R11 UX seed: ${Object.keys(results).length - failed.length} ok, ${failed.length} not applied`);
process.exit(0);
