/**
 * CR-01 C2 / PASSAGES_A_INTEGRER_FR.md P-1 (cgu-professionnel v15 org_access_v15) — art. 15: a professional obtains a copy of their OWN organisation data,
 * history included: OrgUnitMember, ProUserFunction, ProWorkspacePreference rows of the signed-in member in their structure, minimal fields, never another
 * member's identifier (the colleague they replace, who created or confirmed a row). GET /api/pro/workspace?export=1.
 */
import { describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

vi.mock('../../api/_utils/auth.js', () => ({ AUTH_ROLE: { STRUCTURE_ADMIN: 'STRUCTURE_ADMIN', SUPERADMIN: 'SUPERADMIN' }, logProAudit: vi.fn(async () => undefined) }));

const dialect = new PgDialect();
const CTX = { userId: 'pro-me', structureId: 'str-1', role: 'PRO' };

/** a fake database: answers each query by the table it reads, records the SQL and its parameters */
function fakeDb({ installed = true } = {}) {
  /** @type {{ text: string, params: unknown[] }[]} */ const seen = [];
  const rows = {
    OrgUnitMember: [
      { orgUnitId: 'u1', unitName: 'Accueil', roleInUnit: 'MEMBER', assignmentKind: 'PERMANENT', isReplacement: false, validFrom: '2026-01-01T00:00:00.000Z', validTo: '2026-06-01T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z' },
      { orgUnitId: 'u2', unitName: 'RSA', roleInUnit: 'COORDINATOR', assignmentKind: 'REPLACEMENT', isReplacement: true, validFrom: '2026-06-01T00:00:00.000Z', validTo: '2026-07-01T00:00:00.000Z', createdAt: '2026-06-01T00:00:00.000Z' },
    ],
    ProUserFunction: [{ functionCode: 'social.referent_rsa', libraryVersion: 'v1', isPrimary: true, confirmedAt: '2026-01-02T00:00:00.000Z', validFrom: '2026-01-01T00:00:00.000Z', validTo: null, createdAt: '2026-01-01T00:00:00.000Z' }],
    ProWorkspacePreference: [{ templateKey: null, templateVersion: null, layout: { widgets: ['agenda'] }, savedViews: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' }],
  };
  return { seen, execute: async (q) => {
    const { sql: text, params } = dialect.sqlToQuery(q);
    seen.push({ text, params });
    if (text.includes('to_regclass')) return { rows: [{ ok: installed }] };
    for (const t of Object.keys(rows)) if (text.includes(`FROM "${t}"`)) return { rows: rows[t] };
    return { rows: [] };
  } };
}

describe('workspace own export (art. 15, CR-01 C2)', () => {
  it('returns the member’s own memberships, functions and preferences, history included, scoped to their user and structure', async () => {
    const { workspaceOwnExport } = await import('../../api/_services/pro-workspace.js');
    const db = fakeDb();
    const out = await workspaceOwnExport(CTX, db);
    expect(out.status).toBe(200);
    const e = out.body.export;
    expect(e.memberships).toHaveLength(2);   // the ended membership is there: history
    expect(e.functions).toHaveLength(1);
    expect(e.preferences).toMatchObject({ layout: { widgets: ['agenda'] }, savedViews: [] });
    expect(e.note).toMatch(/motif d’une absence n’est jamais enregistré/);
    const reads = db.seen.filter((q) => /FROM "(OrgUnitMember|ProUserFunction|ProWorkspacePreference)"/.test(q.text));
    expect(reads).toHaveLength(3);
    for (const q of reads) {
      expect(q.text).toMatch(/"proUserId" = \$\d+/); expect(q.text).toMatch(/"structureId" = \$\d+/);
      expect(q.params).toContain('pro-me'); expect(q.params).toContain('str-1');
      expect(q.text).not.toMatch(/"validTo" IS NULL OR|"validTo" >/);   // no validity filter: ended rows are exported
    }
  });

  it('minimal fields: never another member’s identifier', async () => {
    const { workspaceOwnExport, WORKSPACE_EXPORT_FIELDS } = await import('../../api/_services/pro-workspace.js');
    const db = fakeDb();
    await workspaceOwnExport(CTX, db);
    const all = db.seen.map((q) => q.text).join('\n');
    // replacesProUserId is reduced to a boolean in SQL; the creator / confirmer ids are never selected
    expect(all).not.toMatch(/SELECT[^;]*"createdByProUserId"/);
    expect(all).not.toMatch(/SELECT[^;]*"confirmedByProUserId"/);
    expect(all).toMatch(/"replacesProUserId" IS NOT NULL AS "isReplacement"/);
    expect(WORKSPACE_EXPORT_FIELDS.memberships).toEqual(['orgUnitId', 'unitName', 'roleInUnit', 'assignmentKind', 'isReplacement', 'validFrom', 'validTo', 'createdAt']);
    expect(WORKSPACE_EXPORT_FIELDS.functions).toEqual(['functionCode', 'libraryVersion', 'isPrimary', 'confirmed', 'confirmedAt', 'validFrom', 'validTo', 'createdAt']);
    for (const f of Object.values(WORKSPACE_EXPORT_FIELDS).flat()) expect(f).not.toMatch(/ProUserId$|^email$/);
  });

  it('the export is itself journalised (counts only); without migration 0066 it answers 503 and reads nothing', async () => {
    const auth = await import('../../api/_utils/auth.js');
    const { workspaceOwnExport } = await import('../../api/_services/pro-workspace.js');
    await workspaceOwnExport(CTX, fakeDb(), '203.0.113.1');
    expect(auth.logProAudit).toHaveBeenCalledWith('PRO_WORKSPACE_EXPORTED', 'pro-me', 'str-1', { memberships: 2, functions: 1, preferences: 1 }, '203.0.113.1');
    const db = fakeDb({ installed: false });
    const out = await workspaceOwnExport(CTX, db);
    expect(out.status).toBe(503);
    expect(db.seen.filter((q) => /FROM "(OrgUnitMember|ProUserFunction|ProWorkspacePreference)"/.test(q.text))).toHaveLength(0);
  });

  it('the handler serves it on GET ?export=1 with the tight export budget; the audit action has a label', async () => {
    const { readFileSync } = await import('node:fs');
    const h = readFileSync('api/_handlers/pro/workspace.js', 'utf8');
    expect(h).toMatch(/workspaceOwnExport/);
    expect(h).toMatch(/action: 'PRO_EXPORT'/);
    expect(readFileSync('src/lib/proAuditLabels.js', 'utf8')).toMatch(/PRO_WORKSPACE_EXPORTED:/);
    for (const l of ['en', 'de', 'tr', 'ar', 'uk']) expect(typeof JSON.parse(readFileSync(`src/i18n/locales/${l}/pro.json`, 'utf8'))['audit_log.action.pro_workspace_exported'], l).toBe('string');
  });
});
