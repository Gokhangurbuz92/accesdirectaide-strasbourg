// @ts-nocheck
/**
 * R12 (owner decision 02/12/2026, D-2026-12-02-01 §1 « The applicable basis must be established before an organisation processes real personal data. Do
 * not use a blanket legal basis » and §2 Decision 1 / Decision 2 C) — the technical gate of the controller's legal-basis declaration.
 *
 *   requireLegalBasis(ctx, capability, { protectedMode })   Pilotage and Sélections call it before any real use: no declaration for this structure and
 *       capability → 403 LEGAL_BASIS_NOT_RECORDED; a PROTECTED selection without the art. 9(2) condition → 403 LEGAL_BASIS_ART9_NOT_RECORDED. Fail closed: a
 *       database without the table (before 0071) or a read error is « not recorded ». D0303 (03/12/2026): a declaration whose accepted structure conditions
 *       and annex 2E are not the current versions → 403 LEGAL_BASIS_TERMS_NOT_ACCEPTED (checked before the art. 9 condition).
 *   listDeclarations(ctx)       the structure's declarations (any active member: the console says what is missing and who can record it)
 *   recordDeclaration(ctx, b)   a structure administrator (the controller's representative) records or updates one; ADA never approves it. Refused 503
 *       TERMS_NOT_IN_FORCE while neither Sélections nor Pilotage is open, or while the approved legal set does not put in force the conditions-structures
 *       version it accepts (RC-05; R12 AIPD review: the accepted texts are not in force yet). It must
 *       accept, for the structure, the current conditions-structures and annex 2E ({ conditionsVersion, annexVersion } equal to the current versions),
 *       stored with the accepting administrator and the date (audit D0212 « Corrections needed » 3b). For Sélections it
 *                               may carry the structure's documented SHORTER retention of selections linked to a case (linkedRetentionDays 30–730 + the
 *                               reference of its policy; R12 SEL2), kept in Structure.settings_json[LINKED_RETENTION_KEY] and applied by the purge step
 *                               orientationBasketsLinkedLastContactDeleted; a declaration without it brings back the default (730 days).
 * Table "StructureLegalBasis" (migration 0071). The handler journalises every recording (AuditLog LEGAL_BASIS_DECLARED, api/_handlers/pro/legal-basis.js).
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { ANNEX_2E_VERSION, ART9_CONDITIONS, DECLARABLE_CAPABILITIES, LEGAL_BASES, LEGAL_BASIS_TEXT_VERSION, LINKED_RETENTION_KEY, LINKED_RETENTION_MAX_DAYS, LINKED_RETENTION_MIN_DAYS,
  REFERENCE_MAX, REFERENCE_MIN, STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION } from '../../src/config/legalBasis.js';
import { LEGAL_DRAFT_VERSIONS, approvedVersionOf } from '../../src/config/legal-drafts.js';
import { activeMemberSql } from '../_utils/share-access.js';
import { capabilityOpen } from '../_utils/capabilities.js';
import { PII } from './pilot-measures.js';

export const LEGAL_BASIS_NOT_RECORDED = 'LEGAL_BASIS_NOT_RECORDED';   // = LEGAL_BASIS_CODES[0] of src/config/legalBasis.js (the console's list)
export const LEGAL_BASIS_ART9_NOT_RECORDED = 'LEGAL_BASIS_ART9_NOT_RECORDED';
export const LEGAL_BASIS_TERMS_NOT_ACCEPTED = 'LEGAL_BASIS_TERMS_NOT_ACCEPTED';
export const TERMS_NOT_IN_FORCE = 'TERMS_NOT_IN_FORCE';
/**
 * R12 AIPD review (03/12/2026, owner condition): a declaration records the structure's ACCEPTANCE of conditions-structures v12 and annex 2E v2. Those
 * texts are in force only in the release that opens a capability depending on the legal basis (Sélections or Pilotage: both open only with v12 published,
 * release-preflight legal.d0212_texts). While neither is open, a declaration would accept terms that are not in force (v12 unpublished, the annex a
 * draft): refused, fail closed. Reads (listDeclarations) stay available; deleting a selection never depends on it (a6a81501).
 */
export const TERMS_DEPENDENT_CAPABILITIES = Object.freeze(['pro.orientation_selections', 'pro.outcome_measurement']);
/** the conditions-structures version a declaration accepts (« conditions-structures@v12-2026-12-03 » → « v12-2026-12-03 ») */
const ACCEPTED_CONDITIONS_VERSION = STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION.split('@')[1] || '';
const versionRank = (v) => LEGAL_DRAFT_VERSIONS.indexOf(String(v || ''));
/**
 * RC-05 (03/12/2026): does the APPROVED legal set (VITE_LEGAL_DOCS_APPROVED_VERSION) put in force at least the conditions-structures version that a
 * declaration accepts? An open capability alone is not enough (Sélections or Pilotage opened with v11 approved would make a structure accept an unpublished
 * v12). Unknown, absent or older approved versions → false (fail closed), as structure-terms.js requiredStructureTermsVersion ranks them.
 * @param {Record<string, string | undefined>} [env]
 */
