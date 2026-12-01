// @ts-check
/**
 * R11 phase C — the ONE renderer of an individual case document (directive 01 §7.4), shared by the server (LAB: api/_services/case-documents.js) and the
 * browser (deployed: the body is read at the HDS service and rendered here). Pure functions, no DOM, no network:
 *   canonicalBytes(body)  the exact bytes that are stored, hashed (SHA-256) and acknowledged: canonical JSON (sorted keys, no spaces, UTF-8)
 *   documentModel(body)   sections → fields → display lines, in the document's language (states « sans objet / inconnu / non renseigné » are visible;
 *                         a manual override and a reviewed AI wording are labelled; nothing is inferred)
 *   renderHtml(body, o)   a standalone, accessible HTML file: lang/dir, headings, a definition list per section, print CSS, NO script, NO remote asset
 *                         (a Content-Security-Policy meta forbids every fetch), every text escaped
 *   renderCsv(body)       field, label, state, value — every cell through csvCell (formula starters neutralised)
 * The rendering is deterministic: the same body gives the same bytes, so a person can check the hash of what they downloaded.
 */
import { csvLine } from './csv.js';

export const BODY_SCHEMA = 'ada.case-document/1';
export const DOC_LANGS = Object.freeze(['fr', 'en', 'de', 'tr', 'uk', 'ar']);
export const RTL_LANGS = Object.freeze(['ar']);

/** @param {unknown} s */
export function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** @param {any} v @returns {any} */
function sortDeep(v) {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, sortDeep(v[k])]));
  return v;
}
/** @param {any} body @returns {string} */
export const canonicalJson = (body) => JSON.stringify(sortDeep(body));
/** @param {any} body @returns {Uint8Array} */
export const canonicalBytes = (body) => new TextEncoder().encode(canonicalJson(body));

