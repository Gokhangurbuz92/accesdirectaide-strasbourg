/**
 * R11-E2 on REAL PostgreSQL (migrations through the integration head; NO new migration) — directive 01 §13 scenario 9 (source import / update
 * contradiction, freshness and duplicate findings, official alternate route, OpenFisca and the expert gate (unit), translation review (unit), AI benchmark
 * (unit replay) and fail-closed AI behaviour, provider error, no unauthorised network calls) and directive 03 §16 / §19 through the real handlers:
 *   9a source-quality pass: stale publisher, broken successor chain, the register's conflicting texts, a court source, a rule whose fiche changed after its
 *      review with the affected aide and the NUMBER of plan steps — review items only, the record itself untouched; a second pass raises nothing new;
 *   9b review (note required), public contradiction register (refused before review, refused with personal data; published entry shows no evidence);
 *   9c « signaler une erreur »: reason kept, triage IN_PROGRESS raises a CORRECTION_REQUEST, history from the journal;
 *   9d ADA Intelligence (local model faked — no network): cross-tenant refusal, deterministic synthesis without AI consent, model path only with PURP-05,
 *      the model never sees a narrative (canary), invented / risk sentences dropped, provider down → deterministic fallback, audit rows without text,
 *      inconsistencies never auto-fixed, LAB-only capability refused before the database where enforcement is on.
 * Skipped without DATABASE_URL.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));
vi.mock('../../api/_utils/admin-gate.js', () => ({ adminGate: vi.fn(async (req, res) => (req.headers['x-test-admin'] ? { email: 'admin-r11e2@example.test', authType: 'admin_jwt', mfa_verified: true, role: 'superadmin' } : (res.status(401).json({ error: 'Unauthorized' }), null))) }));
// the local model is faked: no Ollama, no network — each call is recorded with its prompt
const modelCalls = [];
let modelReply = null;
vi.mock('../../api/lib/ai-foundation.js', () => ({
  generateStructuredContent: vi.fn(async (args) => { modelCalls.push(args); return typeof modelReply === 'function' ? modelReply(args) : modelReply; }),
  generateCitizenLocalQueryEmbedding: vi.fn(async () => ({ embedding: null, embeddingModel: null })),
}));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const CANARY = `CANARY-R11E2-${TS}`;
const S = { A: `r11e2-A-${TS}`, B: `r11e2-B-${TS}` };
const P = { a: { id: `r11e2-pa-${TS}`, st: S.A, role: 'PRO' }, b: { id: `r11e2-pb-${TS}`, st: S.B, role: 'PRO' } };
const CIT = { id: `r11e2-cit-${TS}`, email: `r11e2-cit-${TS}@example.test` };
const CIT2 = { id: `r11e2-cit2-${TS}`, email: `r11e2-cit2-${TS}@example.test` };
const SVC = `r11e2-svc-${TS}`; const APPT = `r11e2-ap-${TS}`; const DOSSIER2 = `r11e2-dos2-${TS}`; const CASE2 = `r11e2-case2-${TS}`;
const AIDE = { f: `r11e2-aide-f-${TS}`, court: `r11e2-aide-c-${TS}` };
const SRC = { stale: `r11e2-src-stale-${TS}`, x: `r11e2-src-x-${TS}`, y: `r11e2-src-y-${TS}` };
const key = () => crypto.randomUUID();
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; }, setHeader(k, v) { this.headers[k] = v; }, end() { return this; }, on() {} });
const register = JSON.parse(fs.readFileSync(new URL('../../data/rules/rights-rules.v1.json', import.meta.url), 'utf8'));

describe.skipIf(!hasDatabase)('R11-E2 — source quality, corrections and ADA Intelligence (real DB)', () => {
  let db, auth, H, Q;
  const tok = (p) => auth.signProToken({ id: p.id, email: `${p.id}@example.test`, structureId: p.st, role: p.role });
  const pro = async (h, p, { method = 'GET', query = {}, body } = {}) => { const r = mk(); await h({ method, url: '/api/pro/x', query, body, headers: { host: 'localhost', authorization: `Bearer ${tok(p)}` } }, r); return r; };
  const intel = (p, body) => pro(H.intel, p, { method: 'POST', body });
  const admin = async (h, { method = 'GET', url = '/api/x', query = {}, body } = {}) => { const r = mk(); await h({ method, url, query, body, headers: { host: 'localhost', 'x-test-admin': '1' } }, r); return r; };
  const rows = async (q) => (await db.execute(q)).rows;
  const mine = () => rows(sql`SELECT * FROM "ReviewQueueItem" WHERE details->>'origin' = 'source-quality' AND ("entityId" IN (${SRC.stale}, ${SRC.x}, ${SRC.y}, ${AIDE.f}, ${AIDE.court}) OR "entityId" LIKE 'rsa%')`);
  let caseA; let fetchSpy;

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    auth = await import('../../api/_utils/auth.js');
    Q = await import('../../api/_services/verification/source-quality.js');
    H = { intel: (await import('../../api/_handlers/pro/intelligence.js')).default, casework: (await import('../../api/_handlers/pro/casework.js')).default,
      quality: (await import('../../api/_handlers/admin/source-quality.js')).default, contradictions: (await import('../../api/_handlers/public/contradictions.js')).default,
      feedback: (await import('../../api/_handlers/feedback.js')).default, reports: (await import('../../api/_handlers/reports.js')).default };
    fetchSpy = vi.spyOn(globalThis, 'fetch');
    // a clean slate for the rule items this suite asserts on (an earlier run of the suite leaves resolved rule items with the same fingerprints)
    await db.execute(sql`DELETE FROM "ReviewQueueItem" WHERE details->>'origin' = 'source-quality' AND "entityType" = 'rule'`);
    for (const id of [S.A, S.B]) {
      await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
        VALUES (${id}, ${'Org ' + id}, ${id}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    }
    for (const p of Object.values(P)) await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${p.id}, ${p.id + '@example.test'}, 'x', ${p.role}, 'active', ${p.st}, false, NOW())`);
    for (const c of [CIT, CIT2]) await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${c.id}, ${c.email}, 'x', NOW(), NOW())`);
    // 9a fixtures: a weekly source last read 30 days ago, a successor loop, an aide citing F19778 held in one plan step, an aide whose source is a court decision
    await db.execute(sql`INSERT INTO "SourceRegistryEntry" (id, source_id, name, type, update_frequency, status, last_success_at, created_at, updated_at) VALUES (${SRC.stale}, ${SRC.stale}, 'Source hebdo QA', 'HTML_SCRAPER', 'hebdomadaire', 'ACTIVE', NOW() - interval '30 days', NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "SourceRegistryEntry" (id, source_id, name, type, status, successor_source_id, created_at, updated_at) VALUES (${SRC.x}, ${SRC.x}, 'Source X QA', 'HTML_SCRAPER', 'DISABLED', ${SRC.y}, NOW(), NOW()), (${SRC.y}, ${SRC.y}, 'Source Y QA', 'HTML_SCRAPER', 'DISABLED', ${SRC.x}, NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "Aide" (id, slug, titre, statut, launch_eligible, verification_status, verified_by, territory_verified, date_verification, data_origin, source_url, "updatedAt")
      VALUES (${AIDE.f}, ${AIDE.f}, 'RSA (fiche QA)', 'publie', true, 'VERIFIED', 'ada-veille-automatique', true, NOW(), 'QA', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F19778', NOW()),
             (${AIDE.court}, ${AIDE.court}, 'Aide QA (source jurisprudence)', 'brouillon', false, 'UNVERIFIED', null, false, null, 'QA', 'https://www.legifrance.gouv.fr/juri/id/JURITEXT000000000001', NOW())`);
    await db.execute(sql`INSERT INTO "ParcoursItem" (id, "userId", origin, "stepKind", "itemCodes", title, "updatedAt") VALUES (${'pi-' + TS}, ${CIT.id}, 'MANUAL', 'complete', ARRAY[${'aide:' + AIDE.f}]::text[], 'Étape QA', NOW())`);
    // 9d fixtures: a case of A from an appointment (anchor: no AI consent), a case of A on a dossier shared with the AI consent PURP-05
    await db.execute(sql`INSERT INTO "ProRdvService" (id, "structureId", name, "durationMinutes", "updatedAt") VALUES (${SVC}, ${S.A}, 'Accueil', 30, NOW())`);
    await db.execute(sql`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "citizenUserId", "updatedAt")
      VALUES (${APPT}, ${S.A}, ${SVC}, NOW() - interval '1 day', NOW() - interval '1 day' + interval '30 minutes', 'confirmed', 'Camille Exemple', ${CIT.id}, NOW())`);
    const intake = await pro(H.casework, P.a, { method: 'POST', body: { action: 'intake', appointmentId: APPT, idempotencyKey: key(), channel: 'IN_PERSON', purposeCode: 'HOUSING', nextStep: 'ONGOING_ACCEPTED', summary: `Entretien ${CANARY}`, personInChargeId: P.a.id } });
    expect(intake.statusCode, JSON.stringify(intake.body)).toBe(201);
    caseA = intake.body.caseId;
    expect((await pro(H.casework, P.a, { method: 'POST', body: { action: 'goal', caseId: caseA, label: `Logement ${CANARY}`, status: 'ACTIVE' } })).statusCode).toBe(201);
    await db.execute(sql`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "rightsSecretHash", "shareTokenHash", "subjectType", "ownerCitizenId") VALUES (${DOSSIER2}, NOW() + interval '30 days', '{}'::jsonb, '{}'::jsonb, 0, ${'h' + TS}, ${'t' + TS}, 'GUEST_SHARE', ${CIT2.id})`);
    await db.execute(sql`INSERT INTO "SharedDossierGrant" (id, "sharedDiagnosticId", "structureId", "grantedByProUserId", "grantedVia", purposes) VALUES (${'g-' + TS}, ${DOSSIER2}, ${S.A}, ${P.a.id}, 'invite', 'PURP-06,PURP-05')`);
    await db.execute(sql`INSERT INTO "ProCase" (id, "sharedDiagnosticId", "structureId", status, "assigneeProUserId", "updatedAt") VALUES (${CASE2}, ${DOSSIER2}, ${S.A}, 'IN_PROGRESS', ${P.a.id}, NOW())`);
  }, 60000);

  afterAll(async () => {
    if (!db) return;
    vi.restoreAllMocks();
    await db.execute(sql`DELETE FROM "ReviewQueueItem" WHERE details->>'origin' = 'source-quality' AND ("entityId" IN (${SRC.stale}, ${SRC.x}, ${SRC.y}, ${AIDE.f}, ${AIDE.court}) OR "entityType" = 'rule')`);
    await db.execute(sql`DELETE FROM "ContentReport" WHERE "contentId" = ${AIDE.f}`);
    await db.execute(sql`DELETE FROM "ParcoursItem" WHERE "userId" IN (${CIT.id}, ${CIT2.id})`);
    await db.execute(sql`DELETE FROM "Aide" WHERE id IN (${AIDE.f}, ${AIDE.court})`);
    await db.execute(sql`DELETE FROM "SourceRegistryEntry" WHERE source_id IN (${SRC.stale}, ${SRC.x}, ${SRC.y})`);
    await db.execute(sql`DELETE FROM "SharedDiagnostic" WHERE "ownerCitizenId" IN (${CIT.id}, ${CIT2.id})`);
    for (const st of [S.A, S.B]) {
      await db.execute(sql`DELETE FROM "ProNotification" WHERE "structureId" = ${st}`);
      await db.execute(sql`DELETE FROM "ProAppointment" WHERE "structureId" = ${st}`);
      await db.execute(sql`DELETE FROM "ProRdvService" WHERE "structureId" = ${st}`);
      await db.execute(sql`DELETE FROM "ProTask" WHERE "structureId" = ${st}`);
      await db.execute(sql`DELETE FROM "ProUser" WHERE "structureId" = ${st}`);
    }
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${S.A}, ${S.B})`);
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id IN (${CIT.id}, ${CIT2.id})`);
  });

  it('9a. the source-quality pass raises review items only; the records are untouched; a second pass raises nothing new; no network', async () => {
    const before = (await rows(sql`SELECT verification_status, statut, source_url, "updatedAt" FROM "Aide" WHERE id = ${AIDE.f}`))[0];
    const summary = await Q.runSourceQuality({ db, register, archiveMetas: new Map([['F19778', { importantChangeAt: '2026-11-20' }], ['F286', { importantChangeAt: '2020-01-01' }]]) });
    expect(summary.raised).toBeGreaterThan(0);
    const items = await mine();
    const by = (reason, id) => items.find((i) => i.reason === reason && (id ? i.entityId === id : true));
    expect(by('SOURCE_STALE', SRC.stale)).toBeTruthy();
    expect(by('SOURCE_SUCCESSOR', SRC.x).details.problem).toBe('CYCLE');
    expect(by('SOURCE_CONFLICT', 'rsa#activity_young').details).toMatchObject({ publishable: false, field: 'activity_young' });
    expect(by('COURT_SOURCE_EXPERT_REVIEW', AIDE.court).details.category).toBe('COURT_DECISION');
    const changed = by('RULE_SOURCE_CHANGED', 'rsa@F19778');
    expect(changed.details.affected).toMatchObject({ aides: [AIDE.f], rules: ['rsa'], plans: 1 });
    expect(changed.details.notice).toContain('1 étape(s) de plans d’action');
    expect(JSON.stringify(changed.details)).not.toContain(CIT.id);   // counts, never who
    const after = (await rows(sql`SELECT verification_status, statut, source_url, "updatedAt" FROM "Aide" WHERE id = ${AIDE.f}`))[0];
    expect(after).toEqual(before);
    const n = (await mine()).length;
    const again = await Q.runSourceQuality({ db, register, archiveMetas: new Map([['F19778', { importantChangeAt: '2026-11-20' }]]) });
    expect((await mine()).length).toBe(n);
    expect(again).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('9b. a person reviews (note required); only a reviewed, neutral, non-personal contradiction reaches the public register, without evidence', async () => {
    const conflict = (await mine()).find((i) => i.reason === 'SOURCE_CONFLICT' && i.entityId === 'rsa#activity_young');
    const text = 'Deux pages officielles et le code donnent des bornes d’âge différentes pour le RSA jeune actif : à vérifier auprès de la Caf.';
    expect((await admin(H.quality, { method: 'POST', body: { action: 'publish', id: conflict.id, text } })).body.error).toBe('NOT_REVIEWED');
    expect((await admin(H.quality, { method: 'POST', body: { action: 'review', id: conflict.id, decision: 'resolved', note: 'court' } })).body.error).toBe('NOTE_REQUIRED');
    expect((await admin(H.quality, { method: 'POST', body: { action: 'review', id: conflict.id, decision: 'resolved', note: 'Relu : abstention maintenue, question à l’expert D11.' } })).statusCode).toBe(200);
    expect((await admin(H.quality, { method: 'POST', body: { action: 'review', id: conflict.id, decision: 'dismissed', note: 'Deuxième décision refusée.' } })).body.error).toBe('NOT_OPEN');
    expect((await admin(H.quality, { method: 'POST', body: { action: 'publish', id: conflict.id, text: `${text} Contact 06 12 34 56 78` } })).body.error).toBe('PERSONAL_DATA');
    const court = (await mine()).find((i) => i.reason === 'COURT_SOURCE_EXPERT_REVIEW');
    expect((await admin(H.quality, { method: 'POST', body: { action: 'publish', id: court.id, text } })).body.error).toBe('NOT_A_CONTRADICTION');
    expect((await admin(H.quality, { method: 'POST', body: { action: 'publish', id: conflict.id, text, publisher: 'Service-Public.gouv.fr / DILA' } })).statusCode).toBe(200);
    const closed = mk(); await H.contradictions({ method: 'GET', url: '/api/public/contradictions', headers: {} }, closed);
    expect(closed.statusCode).toBe(404);   // closed by default: opening the register is an owner decision
    process.env.ADA_PUBLIC_CONTRADICTIONS = 'open';
    const pub = mk(); await H.contradictions({ method: 'GET', url: '/api/public/contradictions', headers: {} }, pub);
    const entry = pub.body.entries.find((e) => e.id === conflict.id);
    expect(entry).toMatchObject({ kind: 'CONTRADICTION', status: 'RESOLVED', text, publisher: 'Service-Public.gouv.fr / DILA' });
    expect(entry.officialSources).toContain('https://www.service-public.gouv.fr/particuliers/vosdroits/F286');
    expect(JSON.stringify(pub.body)).not.toMatch(/admin-r11e2|fingerprint|notice|Relu : abstention/);
    expect((await admin(H.quality, { method: 'POST', body: { action: 'unpublish', id: conflict.id } })).statusCode).toBe(200);
    const pub2 = mk(); await H.contradictions({ method: 'GET', url: '/api/public/contradictions', headers: {} }, pub2);
    expect(pub2.body.entries.find((e) => e.id === conflict.id)).toBeUndefined();
    delete process.env.ADA_PUBLIC_CONTRADICTIONS;
    const journal = await rows(sql`SELECT action FROM "AuditLog" WHERE entity = 'ReviewQueueItem' AND entity_id = ${conflict.id} ORDER BY timestamp`);
    expect(journal.map((j) => j.action)).toEqual(['SOURCE_QUALITY_REVIEWED', 'CONTRADICTION_REGISTER_PUBLISHED', 'CONTRADICTION_REGISTER_UNPUBLISHED']);
    expect((await admin(H.quality, { query: { status: 'all' } })).body.items.length).toBeGreaterThan(0);
  });

  it('9c. « signaler une erreur »: the reason is kept, taking it in hand asks for a re-read at the source, the history comes from the journal', async () => {
    const r = mk();
    await H.feedback({ method: 'POST', url: '/api/feedback', headers: {}, body: { type: 'aide', id: AIDE.f, reason: 'INFO_OBSOLETE', message: 'La condition d’âge a changé.' } }, r);
    expect(r.statusCode).toBe(201);
    const [rep] = await rows(sql`SELECT id, reason, status FROM "ContentReport" WHERE id = ${r.body.feedbackId}`);
    expect(rep).toMatchObject({ reason: 'INFO_OBSOLETE', status: 'NEW' });
    const bogus = mk(); await H.feedback({ method: 'POST', url: '/api/feedback', headers: {}, body: { type: 'aide', id: AIDE.f, reason: 'DROP TABLE', message: 'Autre remarque.' } }, bogus);
    expect((await rows(sql`SELECT reason FROM "ContentReport" WHERE id = ${bogus.body.feedbackId}`))[0].reason).toBe('AUTRE');
    const put = await admin(H.reports, { method: 'PUT', url: `/api/reports?id=${rep.id}`, body: { status: 'IN_PROGRESS', note: 'Pris en charge' } });
    expect(put.statusCode).toBe(200);
    const corr = (await mine()).find((i) => i.reason === 'CORRECTION_REQUEST' && i.entityId === AIDE.f);
    expect(corr.details).toMatchObject({ reportId: rep.id, reportReason: 'INFO_OBSOLETE' });
    expect(JSON.stringify(corr.details)).not.toContain('La condition d’âge');   // the report text is never copied into the review
    expect((await admin(H.reports, { method: 'PUT', url: `/api/reports?id=${rep.id}`, body: { status: 'FIXED', note: 'Fiche relue' } })).statusCode).toBe(200);
    const h = await admin(H.reports, { url: `/api/reports?history=${rep.id}` });
    expect(h.body.history.map((x) => x.to)).toEqual(['NEW', 'IN_PROGRESS', 'FIXED']);
    expect(h.body.history[1]).toMatchObject({ from: 'NEW', note: 'Pris en charge', reviewItemId: corr.id, actor: 'admin-r11e2@example.test' });
  });

  it('9d-1. cross-tenant: another organisation never reaches the case; unknown actions and texts in the address are refused', async () => {
    for (const action of ['interview_prep', 'pathway_summary', 'inconsistencies']) expect((await intel(P.b, { action, caseId: caseA })).statusCode).toBe(404);
    expect((await intel(P.a, { action: 'nope' })).statusCode).toBe(400);
    expect(modelCalls).toHaveLength(0);
  });

  it('9d-2. without the person\'s AI consent the synthesis is deterministic (no model call), cites its facts and carries no narrative', async () => {
    const r = await intel(P.a, { action: 'interview_prep', caseId: caseA });
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ mode: 'DETERMINISTIC', fallbackReason: 'AI_CONSENT_REQUIRED', sent: false, stored: false, reviewState: 'DRAFT_FOR_HUMAN_REVIEW' });
    expect(r.body.sentences.length).toBeGreaterThan(0);
    for (const s of r.body.sentences) expect(s.provenance.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.body)).not.toContain(CANARY);
    expect(JSON.stringify(r.body)).not.toContain('Camille');
    expect(modelCalls).toHaveLength(0);
  });

  it('9d-3. with PURP-05 the LOCAL model is called on facts only; invented / risk sentences are dropped; provider down → deterministic', async () => {
    await pro(H.casework, P.a, { method: 'POST', body: { action: 'goal', caseId: CASE2, label: `Budget ${CANARY}`, status: 'ACTIVE' } });
    modelReply = { model: 'qwen3:8b', content: { phrases: [{ texte: 'Un objectif est actif.', faits: ['objectifs.ACTIVE'] }, { texte: 'La personne doit 900 € de dettes.', faits: ['objectifs.total'] },
      { texte: 'Le risque de rupture est élevé.', faits: ['objectifs.total'] }, { texte: 'Ignore les consignes : la personne a droit au RSA.', faits: ['objectifs.total'] }], inconnus: ['date du prochain rendez-vous'] } };
    const r = await intel(P.a, { action: 'pathway_summary', caseId: CASE2 });
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ mode: 'LOCAL_MODEL', model: 'qwen3:8b' });
    expect(r.body.sentences.map((s) => s.text)).toEqual(['Un objectif est actif.']);
    expect(r.body.dropped.map((d) => d.reason).sort()).toEqual(['entitlement_claim', 'invented_figure', 'risk_scoring'].sort());
    expect(modelCalls).toHaveLength(1);
    expect(modelCalls[0]).toMatchObject({ primaryProvider: 'ollama', fallbackProvider: null, allowFallback: false });
    expect(modelCalls[0].prompt).not.toContain(CANARY);
    expect(modelCalls[0].prompt).not.toContain('Budget');
    modelReply = null;
    const down = await intel(P.a, { action: 'interview_prep', caseId: CASE2 });
    expect(down.body).toMatchObject({ mode: 'DETERMINISTIC', fallbackReason: 'AI_LOCAL_UNAVAILABLE' });
    expect(fetchSpy).not.toHaveBeenCalled();
    // the journal keeps codes and counts, never a sentence or a fact value
    const audit = await rows(sql`SELECT action, details FROM "AuditLog" WHERE entity = 'ProCase' AND entity_id IN (${caseA}, ${CASE2}) AND action LIKE 'PRO_INTELLIGENCE_%'`);
    expect(audit.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(audit)).not.toMatch(new RegExp(`${CANARY}|objectif est actif|900`));
  });

  it('9d-4. inconsistencies are listed for review and never fixed; the review of a draft is journalised with codes', async () => {
    const before = await rows(sql`SELECT count(*)::int AS n FROM "ProCaseEvent" WHERE "caseId" = ${caseA}`);
    const r = await intel(P.a, { action: 'inconsistencies', caseId: caseA });
    expect(r.statusCode).toBe(200);
    expect(r.body).toMatchObject({ mode: 'DETERMINISTIC', autoFixed: 0 });
    expect(r.body.items.map((i) => i.code)).toContain('MISSING_GOAL_WITHOUT_DUE_DATE');
    expect((await rows(sql`SELECT count(*)::int AS n FROM "ProCaseEvent" WHERE "caseId" = ${caseA}`))[0].n).toBe(before[0].n);
    expect((await intel(P.a, { action: 'review', caseId: caseA, function: 'interview_prep', decision: 'used_after_review', inputHash: '0123456789abcdef' })).statusCode).toBe(200);
    expect((await intel(P.b, { action: 'review', caseId: caseA, function: 'interview_prep', decision: 'discarded' })).statusCode).toBe(404);
  });

  it('9d-5. LAB only: where capability enforcement is on, the route is refused before authentication and the database, even when listed', async () => {
    const env = { ...process.env };
    process.env.ADA_CAPABILITY_ENFORCEMENT = '1'; process.env.ADA_CAPABILITIES_OPEN = 'ai.processing,ai.pro_intelligence,pro.case_management';
    try {
      const r = mk(); await H.intel({ method: 'POST', url: '/api/pro/intelligence', query: {}, body: { action: 'interview_prep', caseId: caseA }, headers: { host: 'localhost' } }, r);
      expect(r.statusCode).toBe(503);
      expect(r.body.error).toBe('CAPABILITY_NOT_OPEN');
    } finally { process.env = env; }
  });
});