export const acceptedConditionsApproved = (env = process.env) => {
  const approved = approvedVersionOf('conditions-structures', env.VITE_LEGAL_DOCS_APPROVED_VERSION);
  const required = versionRank(ACCEPTED_CONDITIONS_VERSION);
  return approved !== null && required >= 0 && versionRank(approved) >= required;
};
/** @param {Record<string, string | undefined>} [env] */
export const termsInForce = (env = process.env) => acceptedConditionsApproved(env) && TERMS_DEPENDENT_CAPABILITIES.some((c) => capabilityOpen(c, env));
const TERMS_NOT_IN_FORCE_MESSAGE = 'Les conditions pour les structures et l’annexe 2E que cette déclaration fait accepter ne sont pas encore en vigueur : '
  + 'elles le seront à leur publication, avec l’ouverture de Sélections ou de Pilotage. Rien n’a été enregistré.';
const NOT_RECORDED_MESSAGE = 'Votre structure n’a pas encore déclaré la base juridique de ce traitement. Un·e administrateur·rice de la structure doit '
  + 'l’enregistrer (Pilotage ou Sélections → « Base juridique de la structure ») avant toute utilisation. Aucune donnée n’a été lue ni enregistrée.';
const ART9_MESSAGE = 'Les sélections protégées peuvent contenir des données de santé, de handicap ou d’autres données particulières : votre structure doit '
  + 'd’abord déclarer la condition de l’article 9 du RGPD qui s’applique à son activité (Sélections → « Base juridique de la structure »). Aucune donnée n’a été lue ni enregistrée.';

const TERMS_MESSAGE = 'Votre structure n’a pas encore accepté la version en vigueur des conditions pour les structures et de l’annexe 2E (accord de sous-traitance, '
  + 'article 28 du RGPD). Un·e administrateur·rice de la structure doit les accepter en enregistrant à nouveau la déclaration (« Base juridique de la structure ») '
  + 'avant toute utilisation. Aucune donnée n’a été lue ni enregistrée.';
const bad = (code, message, status = 400, extra = {}) => ({ ok: false, status, code, message, ...extra });
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
export const isStructureAdmin = (ctx) => ['structure_admin', 'STRUCTURE_ADMIN'].includes(String(ctx?.role || ''));

const view = (r, ctx) => ({
  capability: r.capability, legalBasis: r.legalBasis, liaReference: r.liaReference || null, art9Condition: r.art9Condition || null, art9Reference: r.art9Reference || null,
  declaredAt: r.declaredAt, textVersion: r.textVersion, declaredByMe: r.declaredByProUserId === ctx?.userId,
  conditionsVersion: r.conditionsVersion || null, annexVersion: r.annexVersion || null, acceptedAt: r.acceptedAt || null, acceptanceCurrent: acceptanceCurrent(r),
  // who declared is shown to the administrators only (the controller's own accountability record)
  ...(isStructureAdmin(ctx) ? { declaredByProUserId: r.declaredByProUserId } : {}),
});

/** has the structure accepted the CURRENT conditions-structures and annex 2E with this declaration? */
export const acceptanceCurrent = (d) => d?.conditionsVersion === STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION && d?.annexVersion === ANNEX_2E_VERSION;

/** the declaration of this structure for this capability, or null (also null when the table does not exist yet: fail closed) */
export async function declarationOf(structureId, capability, db = defaultDb) {
  try {
    const [row] = (await db.execute(sql`SELECT * FROM "StructureLegalBasis" WHERE "structureId" = ${String(structureId || '')} AND capability = ${capability} LIMIT 1`)).rows;
    return row || null;
  } catch { return null; }
}

/**
 * The gate. @param {{ structureId: string }} ctx @param {string} capability @param {{ protectedMode?: boolean }} [opts]
 * @returns {Promise<{ ok: true, declaration: any } | { ok: false, status: 403, code: string, message: string, capability: string }>}
 */
export async function requireLegalBasis(ctx, capability, { protectedMode = false } = {}, db = defaultDb) {
  const d = await declarationOf(ctx?.structureId, capability, db);
  if (!d) return bad(LEGAL_BASIS_NOT_RECORDED, NOT_RECORDED_MESSAGE, 403, { capability });
  if (!acceptanceCurrent(d)) return bad(LEGAL_BASIS_TERMS_NOT_ACCEPTED, TERMS_MESSAGE, 403, { capability });
  if (protectedMode && !d.art9Condition) return art9NotRecorded(capability);
  return { ok: true, declaration: d };
}

