// @ts-nocheck
/**
 * R13 C12 — « Partager sans compte »: the diagnostic summary travels INSIDE the link, never through ADA (PURE: no I/O, no React).
 *
 * Link: `<origin>/partage#v1.<payload>`, payload = base64url(raw DEFLATE(UTF-8 JSON)). The part after `#` (fragment) is never sent in an HTTP request, so
 * ADA neither receives nor stores it: there is no processing by ADA (no account, no table, no log line). The /partage page decodes it in the browser.
 *
 * What is encoded is the SAME sanitised contract as POST /api/share/create (src/lib/rules/shareResults.js sanitizeResultsForStorage): the assessment items
 * (states, French texts, provenance), never `situation` (the person's raw answers stay on the device), never amounts, totals or eligible flags. The server
 * request id is dropped too (it would link the summary to a server log). Creation date + engine/reference date are kept for the reader.
 *
 * The fragment is untrusted input (anyone can craft a link): decoding caps the sizes (compressed and decoded, the inflation is streamed in small pieces so
 * a « zip bomb » never allocates more than the cap), requires strict UTF-8 JSON, re-runs the same item validation, and rejects the forbidden wording in
 * every text field (not only the explanations). The page renders the texts as React text (escaped), never as HTML.
 */
import { Inflate, deflateSync } from 'fflate';
import { WORDING_FORBIDDEN, whyTexts } from './rules/assessmentContract.js';
import { sanitizeResultsForStorage } from './rules/shareResults.js';

export const LOCAL_SHARE_PATH = '/partage';
export const LOCAL_SHARE_VERSION = 'v1';
/** decoded JSON cap (bytes); a real summary is ~8 KB (6 items) and the contract allows 20 items of bounded texts */
export const MAX_DECODED_BYTES = 64 * 1024;
/** fragment cap (characters) before any decoding: base64url of a compressed payload is far below this */
export const MAX_FRAGMENT_CHARS = 90 * 1024;
/**
 * QR code offered only for a link of at most this many characters. QR byte mode, error correction L: version 31 holds 1 840 bytes (141 × 141 modules);
 * drawn at QR_SIZE_PX that is ≈ 2 px per module, the smallest that phone cameras read reliably from a screen or a print. A longer link needs a denser
 * code that fails in practice, so the page says the QR is not available and points to the PDF instead.
 */
export const QR_MAX_URL_CHARS = 1800;
export const QR_LEVEL = 'L';
export const QR_SIZE_PX = 288;
/** earliest creation date accepted on decode (the feature did not exist before) */
const MIN_CREATED_AT = Date.parse('2026-01-01T00:00:00Z');
const CODE_RE = /^[A-Za-z0-9_.-]{1,64}$/;
/** the provenance lines legitimately say « aucune règle officielle appliquée »: they are checked against the entitlement claims only */
const ENTITLEMENT_CLAIM = /éligible|eligible|avez droit|montant estimé|estimation totale/i;
/** no amount in any text: a figure followed by € / euro(s) */
const AMOUNT_TEXT = /\d[\d\s.,]*(€|euros?\b)/i;
const INFLATE_STEP = 1024;

/**
 * Builds the fragment payload from a diagnostic result (the same object the diagnostic page hands to /api/share/create: shareableResults(results)).
 * @param {unknown} results
 * @param {{ now?: Date }} [opts]
 * @returns {{ ok: true, fragment: string, createdAt: string } | { ok: false, reason: string }}
 */
export function encodeLocalShare(results, { now = new Date() } = {}) {
  const clean = sanitizeResultsForStorage(results);
  if (!clean.ok || !clean.value.assessment || clean.value.assessment.items.length === 0) return { ok: false, reason: 'nothing_to_share' };
  const r = clean.value;
  if (r.meta) delete r.meta.requestId;
  // the « why » texts the sanitiser would recompute identically are left out (shorter link, same result after decoding)
  r.assessment.items = r.assessment.items.map((it) => {
    const why = whyTexts(it.state, { basisFacts: it.basisFacts, missingFacts: it.missingFacts, provenance: { rule: it.provenance.rule, source: it.provenance.source } });
    const out = { ...it };
    if (out.whyFr === why.whyFr) delete out.whyFr;
    if (out.whyFalc === why.whyFalc) delete out.whyFalc;
    return out;
  });
  const createdAt = now.toISOString();
  const json = JSON.stringify({ v: 1, createdAt, results: r });
  const bytes = new TextEncoder().encode(json);
  if (bytes.length > MAX_DECODED_BYTES) return { ok: false, reason: 'too_large' };
  return { ok: true, fragment: `${LOCAL_SHARE_VERSION}.${toBase64Url(deflateSync(bytes, { level: 9 }))}`, createdAt };
}

/** @param {string} origin e.g. window.location.origin @param {string} fragment from encodeLocalShare */
export const localShareUrl = (origin, fragment) => `${origin}${LOCAL_SHARE_PATH}#${fragment}`;
/** @param {string} url */
export const qrAvailable = (url) => typeof url === 'string' && url.length > 0 && url.length <= QR_MAX_URL_CHARS;

