// @ts-nocheck
/**
 * R12 P8-SEL (owner decision 02/12/2026, D-2026-12-02-01, « Sélections » Decision 3) — the end of an orientation selection when its purpose ends:
 * « On withdrawal of access, departure, closure or deletion, revoke access immediately. Do not merely detach the case identifier while leaving personal
 * information available without a valid purpose. » Deletion of the row = crypto-shred of its sealed private JSON (label, free-text reasons).
 * Kept apart from api/_services/orientation-basket.js (which imports the case services) so that the withdrawal paths (dossier grants, referrals,
 * organisation closure, member departure) can call it inside their own transaction without an import cycle. The case deletion itself is covered by the
 * database (0071: ProOrientationBasket_case_fkey ON DELETE CASCADE).
 */
import { sql } from 'drizzle-orm';
import { CASE_ANCHOR_SUBJECT, referralGrantLapsedSql } from '../_utils/share-access.js';

/**
 * Delete (crypto-shred: the row and its sealed private JSON go) every basket linked to a case its organisation can no longer reach: no live grant on the
 * case's dossier for that organisation (revoked, or a lapsed referral grant) and no case anchor. Called in the SAME transaction by the paths that end an
 * access (the person revokes or stops sharing, a referral grant closes, the organisation closes) and by the daily sweep. `dossierId` / `structureId`
 * narrow it. A processing restriction (art. 18) does NOT shred: the data are kept, only unreadable (load refuses them) until the restriction is lifted.
 * @param {any} db @param {{ dossierId?: string | null, structureId?: string | null }} [scope] @returns {Promise<number>}
 */
export async function shredUnreachableLinkedBaskets(db, { dossierId = null, structureId = null } = {}) {
  const res = await db.execute(sql`DELETE FROM "ProOrientationBasket" b USING "ProCase" c WHERE c.id = b."caseId"
    ${dossierId ? sql`AND c."sharedDiagnosticId" = ${dossierId}` : sql``} ${structureId ? sql`AND b."structureId" = ${structureId}` : sql``}
    AND NOT EXISTS (SELECT 1 FROM "SharedDossierGrant" g WHERE g."sharedDiagnosticId" = c."sharedDiagnosticId" AND g."structureId" = c."structureId" AND g."revokedAt" IS NULL AND NOT ${referralGrantLapsedSql('g')})
    AND NOT EXISTS (SELECT 1 FROM "SharedDiagnostic" ad WHERE ad.id = c."sharedDiagnosticId" AND ad."subjectType" = ${CASE_ANCHOR_SUBJECT})`);
  return Number(res?.rowCount ?? 0);
}

/**
 * A member leaves (disabled or erased): their INDIVIDUAL selections and their UNLINKED PROTECTED ones have no valid purpose left and are deleted; their
 * RESOURCE collections (no person) stay with the organisation, and a linked PROTECTED one follows its case (the organisation's administrators keep it).
 * The mode is read through to_jsonb so the call works on a database without 0071 (every basket then counts as INDIVIDUAL). @returns {Promise<number>}
 */
export async function endSelectionsForDeparture(db, proUserId, structureId) {
  const res = await db.execute(sql`DELETE FROM "ProOrientationBasket" b WHERE b."ownerProUserId" = ${proUserId} AND b."structureId" = ${structureId}
    AND b."caseId" IS NULL AND COALESCE(to_jsonb(b)->>'mode', 'INDIVIDUAL') <> 'RESOURCE'`);
  return Number(res?.rowCount ?? 0);
}

/** An organisation closes: all its selections go (the case records it keeps are closed elsewhere; nothing here is the person's). @returns {Promise<number>} */
export async function endSelectionsForClosedOrganization(db, structureId) {
  const res = await db.execute(sql`DELETE FROM "ProOrientationBasket" WHERE "structureId" = ${structureId}`);
  return Number(res?.rowCount ?? 0);
}