/** the refusal of a PROTECTED selection when the structure declared no art. 9(2) condition */
export const art9NotRecorded = (capability = 'pro.orientation_selections') => bad(LEGAL_BASIS_ART9_NOT_RECORDED, ART9_MESSAGE, 403, { capability });

export async function listDeclarations(ctx, db = defaultDb, env = process.env) {
  if (!(await db.execute(sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`)).rows.length) return bad('forbidden', 'Accès refusé.', 403);
  let rows = [];
  try { rows = (await db.execute(sql`SELECT * FROM "StructureLegalBasis" WHERE "structureId" = ${ctx.structureId} ORDER BY capability`)).rows; } catch { rows = []; }
  let linkedRetention = null;
  try {
    const v = (await db.execute(sql`SELECT settings_json -> ${LINKED_RETENTION_KEY}::text AS v FROM "Structure" WHERE id = ${ctx.structureId}`)).rows[0]?.v;
    if (v && Number.isInteger(v.days)) linkedRetention = { days: v.days, reference: v.reference || null, declaredAt: v.declaredAt || null };
  } catch { linkedRetention = null; }
  return { ok: true, status: 200, canDeclare: isStructureAdmin(ctx), termsInForce: termsInForce(env), textVersion: LEGAL_BASIS_TEXT_VERSION, capabilities: DECLARABLE_CAPABILITIES,
    conditionsVersion: STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION, annexVersion: ANNEX_2E_VERSION,
    declarations: rows.map((r) => view(r, ctx)), linkedRetention };
}

/** a reference (LIA, legal provision, secrecy arrangement): a document reference, never a person's contact data */
function reference(raw, field) {
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  const v = clean(raw).slice(0, REFERENCE_MAX + 1);
  if (v.length < REFERENCE_MIN || v.length > REFERENCE_MAX) return bad('INVALID_REFERENCE', `Indiquez la référence du document (${REFERENCE_MIN} à ${REFERENCE_MAX} caractères).`, 400, { field });
  if (PII.some((re) => re.test(v))) return bad('REFERENCE_IDENTIFYING', 'La référence ne doit contenir ni adresse e-mail ni numéro de téléphone : indiquez seulement la référence du document.', 400, { field });
  return { ok: true, value: v };
}

/**
 * Records or replaces the declaration of the caller's structure for one capability. Administrators of the structure only (the controller's representatives);
 * the caller must confirm the declaration text of LEGAL_BASIS_TEXT_VERSION. @returns the declaration and the previous one (for the journal)
 */
export async function recordDeclaration(ctx, input, db = defaultDb, env = process.env) {
  if (!isStructureAdmin(ctx)) return bad('LEGAL_BASIS_ADMINS_ONLY', 'Seul·e un·e administrateur·rice de la structure, qui la représente en tant que responsable du traitement, peut déclarer sa base juridique.', 403);
  // the terms this declaration accepts must be in force: refused before any validation and any database access otherwise (fail closed)
  if (!termsInForce(env)) return bad(TERMS_NOT_IN_FORCE, TERMS_NOT_IN_FORCE_MESSAGE, 503);
  const capability = String(input?.capability || '');
  if (!DECLARABLE_CAPABILITIES.includes(capability)) return bad('INVALID_CAPABILITY', 'Fonction inconnue.');
  const legalBasis = String(input?.legalBasis || '');
  if (!Object.hasOwn(LEGAL_BASES, legalBasis)) return bad('INVALID_LEGAL_BASIS', 'Choisissez la base juridique applicable à votre activité (article 6, paragraphe 1, point e, c, f ou b du RGPD).');
  if (input?.confirmTextVersion !== LEGAL_BASIS_TEXT_VERSION) return bad('DECLARATION_NOT_CONFIRMED', 'Confirmez la déclaration (texte en vigueur) avant de l’enregistrer.');
  if (input?.conditionsVersion !== STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION || input?.annexVersion !== ANNEX_2E_VERSION) {
    return bad('STRUCTURE_TERMS_NOT_ACCEPTED', `Acceptez, pour la structure, les conditions pour les structures (${STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION}) et l’annexe 2E (${ANNEX_2E_VERSION}) avant d’enregistrer la déclaration.`);
  }
  let liaReference = null;
  if (legalBasis === 'f') {
    const r = reference(input?.liaReference, 'liaReference');
    if (!r.ok) return r.code === 'INVALID_REFERENCE' ? bad('LIA_REQUIRED', 'L’intérêt légitime suppose une analyse de mise en balance documentée : indiquez sa référence.', 400, { field: 'liaReference' }) : r;
    liaReference = r.value;
  }
  let art9Condition = null; let art9Reference = null;
  if (input?.art9Condition) {
    art9Condition = String(input.art9Condition);
    if (!Object.hasOwn(ART9_CONDITIONS, art9Condition)) return bad('INVALID_ART9_CONDITION', 'Condition de l’article 9 inconnue.');
    const r = reference(input?.art9Reference, 'art9Reference');
    if (!r.ok) return r.code === 'INVALID_REFERENCE' ? bad('ART9_REFERENCE_REQUIRED', 'Indiquez la référence qui fonde cette condition (texte applicable, organisation du secret professionnel, procédure de consentement…).', 400, { field: 'art9Reference' }) : r;
    art9Reference = r.value;
  }
  let linkedRetention = null;
  const lr = input?.linkedRetentionDays;
  if (lr !== undefined && lr !== null && lr !== '') {
    if (capability !== 'pro.orientation_selections') return bad('LINKED_RETENTION_NOT_APPLICABLE', 'La durée de conservation des sélections reliées ne concerne que les Sélections.', 400, { field: 'linkedRetentionDays' });
    const days = typeof lr === 'number' || (typeof lr === 'string' && /^\d+$/.test(lr.trim())) ? Number(lr) : NaN;
    if (!Number.isInteger(days) || days < LINKED_RETENTION_MIN_DAYS || days > LINKED_RETENTION_MAX_DAYS) {
      return bad('INVALID_LINKED_RETENTION', `Indiquez une durée en jours, de ${LINKED_RETENTION_MIN_DAYS} à ${LINKED_RETENTION_MAX_DAYS} (au-delà, la durée par défaut de deux ans s’applique).`, 400, { field: 'linkedRetentionDays' });
    }
    const r = reference(input?.linkedRetentionReference, 'linkedRetentionReference');
    if (!r.ok) return r.code === 'INVALID_REFERENCE' ? bad('LINKED_RETENTION_REFERENCE_REQUIRED', 'Indiquez la référence de la politique documentée de la structure qui fixe cette durée (projet de service, règlement, procédure…).', 400, { field: 'linkedRetentionReference' }) : r;
    linkedRetention = { days, reference: r.value };
  }
  if (!(await db.execute(sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`)).rows.length) return bad('forbidden', 'Accès refusé.', 403);
  const previous = await declarationOf(ctx.structureId, capability, db);
  const [row] = (await db.execute(sql`INSERT INTO "StructureLegalBasis" (id, "structureId", capability, "legalBasis", "liaReference", "art9Condition", "art9Reference", "declaredByProUserId", "declaredAt", "textVersion", "conditionsVersion", "annexVersion", "acceptedByProUserId", "acceptedAt")
    VALUES (${crypto.randomUUID()}, ${ctx.structureId}, ${capability}, ${legalBasis}, ${liaReference}, ${art9Condition}, ${art9Reference}, ${ctx.userId}, now(), ${LEGAL_BASIS_TEXT_VERSION},
      ${STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION}, ${ANNEX_2E_VERSION}, ${ctx.userId}, now())
    ON CONFLICT ("structureId", capability) DO UPDATE SET "legalBasis" = EXCLUDED."legalBasis", "liaReference" = EXCLUDED."liaReference", "art9Condition" = EXCLUDED."art9Condition",
      "art9Reference" = EXCLUDED."art9Reference", "declaredByProUserId" = EXCLUDED."declaredByProUserId", "declaredAt" = EXCLUDED."declaredAt", "textVersion" = EXCLUDED."textVersion",
      "conditionsVersion" = EXCLUDED."conditionsVersion", "annexVersion" = EXCLUDED."annexVersion", "acceptedByProUserId" = EXCLUDED."acceptedByProUserId", "acceptedAt" = EXCLUDED."acceptedAt"
    RETURNING *`)).rows;
  const declaration = view(row, ctx);
  if (capability === 'pro.orientation_selections') {
    // the structure's documented retention of linked selections goes with its Sélections declaration: recorded, replaced, or removed (default again)
    if (linkedRetention) {
      const stored = { ...linkedRetention, declaredAt: new Date().toISOString(), declaredByProUserId: ctx.userId, textVersion: LEGAL_BASIS_TEXT_VERSION };
      await db.execute(sql`UPDATE "Structure" SET settings_json = jsonb_set(coalesce(settings_json, '{}'::jsonb), ${sql.raw(`'{${LINKED_RETENTION_KEY}}'`)}, ${JSON.stringify(stored)}::jsonb, true)
        WHERE id = ${ctx.structureId}`);
    } else {
      await db.execute(sql`UPDATE "Structure" SET settings_json = coalesce(settings_json, '{}'::jsonb) - ${LINKED_RETENTION_KEY}::text WHERE id = ${ctx.structureId}`);
    }
    declaration.linkedRetention = linkedRetention;
  }
  return { ok: true, status: previous ? 200 : 201, declaration, previous: previous ? { legalBasis: previous.legalBasis, art9Condition: previous.art9Condition || null } : null };
}
