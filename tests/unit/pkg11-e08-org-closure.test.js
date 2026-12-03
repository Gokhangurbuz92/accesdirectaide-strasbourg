/**
 * PKG-11 / E08 — organization closure invariants (source checks; the behaviour is proven on real PostgreSQL by pkg11-e08-org-closure-db): its own request type (never a
 * person's erasure), no physical delete of what others hold, two people, the screens on both sides.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { proStructureUpdateSchema } from '../../api/_utils/schemas.js';
import { CLOSURE_RESTITUTION_DAYS, REQUEST_TYPE, RESTITUTION_WAIVER_STATEMENT, closureNoticeText, restitutionWaived } from '../../api/_services/org-closure.js';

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
    // R12 T4 (art. 28(3)(g)): + the role-3 data — org units, memberships, functions, the v2 allocation records, resources and reservations, the collective
    // sessions never published (AcademyItem draft / review); ProWorkspacePreference twice (case-work saved views, then every workspace preference)
    expect(deletes).toEqual(['AcademyItem', 'AiOutputReview', 'AppointmentAllocation', 'AppointmentRequestAction', 'AppointmentResource', 'Invitation', 'OrgUnit', 'OrgUnitMember', 'PilotageAbsSnapshot',
      'ProCaseContact', 'ProCaseDocument', 'ProCaseDocumentVersion', 'ProCaseNote', 'ProNotification', 'ProOutlookToken', 'ProUserFunction', 'ProWorkspacePreference', 'ProWorkspacePreference', 'StructureResource']);
    expect(svc).toMatch(/DELETE FROM "AcademyItem" WHERE kind = 'EVENT' AND id IN \(\$\{list\(sessions\)\}\) AND status IN \('draft', 'review'\)/);   // never a published session
    expect(svc).toMatch(/settings_json, '\{\}'::jsonb\) - 'receptionCounts' - 'collectiveActions' - 'rdvBooking' - 'rdvMemberHours'/);
    expect(svc).not.toMatch(/endOrgLinksForStructure/);   // deleted, no longer only ended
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
  it('R12 T4: a 30-day restitution window, anchored on the request, waived only by the requesting administrator of the structure', () => {
    expect(CLOSURE_RESTITUTION_DAYS).toBe(30);
    expect(svc).toMatch(/const WINDOW = sql\.raw\(`interval '\$\{CLOSURE_RESTITUTION_DAYS\} days'`\)/);
    expect(svc).toMatch(/"createdAt" \+ \$\{WINDOW\}\) <= NOW\(\) AS over FROM "DSRRequest" WHERE id = \$\{r\.id\}/);
    expect(svc).toMatch(/return bad\('CLOSURE_RESTITUTION_WINDOW', /);
    // the window is checked before the HDS erasure and before the legal hold, inside runApproved (confirm and retry)
    const run = svc.slice(svc.indexOf('async function runApproved'));
    expect(run.indexOf('CLOSURE_RESTITUTION_WINDOW')).toBeLessThan(run.indexOf('HDS_UNAVAILABLE'));
    expect(run.indexOf('CLOSURE_RESTITUTION_WINDOW')).toBeLessThan(run.indexOf('LegalHold'));
    expect(restitutionWaived({ request: { proUserId: 'u1', waiver: { at: 'x' } } })).toBe(true);
    expect(restitutionWaived({ request: { admin: 'ada@example.test', waiver: { at: 'x' } } })).toBe(false);   // an ADA-opened closure never waives
    expect(restitutionWaived({ request: { proUserId: 'u1' } })).toBe(false);
    expect(RESTITUTION_WAIVER_STATEMENT).toBe('export effectué, effacement immédiat demandé');
    expect(proStructureUpdateSchema.parse({ action: 'request_closure', waiveRestitutionWindow: true })).toEqual({ action: 'request_closure', waiveRestitutionWindow: true });
  });
  it('R12 T4: the closure notice to the administrators names dates and steps, never a person nor the reason', () => {
    const text = closureNoticeText({ structureName: 'Association QA', request: { origin: 'ADA', createdAt: '2026-12-03T10:00:00Z', earliestErasureAt: '2027-01-02T10:00:00Z', restitutionWaived: false } });
    expect(text).toContain('Association QA'); expect(text).toContain('3 décembre 2026'); expect(text).toContain('2 janvier 2027');
    expect(text).toContain('Exporter les données de la structure'); expect(text).toContain('/contact'); expect(text).toContain('par AccesDirectAide');
    expect(text).not.toMatch(/effacement immédiat/);
    const waived = closureNoticeText({ structureName: '', request: { origin: 'ORGANIZATION', createdAt: '2026-12-03T10:00:00Z', earliestErasureAt: '2027-01-02T10:00:00Z', restitutionWaived: true } });
    expect(waived).toMatch(/effacement immédiat/); expect(waived).toContain('votre structure');
    expect(svc).toMatch(/upper\(role\) = 'STRUCTURE_ADMIN'/);
    expect(svc).toMatch(/templates\.accountNotice\('organization_closure_notice', 'fr'/);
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
