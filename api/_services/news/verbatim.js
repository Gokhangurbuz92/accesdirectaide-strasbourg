/**
 * B18 — the « verbatim » lane of the news (CNIL, Défenseur des droits). Their terms allow the texts only UNCHANGED (CNIL: CC BY-ND 4.0 FR; Défenseur
 * des droits: CRPA L322-1, no distortion of meaning, source and date cited), never their images. So, for a source the registry marks `verbatim: true`:
 *   - the RSS title and description are stored as the publisher wrote them: only the HTML is turned into text (tags removed, entities decoded,
 *     spacing tidied) and the feed's technical metadata blocks (repeated title, keyword list, author account, timestamp) are dropped — never a word
 *     of the text itself is changed, cut or added;
 *   - no summary, no FALC text, no key points, no translation, no image — nothing written by ADA or by a model is attached to the item;
 *   - every card and article shows « Extrait », the attribution line, the licence link, the extraction date and the link to the original.
 * Pure functions: no network, no database.
 */

/** the fields that hold the publisher's words or a text derived from them: a verbatim item keeps them as ingested (or empty for the derived ones) */
export const VERBATIM_LOCKED_FIELDS = Object.freeze(['titre', 'resume', 'contenu', 'summary_falc', 'key_points_falc', 'image_url']);
/** an excerpt longer than this is refused (never cut: a cut text is a modified text) */
export const VERBATIM_MAX_EXCERPT = 5000;

const NAMED = /** @type {Record<string, string>} */ ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', ndash: '–', mdash: '—', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ocirc: 'ô', icirc: 'î', iuml: 'ï', ucirc: 'û', ugrave: 'ù', Eacute: 'É', Agrave: 'À', oelig: 'œ', deg: '°', euro: '€', shy: '' });
/** one pass of HTML entity decoding (named entities above, decimal and hexadecimal ones); an unknown entity is kept as written @param {string} s */
function decodeOnce(s) {
  return s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,10});/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return Object.prototype.hasOwnProperty.call(NAMED, e) ? NAMED[e] : m;
  });
}
/** entities decoded until stable (feeds double-encode: CNIL writes « &amp;nbsp; » for a non-breaking space), at most 3 passes @param {string} s */
export function decodeEntities(s) {
  let out = String(s ?? '');
  for (let i = 0; i < 3; i += 1) { const next = decodeOnce(out); if (next === out) break; out = next; }
  return out;
}

/**
 * Feed metadata blocks that are not part of the text (Drupal fields of the Défenseur des droits feed): the repeated title, the keyword list, the page
 * author's account and the timestamp. The element is removed with everything inside it, matched by its class.
 */
const METADATA_CLASSES = Object.freeze(['field--name-title', 'field--name-uid', 'field--name-created', 'tag-term']);
/** @param {string} html */
function removeMetadataBlocks(html) {
  let out = html;
  for (let guard = 0; guard < 50; guard += 1) {
    const open = new RegExp(`<([a-z][a-z0-9]*)\\b[^>]*\\bclass\\s*=\\s*["'][^"']*(?:${METADATA_CLASSES.map((c) => c.replace(/-/g, '\\-')).join('|')})[^"']*["'][^>]*>`, 'i').exec(out);
    if (!open) break;
    const tag = open[1].toLowerCase();
    const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
    re.lastIndex = open.index + open[0].length;
    let depth = 1; let end = -1; let m;
    while ((m = re.exec(out))) { depth += m[1] ? -1 : 1; if (depth === 0) { end = m.index + m[0].length; break; } }
    out = out.slice(0, open.index) + (end === -1 ? '' : out.slice(end));   // an unclosed block runs to the end: it is metadata, not text
  }
  return out;
}

/**
 * The publisher's text as plain text, with the same words: tags removed (a line break for <br> and block ends), entities decoded, runs of spaces and
 * tabs made one space, each line trimmed, empty lines dropped. Non-breaking spaces stay as published. @param {unknown} html @returns {string}
 */