/** the fixed wording of the renderer, per document language (a document is written in one language, chosen by the professional) */
const W = {
  fr: { na: 'Sans objet', unknown: 'Inconnu', notCollected: 'Non renseigné', prefill: 'Repris du dossier', override: 'Saisie manuelle (remplace la donnée du dossier) : {r}', ai: 'Formulation proposée par une IA locale, relue et reprise par le professionnel',
    yes: 'Oui', no: 'Non', version: 'Version {n}', hash: 'Empreinte SHA-256 du contenu : {h}', footer: 'Document établi par la structure nommée ci-dessus avec AccesDirectAide. Ce document n’est pas signé électroniquement ; un accord ou un accusé de lecture éventuel est enregistré à part.',
    draft: 'BROUILLON — non finalisé', computed: 'Calcul', missing: 'montants non indiqués : {n}', source: 'source : {s}', unverified: 'source à vérifier (saisie manuelle)', provided: 'fournie', requested: 'demandée', missingDoc: 'manquante', notApplicable: 'sans objet', DEADLINE: 'Échéance', RENEWAL: 'Renouvellement', APPEAL: 'Recours' },
  en: { na: 'Not applicable', unknown: 'Unknown', notCollected: 'Not recorded', prefill: 'Taken from the case record', override: 'Manual entry (replaces the case data): {r}', ai: 'Wording suggested by a local AI, reviewed and adopted by the professional',
    yes: 'Yes', no: 'No', version: 'Version {n}', hash: 'SHA-256 fingerprint of the content: {h}', footer: 'Document issued by the organisation named above using AccesDirectAide. This document is not electronically signed; any agreement or read receipt is recorded separately.',
    draft: 'DRAFT — not finalised', computed: 'Calculation', missing: 'amounts not given: {n}', source: 'source: {s}', unverified: 'source to check (manual entry)', provided: 'provided', requested: 'requested', missingDoc: 'missing', notApplicable: 'not applicable', DEADLINE: 'Deadline', RENEWAL: 'Renewal', APPEAL: 'Appeal' },
  de: { na: 'Entfällt', unknown: 'Unbekannt', notCollected: 'Nicht erfasst', prefill: 'Aus der Fallakte übernommen', override: 'Manuelle Eingabe (ersetzt die Aktendaten): {r}', ai: 'Von einer lokalen KI vorgeschlagene, von der Fachkraft geprüfte und übernommene Formulierung',
    yes: 'Ja', no: 'Nein', version: 'Version {n}', hash: 'SHA-256-Fingerabdruck des Inhalts: {h}', footer: 'Dokument der oben genannten Einrichtung, erstellt mit AccesDirectAide. Dieses Dokument ist nicht elektronisch signiert; eine Zustimmung oder Lesebestätigung wird gesondert erfasst.',
    draft: 'ENTWURF — nicht abgeschlossen', computed: 'Berechnung', missing: 'nicht angegebene Beträge: {n}', source: 'Quelle: {s}', unverified: 'Quelle prüfen (manuelle Eingabe)', provided: 'vorhanden', requested: 'angefordert', missingDoc: 'fehlt', notApplicable: 'entfällt', DEADLINE: 'Frist', RENEWAL: 'Verlängerung', APPEAL: 'Rechtsbehelf' },
  tr: { na: 'Geçerli değil', unknown: 'Bilinmiyor', notCollected: 'Girilmedi', prefill: 'Dosyadan alındı', override: 'Elle giriş (dosya verisinin yerine): {r}', ai: 'Yerel bir yapay zekânın önerdiği, uzmanın okuyup benimsediği ifade',
    yes: 'Evet', no: 'Hayır', version: 'Sürüm {n}', hash: 'İçeriğin SHA-256 parmak izi: {h}', footer: 'Belge, yukarıda adı geçen kuruluş tarafından AccesDirectAide ile düzenlenmiştir. Bu belge elektronik olarak imzalanmamıştır; olası bir onay veya okundu bilgisi ayrıca kaydedilir.',
    draft: 'TASLAK — tamamlanmadı', computed: 'Hesaplama', missing: 'girilmemiş tutarlar: {n}', source: 'kaynak: {s}', unverified: 'kaynak doğrulanmalı (elle giriş)', provided: 'verildi', requested: 'istendi', missingDoc: 'eksik', notApplicable: 'geçerli değil', DEADLINE: 'Son tarih', RENEWAL: 'Yenileme', APPEAL: 'İtiraz' },
  uk: { na: 'Не стосується', unknown: 'Невідомо', notCollected: 'Не заповнено', prefill: 'Взято зі справи', override: 'Ручне введення (замість даних справи): {r}', ai: 'Формулювання, запропоноване локальним ШІ, перевірене і прийняте фахівцем',
    yes: 'Так', no: 'Ні', version: 'Версія {n}', hash: 'Відбиток SHA-256 вмісту: {h}', footer: 'Документ складено зазначеною вище організацією за допомогою AccesDirectAide. Документ не підписано електронним підписом; можлива згода чи підтвердження прочитання фіксуються окремо.',
    draft: 'ЧЕРНЕТКА — не завершено', computed: 'Розрахунок', missing: 'не вказані суми: {n}', source: 'джерело: {s}', unverified: 'джерело перевірити (ручне введення)', provided: 'надано', requested: 'запитано', missingDoc: 'бракує', notApplicable: 'не стосується', DEADLINE: 'Строк', RENEWAL: 'Поновлення', APPEAL: 'Оскарження' },
  ar: { na: 'لا ينطبق', unknown: 'غير معروف', notCollected: 'غير مُدخَل', prefill: 'مأخوذ من الملف', override: 'إدخال يدوي (بدلاً من بيانات الملف): {r}', ai: 'صياغة اقترحها ذكاء اصطناعي محلي، راجعها المهني واعتمدها',
    yes: 'نعم', no: 'لا', version: 'الإصدار {n}', hash: 'بصمة SHA-256 للمحتوى: {h}', footer: 'وثيقة صادرة عن الجهة المذكورة أعلاه باستخدام AccesDirectAide. هذه الوثيقة غير موقعة إلكترونياً؛ وتُسجَّل أي موافقة أو إقرار بالقراءة بشكل منفصل.',
    draft: 'مسودة — غير نهائية', computed: 'الحساب', missing: 'مبالغ غير مذكورة: {n}', source: 'المصدر: {s}', unverified: 'المصدر قيد التحقق (إدخال يدوي)', provided: 'مُقدَّمة', requested: 'مطلوبة', missingDoc: 'ناقصة', notApplicable: 'لا ينطبق', DEADLINE: 'موعد نهائي', RENEWAL: 'تجديد', APPEAL: 'طعن' },
};
/** @param {string} lang */
export const wordsOf = (lang) => /** @type {Record<string, string>} */ (W[/** @type {keyof typeof W} */ (DOC_LANGS.includes(lang) ? lang : 'fr')]);
/** @param {string} s @param {Record<string, string | number>} v */
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));
/** @param {any} i18n @param {string} lang */
export const pick = (i18n, lang) => (i18n && typeof i18n === 'object' ? i18n[lang] || i18n.fr || '' : String(i18n ?? ''));

