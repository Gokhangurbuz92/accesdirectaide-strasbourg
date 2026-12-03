/**
 * PKG-11 / E08 — organization closure invariants (source checks; the behaviour is proven on real PostgreSQL by pkg11-e08-org-closure-db): its own request type (never a
 * person's erasure), no physical delete of what others hold, two people, the screens on both sides.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { proStructureUpdateSchema } from '../../api/_utils/schemas.js';
import { REQUEST_TYPE } from '../../api/_services/org-closure.js';

const svc = readFileSync('api/_services/org-closure.js', 'utf8');

describe('PKG-11 / E08 organization closure', () => {
  it('has its own request type, never the person-erasure DELETE', () => {
    expect(REQUEST_TYPE).toBe('ORGANIZATION_CLOSURE');
    expect(svc).not.toMatch(/"requestType" = 'DELETE'/);
    expect(readFileSync('api/_services/dsr-erasure-review.js', 'utf8')).toMatch(/"requestType" = 'DELETE'/);   // the person's queue only lists DELETE
  });
  it('never physically deletes what the people, the other organizations or the audit trail hold', () => {
    const deletes = [...svc.matchAll(/DELETE FROM "(\w+)"/g)].map((m) => m[1]).sort();
    // R11 phases B + D (ADR R11-0066 « Organisation closure »): the organisation's INTERNAL interventions, its members' saved views and the request actions
    // carrying an internal note (append-only tables: erasure is a DELETE) — the organisation's own data; nothing the person or another organisation holds
    // R11-H (AUD-021): + the never-finalised INTERNAL drafts (ProCaseDocumentVersion) and the documents left without a version (ProCaseDocument)
    // RC-09: + the structure's frozen Pilotage ABS files (PilotageAbsSnapshot, migration 0071 — the FK cascades only on a Structure delete, which never happens)
    expect(deletes).toEqual(['AiOutputReview', 'AppointmentRequestAction', 'Invitation', 'PilotageAbsSnapshot', 'ProCaseContact', 'ProCaseDocument', 'ProCaseDocumentVersion', 'ProCaseNote', 'ProNotification', 'ProOutlookToken', 'ProWorkspacePreference']);
    expect(svc).toMatch(/summary\.pilotageSnapshotsErased = await n\(sql`DELETE FROM "PilotageAbsSnapshot" WHERE "structureId" = \$\{sid\}`\)/);
    expect(svc).toMatch(/DELETE FROM "ProCaseDocumentVersion" v WHERE v\."structureId" = \$\{sid\} AND v\."finalisedAt" IS NULL/);   // A03: the members' Outlook tokens are the organization's own secret
    expect(svc).toMatch(/DELETE FROM "ProCaseContact" x WHERE x."structureId" = \$\{sid\} AND x.visibility = 'INTERNAL'/);
    expect(svc).toMatch(/DELETE FROM "AppointmentRequestAction" WHERE "structureId" = \$\{sid\} AND "internalNoteSealed" IS NOT NULL/);
    expect(svc).toMatch(/DELETE FROM "ProOutlookToken" WHERE "userId" IN \(SELECT id FROM "ProUser" WHERE "structureId" = \$\{sid\}\)/);
    expect(svc).toMatch(/DELETE FROM "ProCaseNote" WHERE "structureId" = \$\{sid\} AND visibility = 'INTERNAL'/);
    for (const t of ['Structure', 'ProUser', 'ProAuditLog', 'Referral', 'SharedDiagnostic', 'SharedDossierThread', 'SharedDossierMessage', 'ConsentLog']) expect(deletes).not.toContain(t);
  });
  it('two people (or the sole administrator after 24 h, G12), bound to the proposal read; a legal hold blocks', () => {
    expect(svc).toMatch(/selfConfirmation\(db, \{ reviewer, proposedBy: p\.proposedBy, proposedAt: p\.proposedAt, applying: action === 'confirm'/);
    expect(svc).toMatch(/String\(input\?\.proposedAt \|\| ''\) !== String\(p\.proposedAt \|\| ''\)/);
    expect(svc).toMatch(/"dataCategory" = 'Structure' AND "recordId" = \$\{sid\}/);
  });
  it('the organization administrator can ask; the request carries its reason', () => {
    expect(proStructureUpdateSchema.parse({ action: 'request_closure', reason: 'Fin de notre activité.' })).toEqual({ action: 'request_closure', reason: 'Fin de notre activité.' });
    const page = readFileSync('src/pages/pro/Structure.jsx', 'utf8');
    expect(page).toMatch(/state\.canPropose \? \(\s*<Card data-testid="structure-closure">/);
    expect(page).toMatch(/action: 'request_closure', reason: closeReason/);
  });
  it('the privacy console lists closures and acts through the two-person route', () => {
    const page = readFileSync('src/pages/admin/k5/Privacy.jsx', 'utf8');
    expect(page).toMatch(/data-testid="admin-privacy-closure"/);
    expect(page.match(/'org-closure'\)/g).length).toBeGreaterThanOrEqual(6);
    expect(readFileSync('api/routes.js', 'utf8')).toContain("path: 'admin/org-closure'");
  });
});
