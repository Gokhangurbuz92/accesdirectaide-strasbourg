/**
 * R11-P — the pure workspace composition (src/lib/proWorkspaceComposition.js): it never grants (exhaustive check over every function × permission ×
 * module combination drawn deterministically), hybrid roles give the union, only confirmed functions count, MJPM needs the verified authority,
 * personalisation is limited to authorised widgets and saved views to authorised screens with allow-listed codes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyLayout, composeWorkspace, sanitizeLayout, sanitizeSavedViews } from '../../src/lib/proWorkspaceComposition.js';
import { CATALOGUES, NAVIGATION_ITEMS, authorised } from '../../src/lib/proWorkspaceItems.js';
import { PRO_MODULE_ROUTES } from '../../api/_utils/pro-modules.js';

const library = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/reference/pro-occupations.v1.json'), 'utf8'));
const templates = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/reference/pro-org-templates.v1.json'), 'utf8'));
const MODULE_NAMES = Object.keys(PRO_MODULE_ROUTES);
const ALL_OPEN = Object.fromEntries(MODULE_NAMES.map((m) => [m, true]));
const NONE = { admin: false, manager: false, coordinator: false };
const ADMIN = { admin: true, manager: true, coordinator: true };
const fn = (code, confirmed = true, isPrimary = false) => ({ code, confirmed, isPrimary });

/** deterministic pseudo-random generator (mulberry32) */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** every item id the composition returned, by catalogue */
function returned(ws) {
  return {
    navigation: ws.navigation.map((n) => n.id), widgets: [...ws.availableWidgets, ...ws.dashboard.widgets], shortcuts: ws.shortcuts.map((s) => s.id),
    tools: ws.tools.map((s) => s.id), templates: ws.templates,
  };
}