/**
 * @param {any} body the stored document body
 * @returns {{ title: string, lang: string, dir: 'rtl' | 'ltr', structureName: string, version: number | null, sections: { key: string, title: string, items: { key: string, label: string, lines: string[], note: string | null, state: string }[] }[], computed: { key: string, label: string, value: string, note: string | null }[] }}
 */
export function documentModel(body) {
  const lang = DOC_LANGS.includes(body?.language) ? body.language : 'fr';
  const w = wordsOf(lang);
  const answers = body?.answers || {};
  const titles = body?.catalogueTitles || {};
  const sections = (body?.template?.sections || []).map((/** @type {any} */ s) => ({
    key: s.key, title: pick(s.label, lang),
    items: s.fields.filter((/** @type {any} */ f) => body?.excluded?.includes?.(f.key) !== true).map((/** @type {any} */ f) => {
      const a = answers[f.key];
      if (f.type === 'statement') return { key: f.key, label: pick(f.label, lang), lines: [pick(f.text, lang)], note: null, state: 'STATEMENT' };
      if (!a || a.state === 'NOT_COLLECTED') return { key: f.key, label: pick(f.label, lang), lines: [w.notCollected], note: null, state: 'NOT_COLLECTED' };
      if (a.state === 'NOT_APPLICABLE') return { key: f.key, label: pick(f.label, lang), lines: [w.na], note: null, state: a.state };
      if (a.state === 'UNKNOWN') return { key: f.key, label: pick(f.label, lang), lines: [w.unknown], note: null, state: a.state };
      /** @type {string[]} */ let lines = [];
      const v = a.value;
      const opt = (/** @type {string} */ c) => pick((f.options || []).find((/** @type {any} */ o) => o.code === c)?.label, lang) || c;
      switch (f.type) {
        case 'select': lines = [opt(v)]; break;
        case 'multiselect': lines = (v || []).map(opt); break;
        case 'domains': lines = (v || []).map((/** @type {string} */ d) => (body?.domainLabels?.[d]) || d); break;
        case 'checklist': lines = Object.entries(v || {}).map(([k, st]) => `${opt(k)} — ${({ PROVIDED: w.provided, MISSING: w.missingDoc, REQUESTED: w.requested, NOT_APPLICABLE: w.notApplicable })[/** @type {string} */ (st)] || st}`); break;
        case 'boolean': lines = [v ? w.yes : w.no]; break;
        case 'money': lines = [`${v} €`]; break;
        case 'deadline_list': lines = (v || []).map((/** @type {any} */ d) => `${w[d.kind] || d.kind} · ${d.date} · ${d.label} (${d.sourceRef && titles[d.sourceRef] ? fill(w.source, { s: titles[d.sourceRef] }) : w.unverified})`); break;
        case 'prefill': lines = a.origin === 'OVERRIDE' ? String(v).split('\n') : (v || []); break;
        default: lines = String(v ?? '').split('\n');
      }
      const note = a.origin === 'OVERRIDE' ? fill(w.override, { r: a.overrideReason || '' }) : a.origin === 'PREFILL' ? w.prefill : a.origin === 'AI_REVIEWED' ? w.ai : null;
      return { key: f.key, label: pick(f.label, lang), lines, note, state: 'VALUE' };
    }),
  })).filter((/** @type {any} */ s) => s.items.length);
  const computed = Object.entries(body?.computed || {}).map(([k, c]) => {
    const cc = /** @type {any} */ (c);
    return { key: k, label: pick(cc.label, lang), value: `${cc.value} €`, note: cc.missing?.length ? fill(w.missing, { n: cc.missing.length }) : null };
  });
  return { title: String(body?.title || ''), lang, dir: RTL_LANGS.includes(lang) ? 'rtl' : 'ltr', structureName: String(body?.structureName || ''), version: body?.versionNumber ?? null, sections, computed };
}

