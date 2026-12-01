/**
 * R11 phase D — the request-action catalogue (src/lib/rdvRequestCatalogue.js) and its server-side validation: mandatory structured refusal with a
 * standard explanation, OTHER / « not enough » needs a short additional text, plain text only; clarification codes; one list extending R44's codes;
 * six languages for every code. Register D2-§4-01…05; audit AUD-008.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CLARIFICATION_CODES, NOT_A_REFUSAL, REFUSAL_CATALOGUE, REFUSAL_REASON_CODES_V2, REQUEST_ACTION_KINDS, cleanFreeText, refusalExplanationFr, validateClarification, validateRefusal,
} from '../../src/lib/rdvRequestCatalogue.js';
import { REFUSAL_REASON_CODES } from '../../src/lib/refusalReasons.js';

describe('refusal validation (server-side)', () => {
  it('a refusal needs a structured reason AND a standard explanation allowed for that reason', () => {
    expect(validateRefusal({})).toEqual({ ok: false, code: 'REFUSAL_REASON_REQUIRED' });
    expect(validateRefusal({ reasonCode: 'MAYBE' })).toEqual({ ok: false, code: 'REFUSAL_REASON_REQUIRED' });
    expect(validateRefusal({ reasonCode: 'NO_CAPACITY' })).toEqual({ ok: false, code: 'CITIZEN_EXPLANATION_REQUIRED' });
    expect(validateRefusal({ reasonCode: 'NO_CAPACITY', citizenExplanationCode: 'NOT_SUITABLE_DIRECTORY' })).toEqual({ ok: false, code: 'CITIZEN_EXPLANATION_REQUIRED' });
    expect(validateRefusal({ reasonCode: 'NO_CAPACITY', citizenExplanationCode: 'NO_CAPACITY_LATER' })).toEqual({ ok: true, reasonCode: 'NO_CAPACITY', citizenExplanationCode: 'NO_CAPACITY_LATER', citizenExtra: null });
  });
  it('OTHER, or a standard sentence marked insufficient, requires an additional explanation', () => {
    expect(validateRefusal({ reasonCode: 'OTHER', citizenExplanationCode: 'OTHER_CONTACT' })).toEqual({ ok: false, code: 'CITIZEN_EXTRA_REQUIRED' });
    expect(validateRefusal({ reasonCode: 'OTHER', citizenExplanationCode: 'OTHER_CONTACT', citizenExtra: '   ' })).toEqual({ ok: false, code: 'CITIZEN_EXTRA_REQUIRED' });
    expect(validateRefusal({ reasonCode: 'NOT_SUITABLE', citizenExplanationCode: 'NOT_SUITABLE_DIRECTORY', standardInsufficient: true })).toEqual({ ok: false, code: 'CITIZEN_EXTRA_REQUIRED' });
    expect(validateRefusal({ reasonCode: 'OTHER', citizenExplanationCode: 'OTHER_CONTACT', citizenExtra: ' Le service ferme le 15 janvier. ' }))
      .toEqual({ ok: true, reasonCode: 'OTHER', citizenExplanationCode: 'OTHER_CONTACT', citizenExtra: 'Le service ferme le 15 janvier.' });
  });
  it('free text is plain and bounded (no markup, 5–500 characters)', () => {
    expect(cleanFreeText('<b>x</b> hello')).toEqual({ ok: false, code: 'TEXT_MARKUP' });
    expect(cleanFreeText('abc')).toEqual({ ok: false, code: 'TEXT_TOO_SHORT' });
    expect(cleanFreeText('x'.repeat(501))).toEqual({ ok: false, code: 'TEXT_TOO_LONG' });
    expect(cleanFreeText(42)).toEqual({ ok: false, code: 'TEXT_INVALID' });
    expect(cleanFreeText('ligne 1\r\nligne 2\u0007')).toEqual({ ok: true, value: 'ligne 1\nligne 2' });
  });
});

describe('clarification and kinds', () => {
  it('a clarification needs a standard question; OTHER needs its text; it is never a refusal', () => {
    expect(validateClarification({})).toEqual({ ok: false, code: 'CLARIFICATION_QUESTION_REQUIRED' });
    expect(validateClarification({ questionCode: 'OTHER' })).toEqual({ ok: false, code: 'CITIZEN_EXTRA_REQUIRED' });
    expect(validateClarification({ questionCode: 'DOCUMENTS_NEEDED' })).toEqual({ ok: true, questionCode: 'DOCUMENTS_NEEDED', citizenExtra: null });
    expect(NOT_A_REFUSAL).toEqual(expect.arrayContaining(['REQUEST_CLARIFICATION', 'REASSIGN_INTERNAL', 'PROPOSE_SLOT', 'PROPOSE_TRANSFER']));
    expect(NOT_A_REFUSAL).not.toContain('REFUSE');
    expect([...REQUEST_ACTION_KINDS].sort()).toEqual(['ACCEPT', 'PROPOSE_SLOT', 'PROPOSE_TRANSFER', 'REASSIGN_INTERNAL', 'REFUSE', 'REQUEST_CLARIFICATION']);
  });
  it('one list: the R44 codes are kept with their meaning; every code fits the ledger CHECK', () => {
    for (const c of REFUSAL_REASON_CODES) expect(REFUSAL_REASON_CODES_V2).toContain(c);
    expect(refusalExplanationFr('NOT_SUITABLE_DIRECTORY')).toBe('La structure indique que cette demande ne relève pas de ses services. Vous pouvez chercher une autre structure dans l’annuaire.');
    expect(refusalExplanationFr('unknown')).toBe(REFUSAL_CATALOGUE.OTHER.OTHER_CONTACT);
    const codes = [...REFUSAL_REASON_CODES_V2, ...Object.values(REFUSAL_CATALOGUE).flatMap((g) => Object.keys(g)), ...CLARIFICATION_CODES];
    for (const c of codes) expect(c).toMatch(/^[A-Z][A-Z0-9_]{1,63}$/);
  });
  it('the screens show exactly the catalogue sentences in French, and every code has its text in the five other languages (booking:request.*)', async () => {
    const { explanationText, questionText, reasonLabel } = await import('../../src/lib/rdvRequestText.js');
    const fr = (/** @type {string} */ _k, /** @type {string} */ fallback) => fallback;
    for (const group of Object.values(REFUSAL_CATALOGUE)) for (const [code, sentence] of Object.entries(group)) expect(explanationText(fr, code)).toBe(sentence);
    for (const q of CLARIFICATION_CODES) expect(questionText(fr, q)).toBeTruthy();
    const dir = path.resolve('src/i18n/locales');
    for (const lang of ['en', 'tr', 'ar', 'de', 'uk']) {
      const booking = JSON.parse(fs.readFileSync(path.join(dir, lang, 'booking.json'), 'utf8'));
      const r = { reason: {}, explanation: {}, question: {} };   // flat keys « request.<group>.<CODE> »
      for (const [k, v] of Object.entries(booking)) { const m = /^request\.(reason|explanation|question)\.([A-Z_]+)$/.exec(k); if (m) r[m[1]][m[2]] = v; }
      for (const [reason, group] of Object.entries(REFUSAL_CATALOGUE)) {
        expect(r.reason?.[reason], `${lang} reason ${reason}`).toBeTruthy();
        expect(reasonLabel((k) => k, reason)).toBe(`booking:request.reason.${reason}`);
        for (const code of Object.keys(group)) expect(r.explanation?.[code], `${lang} ${code}`).toBeTruthy();
      }
      for (const q of CLARIFICATION_CODES) expect(r.question?.[q], `${lang} question ${q}`).toBeTruthy();
    }
  });
});