/**
 * Decodes and RE-VALIDATES a fragment (with or without the leading `#`). Never throws.
 * @param {unknown} fragment
 * @param {{ now?: Date }} [opts]
 * @returns {{ ok: true, value: { createdAt: string, referenceDate: string | null, engineVersion: string | null, results: object } } | { ok: false, reason: 'empty' | 'version' | 'too_large' | 'corrupted' | 'invalid' }}
 */
export function decodeLocalShare(fragment, { now = new Date() } = {}) {
  try {
    const raw = typeof fragment === 'string' ? fragment.replace(/^#/, '') : '';
    if (!raw) return { ok: false, reason: 'empty' };
    if (raw.length > MAX_FRAGMENT_CHARS) return { ok: false, reason: 'too_large' };
    const dot = raw.indexOf('.');
    if (dot < 0 || raw.slice(0, dot) !== LOCAL_SHARE_VERSION) return { ok: false, reason: 'version' };
    const body = raw.slice(dot + 1);
    if (!/^[A-Za-z0-9_-]+$/.test(body)) return { ok: false, reason: 'corrupted' };
    const compressed = fromBase64Url(body);
    if (!compressed) return { ok: false, reason: 'corrupted' };
    const inflated = boundedInflate(compressed, MAX_DECODED_BYTES);
    if (inflated === 'too_large') return { ok: false, reason: 'too_large' };
    if (!inflated) return { ok: false, reason: 'corrupted' };
    let doc;
    try { doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(inflated)); } catch { return { ok: false, reason: 'corrupted' }; }
    return validateDoc(doc, now);
  } catch {
    return { ok: false, reason: 'corrupted' };
  }
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function validateDoc(doc, now) {
  if (!isObj(doc) || doc.v !== 1 || typeof doc.createdAt !== 'string' || !isObj(doc.results)) return { ok: false, reason: 'invalid' };
  const created = Date.parse(doc.createdAt);
  // nosemgrep: regex_dos -- constant anchored linear-time regex on a date string
  if (!/^\d{4}-\d{2}-\d{2}T/.test(doc.createdAt) || !Number.isFinite(created) || created < MIN_CREATED_AT || created > now.getTime() + 24 * 3600 * 1000) return { ok: false, reason: 'invalid' };
  // the same item validation as the server share path (unknown keys such as `situation` are dropped, authoritative states / amounts rejected)
  const clean = sanitizeResultsForStorage(doc.results);
  if (!clean.ok || !clean.value.assessment || clean.value.assessment.items.length === 0) return { ok: false, reason: 'invalid' };
  const r = clean.value;
  if (r.meta) delete r.meta.requestId;
  for (const it of r.assessment.items) {
    if (!CODE_RE.test(it.code)) return { ok: false, reason: 'invalid' };
    if (textsOf(it).some((s) => WORDING_FORBIDDEN.test(s) || AMOUNT_TEXT.test(s))) return { ok: false, reason: 'invalid' };
    if (provenanceTextsOf(it).some((s) => ENTITLEMENT_CLAIM.test(s) || AMOUNT_TEXT.test(s))) return { ok: false, reason: 'invalid' };
  }
  for (const s of [r.assessment.referenceDate, r.provenance?.source, r.provenance?.engineVersion, r.provenance?.referenceDate, r.meta?.source, r.meta?.engineVersion, r.meta?.referenceDate, r.period]) {
    if (typeof s === 'string' && (ENTITLEMENT_CLAIM.test(s) || AMOUNT_TEXT.test(s))) return { ok: false, reason: 'invalid' };
  }
  // shown in the page header: a date and a version identifier, nothing else
  const referenceDate = [r.assessment.referenceDate, r.provenance?.referenceDate, r.meta?.referenceDate].find((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) || null;
  const engineVersion = [r.provenance?.engineVersion, r.meta?.engineVersion].find((v) => typeof v === 'string' && /^[A-Za-z0-9_.:+-]{1,64}$/.test(v)) || null;
  return { ok: true, value: { createdAt: new Date(created).toISOString(), referenceDate, engineVersion, results: r } };
}

/** the texts of an item that the page shows, held to the full forbidden wording of the contract */
function textsOf(it) {
  return [it.label, it.whoToAsk, it.explanation, it.explanationFalc, it.whyFr, it.whyFalc, ...(it.missingFacts || [])].filter((s) => typeof s === 'string');
}
/** the provenance lines (fixed engine wording such as « aucune règle officielle appliquée ») */
function provenanceTextsOf(it) {
  const p = it.provenance || {};
  return [...Object.values(p.display || {}), p.source, p.verifiedAt, p.territory, p.rule, p.uncertainty].filter((s) => typeof s === 'string');
}

/** raw DEFLATE inflation fed in small pieces so that the output never grows far beyond `cap` @returns {Uint8Array | 'too_large' | null} */
function boundedInflate(data, cap) {
  const chunks = []; let total = 0; let over = false; let done = false;
  const inf = new Inflate((chunk, final) => {
    total += chunk.length;
    if (total > cap) { over = true; return; }
    chunks.push(chunk);
    if (final) done = true;
  });
  for (let i = 0; i < data.length && !over; i += INFLATE_STEP) {
    const end = Math.min(i + INFLATE_STEP, data.length);
    inf.push(data.subarray(i, end), end === data.length);
  }
  if (over) return 'too_large';
  if (!done) return null;
  const out = new Uint8Array(total); let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s) {
  try {
    const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