/**
 * A standalone accessible HTML file. No script, no remote asset (CSP default-src 'none'); every text escaped.
 * @param {any} body @param {{ sha256?: string | null, draft?: boolean, issuedAt?: string | null }} [o]
 */
export function renderHtml(body, o = {}) {
  const m = documentModel(body);
  const w = wordsOf(m.lang);
  const e = escapeHtml;
  const parts = [];
  parts.push('<!doctype html>');
  parts.push(`<html lang="${e(m.lang)}" dir="${m.dir}"><head><meta charset="utf-8">`);
  parts.push('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src \'none\'; form-action \'none\'">');
  parts.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
  parts.push(`<title>${e(m.title)}</title>`);
  parts.push('<style>body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans","Noto Sans Arabic",sans-serif;color:#111;background:#fff;max-width:46rem;margin:1.5rem auto;padding:0 1rem;line-height:1.5}h1{font-size:1.5rem}h2{font-size:1.15rem;border-bottom:1px solid #444;padding-bottom:.2rem;margin-top:1.5rem}dt{font-weight:700;margin-top:.6rem}dd{margin-inline-start:0}dd p{margin:.1rem 0;white-space:pre-wrap}.note{font-size:.85rem;font-style:italic}.draft{border:2px solid #000;padding:.4rem;font-weight:700}footer{margin-top:2rem;border-top:1px solid #444;font-size:.85rem}@media print{body{margin:0;max-width:none}h2{break-after:avoid}dt{break-after:avoid}}</style>');
  parts.push('</head><body><main>');
  if (o.draft) parts.push(`<p class="draft" role="note">${e(w.draft)}</p>`);
  parts.push(`<header><p>${e(m.structureName)}</p><h1>${e(m.title)}</h1>${m.version !== null ? `<p>${e(fill(w.version, { n: m.version }))}</p>` : ''}</header>`);
  for (const s of m.sections) {
    parts.push(`<section aria-labelledby="s-${e(s.key)}"><h2 id="s-${e(s.key)}">${e(s.title)}</h2><dl>`);
    for (const it of s.items) parts.push(`<dt>${e(it.label)}</dt><dd>${it.lines.map((l) => `<p>${e(l)}</p>`).join('')}${it.note ? `<p class="note">${e(it.note)}</p>` : ''}</dd>`);
    parts.push('</dl></section>');
  }
  if (m.computed.length) {
    parts.push(`<section aria-labelledby="s-computed"><h2 id="s-computed">${e(w.computed)}</h2><dl>`);
    for (const c of m.computed) parts.push(`<dt>${e(c.label)}</dt><dd><p>${e(c.value)}</p>${c.note ? `<p class="note">${e(c.note)}</p>` : ''}</dd>`);
    parts.push('</dl></section>');
  }
  parts.push(`</main><footer><p>${e(w.footer)}</p>${o.sha256 ? `<p>${e(fill(w.hash, { h: o.sha256 }))}</p>` : ''}</footer></body></html>`);
  return parts.join('\n');
}

/** CSV of the permitted fields: one line per field (formula starters neutralised by csvCell) @param {any} body */
export function renderCsv(body) {
  const m = documentModel(body);
  const lines = [csvLine(['section', 'field', 'label', 'state', 'value', 'note'])];
  for (const s of m.sections) for (const it of s.items) lines.push(csvLine([s.key, it.key, it.label, it.state, it.lines.join(' | '), it.note || '']));
  for (const c of m.computed) lines.push(csvLine(['computed', c.key, c.label, 'VALUE', c.value, c.note || '']));
  return `${lines.join('\r\n')}\r\n`;
}

/** a file name with no personal data: type + version + date @param {string} type @param {number} version @param {string} ext */
export const safeFileName = (type, version, ext) => `${String(type || 'document').toLowerCase().replace(/[^a-z0-9_-]/g, '')}-v${Number(version) || 0}.${ext.replace(/[^a-z]/g, '')}`;