export function verbatimText(html) {
  let s = String(html ?? '');
  s = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  s = removeMetadataBlocks(s);
  s = s.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6]|blockquote|tr)\s*>/gi, '\n');
  s = s.replace(/<[^>]*>/g, ' ');
  s = decodeEntities(s);
  return s.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t\f\v]+/g, ' ').trim()).filter(Boolean).join('\n');
}

/** a title as plain text on one line (same words) @param {unknown} raw */
export const verbatimTitle = (raw) => verbatimText(raw).replace(/\n+/g, ' ').trim();

/** @typedef {{ id?: string, verbatim?: boolean, enabled?: boolean, status?: string, rights?: Record<string, unknown>, attribution?: string, licence?: string, licenceUrl?: string, evidenceUrl?: string, verifiedAt?: string, hosts?: string[], publisher?: string, name?: string }} VerbatimSource */

/**
 * What a verbatim source must carry before anything is shown (fail-closed). Empty = valid. @param {VerbatimSource | null | undefined} s @returns {string[]}
 */
export function verbatimSourceProblems(s) {
  if (!s || s.verbatim !== true) return ['NOT_VERBATIM'];
  const p = [];
  const r = s.rights || {};
  if (r.headline !== true || r.excerpt !== true) p.push('VERBATIM_HEADLINE_EXCERPT_REQUIRED');
  if (r.fullText === true) p.push('VERBATIM_FULLTEXT_NOT_ALLOWED');
  if (r.images === true) p.push('VERBATIM_IMAGES_NOT_ALLOWED');
  if (!/^Source : \S/.test(String(s.attribution || ''))) p.push('VERBATIM_ATTRIBUTION_MISSING');
  if (!String(s.licence || '').trim()) p.push('VERBATIM_LICENCE_MISSING');
  if (!/^https:\/\//.test(String(s.licenceUrl || ''))) p.push('VERBATIM_LICENCE_URL_MISSING');
  if (!/^https:\/\//.test(String(s.evidenceUrl || ''))) p.push('VERBATIM_EVIDENCE_MISSING');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s.verifiedAt || ''))) p.push('VERBATIM_VERIFIED_AT_MISSING');
  return p;
}

/** the attribution block of a verbatim source, as the API returns it @param {VerbatimSource} s */
export const verbatimAttribution = (s) => ({ attribution: String(s.attribution), licence: String(s.licence), licenceUrl: String(s.licenceUrl), evidenceUrl: String(s.evidenceUrl), publisher: String(s.publisher || s.name || '') });

const hostOf = (/** @type {unknown} */ u) => { try { return new URL(String(u)).hostname.toLowerCase(); } catch { return ''; } };

/**
 * Is this row a verbatim item? Either the ingestion marked it (raw_payload_json.verbatim) or its original address is on a verbatim source of the
 * registry (so an item ingested before the mark, or a mark lost, is still protected). @param {any} row
 * @param {{ of?: (url: string) => VerbatimSource | null } | null} [registry]
 */
export function isVerbatimRow(row, registry = null) {
  if (!row) return false;
  if (row.raw_payload_json && typeof row.raw_payload_json === 'object' && row.raw_payload_json.verbatim) return true;
  const url = row.canonical_url || row.lien_url || row.url || row.source_url || null;
  if (!url || !registry?.of) return false;
  return registry.of(url)?.verbatim === true;
}

const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The guard every later step goes through before it writes to a news row: on a verbatim item, the publisher's words (title, excerpt) may not change
 * and no text or image may be attached (summary, FALC text, key points, full text, image). Throws an Error with code VERBATIM_LOCKED.
 * @param {any} row the stored row @param {Record<string, unknown>} patch the columns about to be written @param {any} [registry]
 */
export function assertVerbatimPatch(row, patch, registry = null) {
  if (!isVerbatimRow(row, registry) || !patch || typeof patch !== 'object') return;
  const touched = VERBATIM_LOCKED_FIELDS.filter((f) => Object.prototype.hasOwnProperty.call(patch, f) && !same(patch[f], row[f]));
  if (touched.length) throw Object.assign(new Error('VERBATIM_LOCKED'), { code: 'VERBATIM_LOCKED', status: 409, fields: touched });
}
