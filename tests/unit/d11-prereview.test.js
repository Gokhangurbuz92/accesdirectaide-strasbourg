import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildPrereview, staticIssues, crossRuleIssues, sourceIssues, main, rereadSources, parseRobots,
  PREREVIEW_SIGNATURE, DISCLAIMER, DEFAULT_REGISTER, DEFAULT_LEGAL_INDEX,
} from '../../scripts/d11-prereview.mjs';
import { evaluateForm } from '../../scripts/d11-review.mjs';
import { nonHumanReviewer } from '../../api/lib/validatedRules.js';

// D11 pre-review (owner 09/12/2026, D-2026-12-09-03): an automatic pre-analysis prepares the human review; it never validates and never sets a status.
const REF = '2026-12-09';
const realRegisterText = fs.readFileSync(DEFAULT_REGISTER, 'utf8');
const realRegister = JSON.parse(realRegisterText);
const legalIndex = JSON.parse(fs.readFileSync(DEFAULT_LEGAL_INDEX, 'utf8'));
const SP = (id) => `https://www.service-public.gouv.fr/particuliers/vosdroits/${id}`;
const right = (over = {}) => ({
  id: 'demo', label: 'Aide de démonstration', status: 'OWNER_VALIDATED', decidedBy: 'Caf',
  sources: [{ url: SP('F1234'), pageVerifiedOn: '2026-06-01', consultedAt: '2026-11-22' }],
  legalBasis: [],
  conditions: [
    { fact: 'residence', text: 'résider en France de manière stable', source: 'F1234' },
    { fact: 'resources', text: 'plafond annuel 12 499 € (F1234)', source: 'F1234', draftCheck: { kind: 'annualResourcesCeiling', byChildren: { 0: 12499 } } },
  ],
  ...over,
});
const codes = (issues, sev) => issues.filter((i) => !sev || i.severity === sev).map((i) => i.code);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'd11-prereview-'));
const quiet = { log: () => {}, err: () => {} };

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('d11-prereview — static checks', () => {
  it('a clean rule has no BLOQUANT', () => {
    expect(codes(staticIssues(right(), { referenceDate: REF, legalIndex }), 'BLOQUANT')).toEqual([]);
  });

  it('detects a threshold without a source citation', () => {
    const r = right({ conditions: [{ fact: 'resources', text: 'plafond annuel 12 499 €', source: 'F9999' }] });
    const issues = staticIssues(r, { referenceDate: REF, legalIndex });
    expect(issues).toContainEqual(expect.objectContaining({ severity: 'BLOQUANT', code: 'CITATION_MANQUANTE' }));
  });

  it('detects entitlement wording (and ignores the official page quoted « … »)', () => {
    const bad = right({ conditions: [{ fact: 'age', text: 'à partir de 18 ans, vous avez droit à l\'aide', source: 'F1234' }] });
    expect(codes(staticIssues(bad, { referenceDate: REF, legalIndex }), 'BLOQUANT')).toContain('FORMULATION_DE_DROIT');
    const quoted = right({ conditions: [{ fact: 'age', text: 'la fiche écrit « vous avez droit si vous avez 18 ans »', source: 'F1234' }] });
    expect(codes(staticIssues(quoted, { referenceDate: REF, legalIndex }))).not.toContain('FORMULATION_DE_DROIT');
  });

  it('detects a future effective date unless it is marked « à venir »', () => {
    const future = right({ conditions: [{ fact: 'resources', text: 'nouveau plafond depuis le 1er avril 2027', source: 'F1234' }] });
    expect(codes(staticIssues(future, { referenceDate: REF, legalIndex }), 'BLOQUANT')).toContain('DATE_FUTURE');
    const announced = right({ conditions: [{ fact: 'resources', text: 'nouveau plafond à compter du 1er avril 2027 (à venir)', source: 'F1234' }] });
    expect(codes(staticIssues(announced, { referenceDate: REF, legalIndex }), 'BLOQUANT')).not.toContain('DATE_FUTURE');
    const datedPart = right({ conditions: [{ fact: 'nationality', text: 'titre de séjour', source: 'F1234', datedParts: [{ text: 'règle nouvelle', effectiveFrom: '2027-01-01' }] }] });
    expect(codes(staticIssues(datedPart, { referenceDate: REF, legalIndex }), 'BLOQUANT')).toContain('DATE_FUTURE');
  });

  it('detects a machine reading that differs from the cited text', () => {
    const r = right({ conditions: [{ fact: 'resources', text: 'plafond annuel 12 499 €', source: 'F1234', draftCheck: { kind: 'x', max: 12500 } }] });
    expect(codes(staticIssues(r, { referenceDate: REF, legalIndex }), 'BLOQUANT')).toContain('LECTURE_MACHINE_DIFFERENTE_DU_TEXTE');
  });

  it('detects a seeded contradiction between rules (same reference amount, different values)', () => {
    const reg = { rights: [
      right({ id: 'rsa', ambiguities: ['Montant forfaitaire 651,69 € (personne seule)'] }),
      right({ id: 'prime-activite', ambiguities: ['calcul à partir du RSA (montant forfaitaire 600,00 €)'] }),
    ] };
    const cross = crossRuleIssues(reg);
    expect(cross.get('rsa')?.[0]).toMatchObject({ severity: 'BLOQUANT', code: 'CONTRADICTION_ENTRE_REGLES' });
    expect(cross.get('prime-activite')?.[0]?.code).toBe('CONTRADICTION_ENTRE_REGLES');
    // two different rights' own amounts are not a contradiction
    expect(crossRuleIssues({ rights: [right({ id: 'rsa', ambiguities: ['Montant forfaitaire 651,69 €'] }), right({ id: 'prime-activite', ambiguities: ['Montant forfaitaire 638,28 €'] })] }).size).toBe(0);
  });

  it('flags a revised source page from the snapshot, and « non vérifié » without one', () => {
    expect(codes(sourceIssues(right(), { pages: {} }))).toContain('SOURCE_NON_VERIFIEE');
    const snap = { pages: { [SP('F1234')]: { url: SP('F1234'), http: 200, readAt: REF, finalUrl: SP('F1234'), pageVerifiedOn: '2026-12-01', figuresFound: [] } } };
    const issues = sourceIssues(right(), snap);
    expect(codes(issues, 'BLOQUANT')).toContain('SOURCE_REVISEE');
    expect(codes(issues)).toContain('CHIFFRE_ABSENT_DE_LA_SOURCE');
  });
});