describe('R11-P workspace composition', () => {
  it('NEVER grants: over 600 random members (functions × permissions × modules × template × layout), every returned item is authorised', () => {
    const r = rng(20261201);
    const codes = [...library.functions.map((f) => f.code), ...library.responsibilities.map((x) => x.code), 'unknown.code'];
    for (let i = 0; i < 600; i += 1) {
      const permissions = { admin: r() < 0.2, manager: r() < 0.3, coordinator: r() < 0.4 };
      const modules = Object.fromEntries(MODULE_NAMES.map((m) => [m, r() < 0.5]));
      const functions = Array.from({ length: Math.floor(r() * 5) }, () => fn(codes[Math.floor(r() * codes.length)], r() < 0.8, r() < 0.2));
      const template = r() < 0.5 ? templates.templates[Math.floor(r() * templates.templates.length)] : null;
      const layout = { widgets: Object.keys(CATALOGUES.widgets).filter(() => r() < 0.3), hidden: Object.keys(CATALOGUES.widgets).filter(() => r() < 0.1) };
      const ws = composeWorkspace({ library, functions, permissions, modules, template, authorities: r() < 0.3 ? ['MJPM_VERIFIED'] : [], layout });
      for (const [kind, ids] of Object.entries(returned(ws))) {
        for (const id of ids) expect(authorised(CATALOGUES[kind][id].requires, permissions, modules), `${kind}:${id} for ${JSON.stringify({ permissions, modules })}`).toBe(true);
      }
    }
  });

  it('a non-admin never gets an administrator entry whatever their functions (a director function is not a permission)', () => {
    const ws = composeWorkspace({ library, functions: [fn('encadrement.directeur'), fn('encadrement.chef_service')], permissions: NONE, modules: ALL_OPEN });
    const ids = ws.navigation.map((n) => n.id);
    for (const id of ['structure', 'team', 'organisation', 'reports', 'audit', 'employment']) expect(ids).not.toContain(id);
    expect(ws.availableWidgets).not.toContain('capacity_fairness');
    expect(ws.availableWidgets).not.toContain('setup_readiness');
  });

  it('closed modules stay closed: a social worker on a deployment without cases / referrals gets no case widget, shortcut or template', () => {
    const ws = composeWorkspace({ library, functions: [fn('social.assistant_service_social')], permissions: NONE, modules: { ...ALL_OPEN, cases: false, referrals: false, socialReferrals: false } });
    expect(ws.navigation.map((n) => n.id)).not.toContain('cases');
    expect(ws.dashboard.widgets.filter((w) => ['active_cases', 'pending_actions', 'deadlines', 'referral_updates'].includes(w))).toEqual([]);
    expect(ws.shortcuts.map((s) => s.id)).not.toContain('write_report');
    expect(ws.templates).toEqual([]);
    expect(composeWorkspace({ library, functions: [fn('social.cesf')], permissions: NONE, modules: null }).navigation.every((n) => !NAVIGATION_ITEMS[n.id].requires.modules)).toBe(true);
  });

  it('hybrid roles: the union of the functions, the primary function first; nothing duplicated', () => {
    const a = composeWorkspace({ library, functions: [fn('accueil.charge_accueil')], permissions: NONE, modules: ALL_OPEN });
    const b = composeWorkspace({ library, functions: [fn('social.cesf')], permissions: NONE, modules: ALL_OPEN });
    const ab = composeWorkspace({ library, functions: [fn('accueil.charge_accueil'), fn('social.cesf', true, true)], permissions: NONE, modules: ALL_OPEN });
    const primary = (ws) => ws.navigation.filter((n) => n.primary).map((n) => n.id);
    expect(new Set(primary(ab))).toEqual(new Set([...primary(a), ...primary(b)]));
    for (const w of [...a.dashboard.widgets, ...b.dashboard.widgets]) expect(ab.dashboard.widgets).toContain(w);
    expect(new Set(ab.dashboard.widgets).size).toBe(ab.dashboard.widgets.length);
    expect(ab.dashboard.widgets[0]).toBe(b.dashboard.widgets[0]);   // the primary (CESF) leads
    expect(ab.responsibilities).toEqual(expect.arrayContaining(['resp.budget', 'resp.accueil_orientation']));
  });

  it('only CONFIRMED functions shape the workspace; none confirmed = full authorised navigation (nothing hidden)', () => {
    const none = composeWorkspace({ library, functions: [], permissions: NONE, modules: ALL_OPEN });
    expect(none.sources.fallback).toBe(true);
    expect(none.navigation.every((n) => n.primary)).toBe(true);
    const pending = composeWorkspace({ library, functions: [fn('accueil.charge_accueil', false)], permissions: NONE, modules: ALL_OPEN });
    expect(pending.sources.fallback).toBe(true);
    expect(pending.functions).toEqual([{ code: 'accueil.charge_accueil', state: 'NOT_CONFIRMED' }]);
    const confirmed = composeWorkspace({ library, functions: [fn('accueil.charge_accueil')], permissions: NONE, modules: ALL_OPEN });
    expect(confirmed.navigation.filter((n) => !n.primary).map((n) => n.id)).toContain('cases');   // authorised, but under « other tools »
    expect(confirmed.navigation.map((n) => n.id)).toEqual(none.navigation.map((n) => n.id));     // same authorised set: only the grouping changes
  });

  it('MJPM shapes nothing without the verified authority', () => {
    const without = composeWorkspace({ library, functions: [fn('juridique.mjpm')], permissions: NONE, modules: ALL_OPEN });
    expect(without.functions[0].state).toBe('AUTHORITY_NOT_VERIFIED');
    expect(without.sources.confirmedFunctions).toBe(0);
    const withA = composeWorkspace({ library, functions: [fn('juridique.mjpm')], permissions: NONE, modules: ALL_OPEN, authorities: ['MJPM_VERIFIED'] });
    expect(withA.functions[0].state).toBe('ACTIVE');
    expect(withA.dashboard.widgets).toContain('missing_documents');
    const tpl = templates.templates.find((t) => t.key === 'mjpm_service');
    expect(composeWorkspace({ library, functions: [], permissions: NONE, modules: ALL_OPEN, template: tpl }).sources.template).toBe(null);
  });

  it('personalisation: order and hide only authorised widgets; unknown or unauthorised ids are dropped', () => {
    const available = ['today_appointments', 'messages', 'alerts'];
    expect(sanitizeLayout({ widgets: ['messages', 'capacity_fairness', 42, 'messages'], hidden: ['alerts', 'setup_readiness'] }, available)).toEqual({ widgets: ['messages'], hidden: ['alerts'] });
    expect(applyLayout(['today_appointments', 'alerts'], available, { widgets: ['messages'], hidden: ['alerts'] })).toEqual({ widgets: ['messages', 'today_appointments'], hidden: ['alerts'] });
    const ws = composeWorkspace({ library, functions: [fn('social.cesf')], permissions: NONE, modules: ALL_OPEN, layout: { widgets: ['capacity_fairness', 'alerts'] } });
    expect(ws.dashboard.widgets).not.toContain('capacity_fairness');
    expect(ws.dashboard.widgets[0]).toBe('alerts');
  });

  it('saved views: authorised screens, allow-listed codes, no names or e-mails, bounded', () => {
    const ok = sanitizeSavedViews([{ id: 'v1', name: 'Mes dossiers logement', screen: 'cases', params: { status: 'OPEN' } }], ['cases']);
    expect(ok).toEqual({ views: [{ id: 'v1', name: 'Mes dossiers logement', screen: 'cases', params: { status: 'OPEN' } }], problems: [] });
    const bad = sanitizeSavedViews([
      { id: 'v2', name: 'x', screen: 'team', params: {} },
      { id: 'v3', name: 'Dossier de jean@example.test', screen: 'cases', params: {} },
      { id: 'v4', name: 'Vue', screen: 'cases', params: { citizen: 'abc' } },
      { id: 'v5', name: 'Vue', screen: 'cases', params: { status: 'OPEN; DROP' } },
      { id: 'v6', name: 'Vue', screen: 'agenda', params: {} },
      { id: 'BAD ID', name: 'Vue', screen: 'cases', params: {} },
    ], ['cases']);
    expect(bad.views).toEqual([]);
    expect(new Set(bad.problems)).toEqual(new Set(['VIEW_SCREEN_NOT_AUTHORISED', 'VIEW_NAME_INVALID', 'VIEW_FILTER_INVALID', 'VIEW_ID_INVALID']));
    expect(sanitizeSavedViews(Array.from({ length: 25 }, (_, i) => ({ id: `v${i}`, name: 'Vue', screen: 'cases', params: {} })), ['cases']).problems).toContain('TOO_MANY_VIEWS');
  });

  it('is deterministic', () => {
    const input = { library, functions: [fn('educ.educateur_specialise'), fn('coordination.coordinateur_parcours')], permissions: ADMIN, modules: ALL_OPEN, template: templates.templates[1] };
    expect(composeWorkspace(input)).toEqual(composeWorkspace(structuredClone(input)));
  });
});
