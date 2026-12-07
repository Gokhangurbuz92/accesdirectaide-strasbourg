// @ts-nocheck
/**
 * PKG-5 / E01 — organization lifecycle seen by ADA administrators, with the THREE checks kept apart (none stands in for another):
 *   identity  — `verification_status` written only by the MFA content-verification flow (VERIFY with an official source / REJECT): may the organization RECEIVE a
 *               person's dossier or NEW bookings (E01, api/_utils/org-eligibility.js)
 *   activity  — `statut`: actif | suspendu (written here, MFA, written reason, audited) | brouillon (self-signup, not yet activated)
 *   public    — D-5 publication decision derived by api/lib/publicVisibility.js (verification + currency + territory + hold + launch eligibility + provenance)
 * plus the organization's capacity (active members). Suspension blocks new access AND the members' dossier access (share-access requires statut = 'actif'); nothing
 * the person granted is deleted — they keep control — and no appointment is cancelled automatically.
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { snapshotRow } from './content-versions.js';
import { AuditLog } from '../../src/db/schema.js';
import { decide as publicDecision } from '../lib/publicVisibility.js';
import { agreementOverview } from './structure-terms.js';

const bad = (code, message, status = 400) => ({ ok: false, status, code, message });

/** UX ecosystem (2026-11-12): the decision filters of the screen — the same predicates as the « À traiter » counts (api/_services/admin-tasks.js) */
const DECISION = {
  never: sql`s.publication_hold IS NULL AND s.verification_status IS DISTINCT FROM 'VERIFIED' AND s.verification_status IS DISTINCT FROM 'REJECTED' AND s.statut IS DISTINCT FROM 'archive'`,
  hold: sql`s.publication_hold IS NOT NULL AND s.verification_status IS DISTINCT FROM 'REJECTED' AND s.statut IS DISTINCT FROM 'archive'`,
  rejected: sql`s.verification_status = 'REJECTED' AND s.statut IS DISTINCT FROM 'archive'`,
  verified: sql`s.verification_status = 'VERIFIED' AND s.publication_hold IS NULL AND s.statut IS DISTINCT FROM 'archive'`,
  // G14: a structure's own ADA Pro sign-up request awaits the administrator's « Vérifier et activer » or « Refuser » (api/_services/pro-self-registration.js)
  pro_pending: sql`EXISTS (SELECT 1 FROM "ProUser" pu WHERE pu."structureId" = s.id AND pu.status = 'pending_verification')`,
};
export const ORG_LIST_LIMIT = 200;

export async function listOrganizations({ q = '', decision = '' } = {}, db = defaultDb, env = process.env) {
  const like = `%${String(q).trim().slice(0, 80).replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  // the « À traiter » card counted organisations « sans décision » and linked here, where the first 200 by name were shown: the list now filters by decision
  // and says how many match (it stops at 200)
  const d = DECISION[String(decision)] || sql`TRUE`;
  const where = sql`(${String(q).trim() === ''} OR s.nom ILIKE ${like} OR s.ville ILIKE ${like}) AND ${d}`;
  const rows = (await db.execute(sql`SELECT s.*, (SELECT count(*)::int FROM "ProUser" u WHERE u."structureId" = s.id AND u.status = 'active' AND upper(u.role) IN ('PRO', 'STRUCTURE_ADMIN')) AS "activeMembers",
    (SELECT count(*)::int FROM "ProUser" pu WHERE pu."structureId" = s.id AND pu.status = 'pending_verification') AS "pendingRegistrations"
    FROM "Structure" s WHERE ${where} ORDER BY s.nom LIMIT ${ORG_LIST_LIMIT}`)).rows;
  const [{ total }] = (await db.execute(sql`SELECT count(*)::int AS total FROM "Structure" s WHERE ${where}`)).rows;
  const agreements = await agreementOverview(rows.map((s) => s.id), db, env);   // R12.1 D4-§58-08: listing ≠ contractual participation
  return { ok: true, total: Number(total), limit: ORG_LIST_LIMIT, organizations: rows.map((s) => {
    const pub = publicDecision(s, 'structure');
    // G8: the identifier and short address are shown — the platform invitation of the first ADA Pro administrator asks for one of them
    return { id: s.id, slug: s.slug || null, nom: s.nom, ville: s.ville, statut: s.statut,
      identity: s.verification_status, identityVerifiedBy: s.verified_by ? 'ADA' : null, identityVerifiedAt: s.date_verification,
      canReceiveNew: s.statut === 'actif' && s.verification_status === 'VERIFIED' && s.activeMembers > 0,
      public: { visible: pub.visible, reasons: pub.reasons }, activeMembers: s.activeMembers, publicationHold: s.publication_hold || null,
      // G14: the SIRET the administrator checks on an official source, and the structure's own ADA Pro sign-up requests awaiting a decision
      siret: s.siret || null, pendingRegistrations: Number(s.pendingRegistrations || 0), agreement: agreements.get(String(s.id)) || null };
  }) };
}

/** SUSPEND / REACTIVATE (an MFA administrator; the reason is mandatory and audited). Reactivation does not touch verification: a REJECTED organization stays unable to receive. */
export async function setActivity(id, input, reviewer, db = defaultDb) {
  const action = String(input?.action || '').toUpperCase();
  const reason = String(input?.reason || '').trim().slice(0, 1000);
  if (!['SUSPEND', 'REACTIVATE'].includes(action)) return bad('invalid_action', 'Action invalide.');
  if (reason.length < 5) return bad('reason_required', 'Indiquez le motif (il est conservé dans le journal).');
  const to = action === 'SUSPEND' ? 'suspendu' : 'actif';
  const from = action === 'SUSPEND' ? ['actif'] : ['suspendu', 'brouillon'];
  // owner LAB audit: snapshot, change and journal in ONE transaction (the journal write used to be best-effort: a suspension could happen unjournalised)
  return db.transaction(async (tx) => {
    await snapshotRow(tx, 'structure', String(id || ''), `before ${action}`, reviewer);   // PKG-5 / A07 (no row = no snapshot)
    const rows = (await tx.execute(sql`UPDATE "Structure" SET statut = ${to}, "updatedAt" = NOW(), "updatedBy" = ${reviewer}, commentaire_statut = ${reason}
      WHERE id = ${String(id || '')} AND statut IN (${sql.join(from.map((f) => sql`${f}`), sql`, `)}) RETURNING id`)).rows;
    if (!rows.length) return bad('not_found', 'Organisation introuvable ou déjà dans cet état.', 404);
    await tx.insert(AuditLog).values({ action: action === 'SUSPEND' ? 'ORGANIZATION_SUSPENDED' : 'ORGANIZATION_REACTIVATED', entity: 'STRUCTURE', entity_id: rows[0].id, actor_id: reviewer,
      details: { from: from.join('|'), to, reason }, ip_hash: 'ADMIN_MFA' });
    return { ok: true, organization: { id: rows[0].id, statut: to } };
  });
}
