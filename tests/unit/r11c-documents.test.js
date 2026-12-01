/**
 * R11 phase C — unit rules of the trames, the document renderer, the acknowledgement texts and labels, and the gating:
 *   - the registry: the minimum trames of directive 01 §5 exist and are approved; the sector instrument is a labelled draft; every field is classified;
 *   - a malicious or sloppy template is refused (markup, template expression, unknown type / property, internal field in a shareable trame, a computed
 *     operation other than sum / subtract, a condition pointing forward, a missing language);
 *   - answers: required / not applicable / unknown / not collected, conditionals drop a hidden answer, control and bidirectional characters removed,
 *     amounts in cents, protected domains refused; the budget arithmetic is exact and reports what is missing (no entitlement);
 *   - the renderer: canonical bytes are stable; the HTML escapes everything, has no script / remote asset, says lang and dir (RTL), labels overrides;
 *     the CSV neutralises formula starters; file names carry no personal data;
 *   - the native acknowledgement is never called a qualified or advanced signature in any interface language (only negated), the intent texts are
 *     versioned in six languages, the evidence levels are the two of 0066; the routes are gated by pro.case_management and an assisted session is refused.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { centsOf, computeTrame, libraryTrame, registry, resolveTrame, trameSensitive, validateAnswers, validateTrame } from '../../api/_services/trames.js';
import { canonicalJson, documentModel, renderCsv, renderHtml, safeFileName } from '../../src/lib/caseDocumentRender.js';
import { ACK_LANGS, ACK_TEXT_VERSION, ackText } from '../../src/lib/acknowledgementTexts.js';
import { DOCUMENT_TYPES, EVIDENCE_LEVELS, FORBIDDEN_LABELS, INTENTS } from '../../src/lib/caseDocumentPolicy.js';
import { capabilitiesOfRoute } from '../../api/_utils/capabilities.js';
import { assistDecision } from '../../api/_services/assisted-mode.js';

const MIN = ['entretien_initial', 'evaluation_besoins', 'plan_action', 'compte_rendu_entretien', 'note_suivi', 'checklist_documents', 'note_intervention', 'note_coordination',
  'revue_periodique', 'budget', 'checklist_echeances', 'bilan_intermediaire', 'bilan_fin', 'resume_citoyen', 'attestation_rdv', 'accord_accompagnement'];
const L = (s) => ({ fr: s, en: s, de: s, tr: s, uk: s, ar: s });

describe('R11 phase C — trames registry', () => {
  it('ships the minimum trames, approved, and the sector instrument only as an expert-pending draft', () => {
    const r = registry();
    for (const k of MIN) expect(libraryTrame(k)?.reviewState, k).toBe('APPROVED');
    expect(libraryTrame('projet_grille_autonomie')).toMatchObject({ reviewState: 'DRAFT_AWAITING_EXPERT', reviewedBy: null });
    expect(libraryTrame('projet_grille_autonomie').source.note).toMatch(/PAS la grille AGGIR/);
    for (const [k, f] of Object.entries(r.lib)) {
      expect(f.classification, k).toMatchObject({ analyticsEligible: false });
      expect(f.classification.storageClass && f.classification.sensitivity && f.classification.retentionRef && f.purpose, k).toBeTruthy();
    }
    expect(r.domains.map((d) => d.id)).not.toEqual(expect.arrayContaining(['protection-enfance']));
    expect(r.domains.map((d) => d.id)).not.toContain('violences');
    for (const t of r.trames.values()) expect(DOCUMENT_TYPES[t.documentType], t.key).toBeTruthy();
    expect(trameSensitive(libraryTrame('budget'))).toBe(true);
    expect(trameSensitive(libraryTrame('checklist_documents'))).toBe(false);
  });

  it('refuses a malicious or sloppy template', () => {
    const { lib } = registry();
    const base = { schema: 'ada.trame/1', key: 'x_test', version: '1.0.0', reviewState: 'APPROVED', reviewedBy: 'ADA', reviewedAt: '2026-12-01', source: { kind: 'ADA_EDITORIAL', note: 'n' }, owner: 'ADA',
      documentType: 'NOTE_SITUATION', form: 'SHORT', audiences: ['CITIZEN'], label: L('Test'), sections: [{ key: 'sx', label: L('S'), fields: [{ ref: 'situation_summary', requirement: 'optional' }] }] };
    expect(validateTrame(base, lib)).toEqual([]);
    expect(validateTrame({ ...base, label: { ...L('x'), fr: '<script>alert(1)</script>' } }, lib).join(' ')).toMatch(/markup/);
    expect(validateTrame({ ...base, label: { ...L('x'), en: '${process.env.SECRET}' } }, lib).join(' ')).toMatch(/markup/);
    expect(validateTrame({ ...base, label: { fr: 'x' } }, lib).join(' ')).toMatch(/missing en/);
    expect(validateTrame({ ...base, onLoad: 'eval(1)' }, lib).join(' ')).toMatch(/unknown property onLoad/);
    expect(validateTrame({ ...base, sections: [{ key: 's', label: L('S'), fields: [{ ref: 'internal_contacts', requirement: 'optional' }] }] }, lib).join(' ')).toMatch(/internal-only/);
    expect(validateTrame({ ...base, sections: [{ key: 's', label: L('S'), fields: [{ ref: 'not_a_field', requirement: 'optional' }] }] }, lib).join(' ')).toMatch(/unknown field/);
    expect(validateTrame({ ...base, computed: [{ key: 'k', op: 'eval', label: L('k') }] }, lib).join(' ')).toMatch(/not allowed/);
    expect(validateTrame({ ...base, sections: [{ key: 's', label: L('S'), fields: [{ ref: 'information_shared', requirement: 'optional', showIf: { field: 'person_agreed_to_share', equals: true } }] }] }, lib).join(' ')).toMatch(/earlier field/);
    const { validateField } = registryFns;
    expect(validateField('bad_field', { type: 'html', label: L('x') }).join(' ')).toMatch(/unknown type/);
    expect(validateField('bad_field', { type: 'text', label: L('x'), maxLength: 10, purpose: 'X_Y', classification: { storageClass: 'CASE_NARRATIVE', sensitivity: 'PERSONAL', retentionRef: 'RRR', analyticsEligible: true } }).join(' ')).toMatch(/analytics-eligible/);
  });

  it('answers: states, required, conditionals, sanitisation, amounts, domains; exact budget arithmetic', () => {
    const t = resolveTrame(libraryTrame('note_coordination'));
    const v = validateAnswers(t, { document_date: { value: '2026-11-30' }, coordination_purpose: { value: 'HANDOVER' }, partner_label: { value: 'CCAS‮evil\u0007 \n Strasbourg' },
      person_agreed_to_share: { value: false }, information_shared: { value: 'ne doit pas rester' } }, { final: true });
    expect(v.ok, JSON.stringify(v.errors)).toBe(true);
    expect(v.answers.partner_label.value).toBe('CCASevil Strasbourg');
    expect(v.answers.information_shared).toBeUndefined();   // hidden by its condition: dropped
    const miss = validateAnswers(t, { document_date: { state: 'NOT_COLLECTED' }, coordination_purpose: { state: 'UNKNOWN' } }, { final: true });
    expect(miss.errors).toEqual(expect.arrayContaining([{ field: 'document_date', code: 'REQUIRED' }, { field: 'partner_label', code: 'REQUIRED' }]));
    expect(miss.errors.find((e) => e.field === 'coordination_purpose')).toBeUndefined();   // « inconnu » chosen explicitly is an answer
    const e = resolveTrame(libraryTrame('entretien_initial'));
    expect(validateAnswers(e, { needs_domains: { value: ['logement', 'violences'] } }).errors).toEqual([{ field: 'needs_domains', code: 'INVALID_DOMAIN' }]);
    expect(validateAnswers(e, { foo: { value: 'x' } }).errors).toEqual([{ field: 'foo', code: 'UNKNOWN_FIELD' }]);
    expect(validateAnswers(e, { document_date: { value: '2026-02-30' } }).errors).toEqual([{ field: 'document_date', code: 'INVALID_DATE' }]);
    expect([centsOf('1 234,50'), centsOf('1234.5'), centsOf('12,345'), centsOf('-3'), centsOf('=1+1')]).toEqual([123450, 123450, null, null, null]);
    const b = resolveTrame(libraryTrame('budget'));
    const ans = validateAnswers(b, { income_work: { value: '1200,10' }, income_benefits: { value: '300.05' }, expense_housing: { value: '650' }, expense_food: { value: '250,20' }, expense_debts: { state: 'NOT_APPLICABLE' } }).answers;
    const c = computeTrame(b, ans);
    expect(c.total_income).toMatchObject({ cents: 150015, value: '1500.15', missing: ['income_other'] });
    expect(c.total_expense).toMatchObject({ cents: 90020, value: '900.20', missing: ['expense_energy', 'expense_transport', 'expense_other'] });
    expect(c.balance).toMatchObject({ cents: 59995, value: '599.95' });
    const neg = computeTrame(b, validateAnswers(b, { income_work: { value: '100' }, expense_housing: { value: '250,5' } }).answers);
    expect(neg.balance.value).toBe('-150.50');
  });
});

const registryFns = await import('../../api/_services/trames.js');

describe('R11 phase C — renderer', () => {
  const body = { schema: 'ada.case-document/1', documentId: 'd', versionNumber: 2, documentType: 'BILAN_FIN', language: 'ar', title: 'حصيلة <b>نهاية</b>', structureName: 'Org "A" & B',
    template: resolveTrame(libraryTrame('bilan_fin')), excluded: ['referrals_summary'],
    answers: { document_date: { state: 'VALUE', origin: 'MANUAL', value: '2026-11-30' }, outcome_summary: { state: 'VALUE', origin: 'MANUAL', value: '=cmd|calc <img src=x onerror=alert(1)>' },
      citizen_view: { state: 'UNKNOWN', origin: 'MANUAL' }, person_display: { state: 'VALUE', origin: 'OVERRIDE', value: 'Camille Exemple', overrideReason: 'demande' },
      closure_reason: { state: 'VALUE', origin: 'MANUAL', value: 'GOALS_MET' }, referrals_summary: { state: 'VALUE', origin: 'PREFILL', value: ['Orientation secrète'] } },
    computed: {}, catalogueTitles: {}, domainLabels: {} };
  it('canonical bytes are stable whatever the key order', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 1, e: 2 }] } })).toBe('{"a":{"c":[3,{"e":2,"f":1}],"d":2},"b":1}');
    expect(canonicalJson(body)).toBe(canonicalJson(JSON.parse(JSON.stringify(body))));
  });
  it('HTML: escaped, self-contained, RTL, accessible structure; excluded fields absent; override labelled', () => {
    const h = renderHtml(body, { sha256: 'a'.repeat(64) });
    expect(h).toContain('<html lang="ar" dir="rtl">');
    expect(h).toContain("default-src 'none'");
    expect(h).not.toMatch(/<script|<img|<b>|onerror=(?!alert)/);
    expect(h).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(h).toContain('Org &quot;A&quot; &amp; B');
    expect(h).not.toContain('Orientation secrète');
    expect(h).toMatch(/<h1>.*<\/h1>/); expect(h).toMatch(/<h2 id="s-/);
    expect(h).toContain('إدخال يدوي');   // the override is labelled in the document language
    expect(h).toContain('a'.repeat(64));
    const m = documentModel(body);
    expect(m.dir).toBe('rtl');
    expect(m.sections.flatMap((s) => s.items).find((i) => i.key === 'citizen_view').lines).toEqual(['غير معروف']);
  });
  it('CSV neutralises formula starters; file names carry no personal data', () => {
    const csv = renderCsv(body);
    expect(csv).toContain(`"'=cmd|calc`); expect(csv).not.toMatch(/(^|,)"[=+\-@]/m);
    expect(safeFileName('BILAN_FIN', 2, 'html')).toBe('bilan_fin-v2.html');
    expect(safeFileName('../Camille<x>', 1, 'j$son')).toBe('camillex-v1.json');
  });
});

describe('R11 phase C — acknowledgement wording and gating', () => {
  it('intent texts are versioned in six languages and say what the act is not', () => {
    expect(ACK_TEXT_VERSION).toBe('ack.1');
    for (const lang of ACK_LANGS) for (const intent of INTENTS) {
      const x = ackText({ intent, language: lang, version: 3, sha256: 'b'.repeat(64) });
      expect(x?.statement, `${lang} ${intent}`).toContain('bbbbbbbbbbbb');
      expect(x.textVersion).toBe('ack.1');
    }
    expect(ackText({ intent: 'AGREE_CONTENT', language: 'fr', version: 1, sha256: 'c'.repeat(64) }).notice).toMatch(/pas une signature électronique certifiée/);
    expect(ackText({ intent: 'AGREE_CONTENT', textVersion: 'ack.9', language: 'fr', version: 1, sha256: 'c'.repeat(64) })).toBeNull();
    expect(EVIDENCE_LEVELS).toEqual(['NATIVE_ACKNOWLEDGEMENT', 'PAPER_RECORDED']);
  });
  it('no interface language calls the native acknowledgement a qualified or advanced signature (only in a negation)', () => {
    const files = [...['en', 'de', 'tr', 'uk', 'ar'].flatMap((l) => [`src/i18n/locales/${l}/casedocs.json`, `src/i18n/locales/${l}/casework.json`]),
      'src/lib/caseDocumentLabels.js', 'src/lib/acknowledgementTexts.js', 'src/components/casework/CaseDocuments.jsx', 'src/pages/CompteDocuments.jsx', 'src/lib/caseDocumentRender.js'];
    const NEG = /(pas |not |keine|değil|не |ليس|وليست|ni |neither|nor)/i;
    const extra = [/qualifizierte elektronische Signatur/i, /nitelikli elektronik imza/i, /кваліфікований електронний підпис/i, /توقيعاً إلكترونياً مؤهلاً/];
    for (const f of files) {
      const text = fs.readFileSync(path.join(process.cwd(), f), 'utf8');
      for (const re of [...FORBIDDEN_LABELS, ...extra]) {
        for (const m of text.matchAll(new RegExp(re.source, `${re.flags.replace('g', '')}g`))) {
          const before = text.slice(Math.max(0, m.index - 40), m.index);
          expect(NEG.test(before) || /değil|не|ليس|وليست/.test(text.slice(m.index, m.index + 60)), `${f}: « ${text.slice(Math.max(0, m.index - 40), m.index + 40)} »`).toBe(true);
        }
      }
    }
  });
  it('routes are behind pro.case_management; an assisted session never reaches the person’s documents', () => {
    expect(capabilitiesOfRoute('pro/case-documents')).toEqual(['pro.case_management']);
    expect(capabilitiesOfRoute('citizen/case-documents')).toEqual(['pro.case_management']);
    for (const areas of [['RDV'], ['PARCOURS'], ['RDV', 'PARCOURS', 'MESSAGES', 'DOSSIERS']]) {
      expect(assistDecision('/api/citizen/case-documents', 'POST', { sid: 'x', areas, until: Date.now() + 1e6 }).allow).toBe(false);
      expect(assistDecision('/api/citizen/case-documents', 'GET', { sid: 'x', areas, until: Date.now() + 1e6 }).allow).toBe(false);
    }
  });
});