describe('d11-prereview — output', () => {
  it('is deterministic and labelled « ne vaut pas validation », with an empty expert block', () => {
    const a = buildPrereview({ register: realRegister, registerText: realRegisterText, legalIndex, snapshot: { pages: {} }, referenceDate: REF });
    const b = buildPrereview({ register: structuredClone(realRegister), registerText: realRegisterText, legalIndex, snapshot: { pages: {} }, referenceDate: REF });
    expect([...a.files.keys()].sort()).toEqual([...realRegister.rights.map((r) => `${r.id}.md`), 'README.md'].sort());
    for (const [name, content] of a.files) {
      expect(b.files.get(name)).toBe(content);
      expect(content).toContain(DISCLAIMER);
    }
    const pack = a.files.get('rsa.md');
    expect(pack).toContain('## Avis de l’expert');
    expect(pack).toMatch(/- Nom et prénom : _+\n/);
    expect(pack).toMatch(/- Signature : _+\n/);
  });

  it('the committed packs are up to date with the committed register and snapshot (offline regeneration, no network)', async () => {
    const readme = fs.readFileSync(path.join(path.dirname(DEFAULT_REGISTER), '../../docs/rules/prereview/README.md'), 'utf8');
    const date = readme.match(/Date de référence : (\d{2})\/(\d{2})\/(\d{4})/).slice(1).reverse().join('-');
    const out = [];
    const fetchImpl = vi.fn();
    const code = await main(['--check', '--date', date], { log: (s) => out.push(s), err: (s) => out.push(s), fetchImpl });
    expect(out.join('\n')).toContain('packs à jour');
    expect(code).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('d11-prereview — never validates', () => {
  it('refuses any status-writing flag (exit 3) and leaves the register byte-identical', async () => {
    const dir = tmp();
    const reg = path.join(dir, 'register.json');
    fs.writeFileSync(reg, realRegisterText);
    for (const flag of ['--write-status', '--validate', '--set-status', '--expert', '--apply']) {
      expect(await main([flag, '--register', reg, '--out-dir', path.join(dir, 'out'), '--date', REF], quiet)).toBe(3);
    }
    expect(await main(['--register', reg, '--out-dir', path.join(dir, 'out'), '--date', REF], quiet)).toBe(0);
    expect(fs.readFileSync(reg, 'utf8')).toBe(realRegisterText);
    const after = JSON.parse(fs.readFileSync(reg, 'utf8'));
    expect(after.rights.map((r) => [r.id, r.status, r.expertReview])).toEqual(realRegister.rights.map((r) => [r.id, r.status, r.expertReview]));
    expect(after.rights.some((r) => r.status === 'EXPERT_VALIDATED')).toBe(false);
  });

  it('refuses to write its packs into data/', async () => {
    expect(await main(['--out-dir', path.dirname(DEFAULT_REGISTER), '--date', REF], quiet)).toBe(3);
  });

  it('its own signature is refused as a D11 reviewer: a form signed by the pre-review validates nothing', () => {
    expect(nonHumanReviewer(PREREVIEW_SIGNATURE)).toBe(true);
    const r = realRegister.rights[0];
    const rows = r.conditions.map((c) => ({ right: r.id, item_type: 'condition', item_id: c.fact, decision: 'accept', ...PREREVIEW_SIGNATURE, review_date: REF, validation_kind: 'expert' }));
    const res = evaluateForm(realRegister, { cases: [] }, rows).find((x) => x.right === r.id || x.id === r.id);
    expect(JSON.stringify(res)).toMatch(/relecteur non humain/);
  });
});

describe('d11-prereview — network', () => {
  it('offline (default) makes no network call', async () => {
    const spy = vi.fn(() => { throw new Error('network'); });
    vi.stubGlobal('fetch', spy);
    const dir = tmp();
    expect(await main(['--out-dir', dir, '--date', REF], { ...quiet, fetchImpl: spy })).toBe(0);
    expect(spy).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(dir, 'README.md'))).toBe(true);
    expect(fs.readFileSync(path.join(dir, 'rsa.md'), 'utf8')).toContain('non vérifié');
  });

  it('online honours robots.txt and records a refusal instead of working around it', async () => {
    const calls = [];
    const fetchImpl = vi.fn(async (url) => {
      calls.push(url);
      if (url.endsWith('/robots.txt')) return { status: 200, url, text: async () => 'User-agent: *\nDisallow: /secret/\n' };
      if (url.includes('blocked')) return { status: 403, url, text: async () => '' };
      return { status: 200, url, text: async () => '<main>Vérifié le 01 juin 2026 — plafond 12 499 €</main>' };
    });
    const pages = await rereadSources(['https://ex.gouv.fr/secret/a', 'https://ex.gouv.fr/ok', 'https://ex.gouv.fr/blocked'], { fetchImpl, readAt: REF, figuresByUrl: new Map([['https://ex.gouv.fr/ok', new Set(['12499'])]]), sleep: async () => {}, minDelayMs: 0 });
    expect(pages['https://ex.gouv.fr/secret/a'].robots).toBe('disallowed');
    expect(calls).not.toContain('https://ex.gouv.fr/secret/a');
    expect(pages['https://ex.gouv.fr/blocked'].http).toBe(403);
    expect(pages['https://ex.gouv.fr/ok']).toMatchObject({ http: 200, pageVerifiedOn: '2026-06-01', figuresFound: ['12499'] });
    expect(fetchImpl.mock.calls.every(([, init]) => !init || init.method === 'GET')).toBe(true);
    expect(parseRobots('User-agent: *\nCrawl-delay: 10\n').delayMs).toBe(10000);
  });
});
