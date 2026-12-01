// @ts-nocheck
/**
 * PKG-4 / R06 — the materialisation of the organisation's triage queue: one case (status NEW, nobody in charge) for every active grant the organisation holds
 * on a dossier that has no case yet, so a dossier the person has just shared appears in « À attribuer ». Idempotent (the unique (dossier, organisation)
 * pair; ON CONFLICT DO NOTHING), one OPENED event per case created. The CALLER checks the active membership first (pro-cases listQueue, casework-caseload
 * caseload, casework-tasks desk).
 * AUD-410 (QA v102 DTA-B29): kept in its own module so that the R11 caseload views and the desk counters call it too (casework-tasks.js cannot import
 * pro-cases.js, which imports it); without it a new share stayed invisible on « Dossiers suivis » after R11 phase B.
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { ProCaseEvent } from '../../src/db/schema.js';
import { referralGrantLapsedSql } from '../_utils/share-access.js';

/** Materialize a case for every active grant of the organization that has none yet (new grants appear in the queue). Returns the number created. */
export async function syncQueue(ctx, db = defaultDb) {
  const created = (await db.execute(sql`INSERT INTO "ProCase" (id, "sharedDiagnosticId", "structureId", status, "updatedAt")
    SELECT gen_random_uuid()::text, g."sharedDiagnosticId", g."structureId", 'NEW', NOW() FROM "SharedDossierGrant" g
    WHERE g."structureId" = ${ctx.structureId} AND g."revokedAt" IS NULL AND NOT ${referralGrantLapsedSql('g')} AND NOT EXISTS (SELECT 1 FROM "ProCase" c WHERE c."sharedDiagnosticId" = g."sharedDiagnosticId" AND c."structureId" = g."structureId")
    ON CONFLICT DO NOTHING RETURNING id, "structureId"`)).rows;
  for (const r of created) await db.insert(ProCaseEvent).values({ caseId: r.id, structureId: r.structureId, kind: 'OPENED', toValue: 'NEW' });
  return created.length;
}
