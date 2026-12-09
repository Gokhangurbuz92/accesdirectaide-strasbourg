#!/usr/bin/env node
/**
 * D11 — AI-assisted PRE-REVIEW of the rights rules (owner request 09/12/2026, binding reading D-2026-12-09-03).
 *
 * It PREPARES the human review: one French review pack per rule in docs/rules/prereview/<rule-id>.md plus an index README.md. It never validates anything:
 * it never writes data/rules/rights-rules.v1.json, never sets a status, never fills the D11 form. Only `scripts/d11-review.mjs apply --write`, from a form
 * signed by ONE named qualified human, sets EXPERT_VALIDATED; that script refuses any AI / system reviewer (exit 3) — the signature this tool carries
 * (PREREVIEW_SIGNATURE) is itself refused there.
 *
 *   node scripts/d11-prereview.mjs                  → offline (default): no network; reuses the last recorded source snapshot, else « non vérifié »
 *   node scripts/d11-prereview.mjs --online         → re-reads, read-only GET, the official pages each rule cites (robots.txt honoured, one request at a
 *                                                     time, ≥ 2 s between requests to a host, Crawl-delay honoured); a refused page is recorded, never worked around
 *   --date YYYY-MM-DD   reference date (default: today, Europe/Paris)     --out-dir <dir>   where packs go (default docs/rules/prereview)
 *   --register <file>   another copy of the register (read-only)        --check           exit 1 if the packs on disk differ from a fresh render
 *
 * Output is deterministic: same register + same snapshot + same reference date ⇒ same bytes. The snapshot (sources-snapshot.json) keeps metadata only
 * (HTTP status, final URL, the page's own « Vérifié le » / in-force date, SHA-256 of the normalised text, which figures were found): never the page text.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { claimsEntitlement } from '../api/lib/entitlementWording.js';
import { pageVerifiedOn } from './d11-source-check.mjs';
import { numbersIn, draftCheckNumbers, splitCitations, canonicalNumber } from './d11-source-assert.mjs';
import { isMainModule } from './lib/is-main.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_REGISTER = path.join(ROOT, 'data/rules/rights-rules.v1.json');
export const DEFAULT_LEGAL_INDEX = path.join(ROOT, 'data/rules/legal-articles.index.v1.json');
export const DEFAULT_OUT_DIR = path.join(ROOT, 'docs/rules/prereview');
export const SNAPSHOT_FILE = 'sources-snapshot.json';
export const SEVERITIES = Object.freeze(['BLOQUANT', 'À VÉRIFIER', 'INFO']);
/** Who produced the pack. Deliberately a non-human signature: scripts/d11-review.mjs (nonHumanReviewer) refuses it as a reviewer. */
export const PREREVIEW_SIGNATURE = Object.freeze({ reviewer_name: 'd11-prereview (pré-analyse automatique IA, système)', reviewer_role: 'outil automatique — pas une personne qualifiée' });
export const DISCLAIMER = 'Pré-analyse automatique — ne vaut pas validation';
export const FORBIDDEN_FLAGS = Object.freeze(['--write-status', '--set-status', '--validate', '--expert', '--apply', '--write-register', '--sign']);
// nosemgrep: node_username -- public HTTP User-Agent string of the source re-reader, not a credential
export const USER_AGENT = 'AccesDirectAide-verification/1.0 (+https://www.accesdirectaide.fr)';
const MIN_DELAY_MS = 2000;

const MONTHS = { janvier: '01', février: '02', fevrier: '02', mars: '03', avril: '04', mai: '05', juin: '06', juillet: '07', août: '08', aout: '08', septembre: '09', octobre: '10', novembre: '11', décembre: '12', decembre: '12' };
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const frDate = (iso) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : 'non indiquée');
const md = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const stripQuotes = (s) => String(s ?? '').replace(/«[^»]*»/g, '« … »');

// ---------------------------------------------------------------- sources

/** every official URL the rule itself cites (sources, related sources, engineering re-reads, legal articles), with what the register recorded */
export function citedSources(right) {
  const out = new Map();
  const add = (url, info) => {
    if (!url) return;
    const prev = out.get(url) || { url, ids: new Set(), recordedVerifiedOn: null, recordedInForceSince: null, consultedAt: null, kind: 'page' };
    if (info.id) prev.ids.add(info.id);
    const m = url.match(/\/(F\d{2,6}|N\d{2,6}|A\d{2,6})(?:[/?#]|$)/); if (m) prev.ids.add(m[1]);
    prev.recordedVerifiedOn = prev.recordedVerifiedOn || info.pageVerifiedOn || info.publishedOn || null;
    prev.recordedInForceSince = prev.recordedInForceSince || info.inForceSince || null;
    prev.consultedAt = [prev.consultedAt, info.consultedAt, info.readAt].filter(Boolean).sort().pop() || null;
    if (info.kind) prev.kind = info.kind;
    out.set(url, prev);
  };
  for (const s of right.sources || []) add(s.url, s);
  for (const s of right.relatedSources || []) add(s.url, s);
  for (const p of right.sourceRecheck?.pages || []) add(p.url, p);
  for (const l of right.sourceRecheck?.legal || []) add(l.url, { ...l, id: l.legiarti, kind: 'legal' });
  return [...out.values()].map((s) => ({ ...s, ids: [...s.ids].sort() })).sort((a, b) => a.url.localeCompare(b.url));
}

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** the cited sources a condition's `source` token (« F19778 », « strasbourg.eu ») or its text (« F33375 », « ameli.fr ») points to */
export function sourcesForCondition(cond, sources) {
  const tokens = new Set([String(cond.source || '').trim()].filter(Boolean));
  for (const m of String(cond.text || '').matchAll(/\b([FNA]\d{2,6})\b/g)) tokens.add(m[1]);
  const text = String(cond.text || '').toLowerCase();
  const primary = sources.filter((s) => s.ids.includes(String(cond.source || '').trim()) || (cond.source && hostOf(s.url) === String(cond.source).replace(/^www\./, '')) || (cond.source && hostOf(s.url).endsWith(String(cond.source))));
  const extra = sources.filter((s) => !primary.includes(s) && (s.ids.some((id) => tokens.has(id)) || (hostOf(s.url) && text.includes(hostOf(s.url)))));
  return { primary, extra };
}

/** euro amounts written in a text (canonical), citations (« décret du 27 septembre 2019 ») removed */
export function amountsIn(text) {
  const { rest } = splitCitations(text);
  return [...String(rest).matchAll(/(\d{1,3}(?:[   .]\d{3})+(?:,\d+)?|\d+(?:,\d+)?)\s?€/g)].map((m) => canonicalNumber(m[1]));
}

/** figures a condition relies on: its euro amounts and every number of its machine reading (draftCheck) */
export function conditionFigures(cond) {
  const s = new Set(amountsIn(cond.text));
  draftCheckNumbers(cond.draftCheck || {}, s);
  return [...s].sort((a, b) => Number(a.replace(',', '.')) - Number(b.replace(',', '.')));
}

// ---------------------------------------------------------------- static checks

const FUTURE_MARK = /à venir/i;
/** dates a text presents as the start of a rule (« depuis le 1er juillet 2026 », « à compter du 01/07/2026 ») @returns {string[]} ISO dates */
export function effectiveDatesIn(text) {
  const out = [];
  const lead = '(?:depuis le|à compter du|à partir du|dès le|en vigueur (?:le|au|depuis le))';
  for (const m of String(text).matchAll(new RegExp(`${lead}\\s+(1er|\\d{1,2})\\s+(${Object.keys(MONTHS).join('|')})\\s+(\\d{4})`, 'giu'))) {
    out.push(`${m[3]}-${MONTHS[m[2].toLowerCase()]}-${(m[1] === '1er' ? '1' : m[1]).padStart(2, '0')}`);
  }
  for (const m of String(text).matchAll(new RegExp(`${lead}\\s+(\\d{2})/(\\d{2})/(\\d{4})`, 'giu'))) out.push(`${m[3]}-${m[2]}-${m[1]}`);
  return out;
}

/** headline amounts per subject right: a rule's own « Montant forfaitaire / maximal X € », or another right named right before an amount */
const SUBJECTS = [['rsa', /\bRSA\b/], ['aah', /\bAAH\b/], ['prime-activite', /prime d'activité/i], ['apa', /\bAPA\b/], ['smic', /\bSMIC\b/i]];
export function headlineAmounts(right) {
  const out = [];
  const texts = [...(right.conditions || []).map((c, i) => [`condition ${c.fact || i + 1}`, c.text]), ...(right.ambiguities || []).map((a, i) => [`ambiguïté ${i + 1}`, a])];
  for (const [where, raw] of texts) {
    const text = stripQuotes(raw);
    const own = text.match(/\bMontant (?:forfaitaire|maximal)\s+(\d{1,3}(?:[   ]\d{3})*,\d{2})\s?€/);
    if (own) out.push({ subject: right.id, value: canonicalNumber(own[1]), where });
    for (const [subject, re] of SUBJECTS) {
      if (subject === right.id) continue;
      const m = text.match(new RegExp(`${re.source}[^€;.]{0,40}?(\\d{1,3}(?:[   ]\\d{3})*,\\d{2})\\s?€`, re.flags));
      if (m) out.push({ subject, value: canonicalNumber(m[1]), where });
    }
  }
  return out;
}

const issue = (severity, code, text) => ({ severity, code, text });

/** contradictions between rules: the same headline amount (RSA, AAH, prime d'activité…) written with different values @returns {Map<string, object[]>} */
export function crossRuleIssues(register) {
  const bySubject = new Map();
  for (const r of register.rights || []) for (const h of headlineAmounts(r)) {
    if (!bySubject.has(h.subject)) bySubject.set(h.subject, []);
    bySubject.get(h.subject).push({ ...h, right: r.id });
  }
  const out = new Map();
  for (const [subject, list] of [...bySubject.entries()].sort()) {
    const values = [...new Set(list.map((x) => x.value))].sort();
    if (values.length < 2) continue;
    const detail = list.map((x) => `${x.right} (${x.where}) : ${x.value} €`).join(' ; ');
    for (const id of [...new Set(list.map((x) => x.right))]) {
      if (!out.has(id)) out.set(id, []);
      out.get(id).push(issue('BLOQUANT', 'CONTRADICTION_ENTRE_REGLES', `même montant de référence « ${subject} » écrit avec des valeurs différentes (${values.join(' € / ')} €) : ${detail}`));
    }
  }
  return out;
}

/** static checks of one rule (no network) */
export function staticIssues(right, { referenceDate, legalIndex }) {
  const issues = [];
  const sources = citedSources(right);
  const after = (iso) => iso && iso > referenceDate;

  // status: the pre-review describes it, never changes it
  if (right.status !== 'EXPERT_VALIDATED') issues.push(issue('INFO', 'STATUT', `statut ${right.status || 'inconnu'} : aucune validation par une personne experte nommée ; cette pré-analyse ne change pas le statut`));

  // dates of the sources
  for (const s of sources) {
    for (const [label, v] of [['« Vérifié le » enregistré', s.recordedVerifiedOn], ['date de consultation', s.consultedAt], ['en vigueur depuis (enregistré)', s.recordedInForceSince]]) {
      if (after(v)) issues.push(issue('BLOQUANT', 'DATE_FUTURE', `${label} ${frDate(v)} postérieure à la date de référence ${frDate(referenceDate)} : ${s.url}`));
    }
    if (s.kind === 'page' && !s.recordedVerifiedOn) issues.push(issue('À VÉRIFIER', 'SOURCE_SANS_DATE', `la page ne porte pas de date propre (« Vérifié le » / publication) dans le registre : ${s.url}${s.consultedAt ? ` (consultée le ${frDate(s.consultedAt)})` : ''}`));
  }

  // conditions
  for (const c of right.conditions || []) {
    const figures = conditionFigures(c);
    const { primary } = sourcesForCondition(c, sources);
    if (!c.source || !primary.length) {
      issues.push(issue(figures.length ? 'BLOQUANT' : 'À VÉRIFIER', 'CITATION_MANQUANTE', `condition « ${c.fact} » : source « ${c.source || 'absente'} » introuvable parmi les sources citées par la règle${figures.length ? ` alors qu'elle porte des seuils / montants (${figures.join(' ; ')})` : ''}`));
    } else if (figures.length && !primary.some((s) => s.recordedVerifiedOn)) {
      issues.push(issue('À VÉRIFIER', 'SEUIL_SANS_DATE_DE_SOURCE', `condition « ${c.fact} » : seuils / montants (${figures.join(' ; ')}) cités sur une page sans date propre (${c.source}) ; consultée le ${frDate(primary.map((s) => s.consultedAt).filter(Boolean).sort().pop())}`));
    }
    if (/sans date d'effet/i.test(c.text) && amountsIn(c.text).length) issues.push(issue('À VÉRIFIER', 'MONTANT_NON_DATE', `condition « ${c.fact} » : un montant est indiqué « sans date d'effet » sur la page — à dater avant toute lecture automatique`));
    if (c.draftCheck) {
      const inText = numbersIn(c.text);
      const missing = [...draftCheckNumbers(c.draftCheck)].filter((n) => !inText.has(n)).sort();
      if (missing.length) issues.push(issue('BLOQUANT', 'LECTURE_MACHINE_DIFFERENTE_DU_TEXTE', `condition « ${c.fact} » : la lecture machine (draftCheck) utilise ${missing.join(' ; ')}, absent(s) du texte cité de la condition`));
      if (after(c.draftCheck.effectiveFrom)) issues.push(issue('BLOQUANT', 'DATE_FUTURE', `condition « ${c.fact} » : barème en vigueur à partir du ${frDate(c.draftCheck.effectiveFrom)}, après la date de référence, sans mention « à venir »`));
      if (c.draftCheck.staleAfter && c.draftCheck.staleAfter <= referenceDate) issues.push(issue('BLOQUANT', 'BAREME_PERIME', `condition « ${c.fact} » : barème à relire depuis le ${frDate(c.draftCheck.staleAfter)} (staleAfter)`));
      else if (c.draftCheck.staleAfter) issues.push(issue('INFO', 'BAREME_DATE', `condition « ${c.fact} » : barème en vigueur depuis le ${frDate(c.draftCheck.effectiveFrom)}, à relire au plus tard le ${frDate(c.draftCheck.staleAfter)}`));
    } else {
      issues.push(issue('INFO', 'CONDITION_NON_LISIBLE', `condition « ${c.fact} » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA`));
    }
    for (const d of effectiveDatesIn(c.text)) if (after(d) && !FUTURE_MARK.test(c.text)) issues.push(issue('BLOQUANT', 'DATE_FUTURE', `condition « ${c.fact} » : date d'effet ${frDate(d)} postérieure à la date de référence, sans mention « à venir »`));
    for (const p of c.datedParts || []) {
      if (after(p.effectiveFrom) && !FUTURE_MARK.test(`${p.text} ${p.note || ''}`)) issues.push(issue('BLOQUANT', 'DATE_FUTURE', `condition « ${c.fact} » : partie datée en vigueur le ${frDate(p.effectiveFrom)} (après la date de référence) sans mention « à venir »`));
      else issues.push(issue('INFO', 'PARTIE_DATEE', `condition « ${c.fact} » : partie en vigueur depuis le ${frDate(p.effectiveFrom)} (${p.source || c.source})`));
    }
  }

  // no entitlement wording (quotes of the official page « … » are the source's own words, not ADA's)
  const wording = [['libellé', right.label], ['organisme qui décide', right.decidedBy],
    ...(right.conditions || []).flatMap((c) => [[`condition « ${c.fact} »`, c.text], [`condition « ${c.fact} » (note de lecture)`, [c.draftCheck?.note, c.draftCheck?.metNote, c.draftCheck?.aboveNote, c.draftCheck?.boundaryNote].filter(Boolean).join(' ')], ...(c.datedParts || []).map((p) => [`condition « ${c.fact} » (partie datée)`, p.text])]),
    ...(right.ambiguities || []).map((a, i) => [`ambiguïté ${i + 1}`, a])];
  for (const [where, text] of wording) if (text && claimsEntitlement(stripQuotes(text))) issues.push(issue('BLOQUANT', 'FORMULATION_DE_DROIT', `${where} : formulation qui affirme un droit (« vous avez droit », « vous êtes éligible », « vous recevrez »…) — l'organisme décide`));

  // territory
  // nosemgrep: regex_dos -- fixed literal alternations without nested quantifiers (linear), applied to the committed register, not user input
  const all = [right.label, ...(right.conditions || []).map((c) => c.text)].join(' ');
  const hasTerritory = (right.conditions || []).some((c) => /^(residence|territory)$/.test(c.fact)) || /\b(en France|France métropolitaine|métropole|Eurométropole|outre-mer|Mayotte)\b/i.test(all);
  if (!hasTerritory) issues.push(issue('À VÉRIFIER', 'TERRITOIRE_NON_DECLARE', 'aucune condition de résidence / territoire : préciser le territoire où la règle s\'applique (national, Alsace-Moselle, CeA, Eurométropole)'));
  if (/Alsace-Moselle|régime local/i.test(all)) issues.push(issue('INFO', 'ALSACE_MOSELLE', 'une particularité Alsace-Moselle est mentionnée : à confirmer par la personne experte'));
  else issues.push(issue('INFO', 'ALSACE_MOSELLE', 'aucune mention Alsace-Moselle / Collectivité européenne d\'Alsace : l\'absence de mention dans la source lue ne prouve pas l\'absence d\'exception locale'));

  // legal basis against the LEGI subset
  const refs = (legalIndex?.references || []).filter((x) => x.right === right.id);
  const articlesById = new Map((legalIndex?.references || []).flatMap((x) => x.articles || []).map((a) => [a.id, a]));
  for (const b of right.legalBasis || []) {
    const ref = refs.find((x) => x.basis === b);
    if (!ref) issues.push(issue(/^(d[ée]cret|arr[êe]t[ée]|loi)/i.test(b) ? 'INFO' : 'À VÉRIFIER', 'BASE_LEGALE_HORS_LEGI', `« ${b} » : non couvert par le sous-ensemble LEGI du dépôt (codes en vigueur) — à lire sur Légifrance`));
    else if (ref.unresolved) issues.push(issue('À VÉRIFIER', 'BASE_LEGALE_NON_RESOLUE', `« ${b} » : ${ref.unresolved}`));
    else for (const a of ref.articles || []) if (after(a.dateDebut)) issues.push(issue('BLOQUANT', 'DATE_FUTURE', `« ${b} » : article ${a.num} en vigueur à partir du ${frDate(a.dateDebut)} (après la date de référence)`));
  }
  if (!(right.legalBasis || []).length) issues.push(issue('À VÉRIFIER', 'BASE_LEGALE_ABSENTE', 'aucune base légale citée (règlement local non lu ?)'));
  for (const l of right.sourceRecheck?.legal || []) {
    const a = articlesById.get(l.legiarti);
    if (a && l.inForceSince && a.dateDebut !== l.inForceSince) issues.push(issue('À VÉRIFIER', 'DATE_EN_VIGUEUR_DIFFERENTE', `${l.num} (${l.legiarti}) : en vigueur depuis le ${frDate(l.inForceSince)} selon la relecture, ${frDate(a.dateDebut)} selon l'index LEGI`));
  }

  // open questions for the expert
  (right.ambiguities || []).forEach((a, i) => issues.push(issue('À VÉRIFIER', 'AMBIGUITE_OUVERTE', `ambiguïté ${i + 1} (décision prudente du responsable, pas d'un expert) : ${a}`)));
  for (const c of right.conflicts || []) issues.push(issue('À VÉRIFIER', 'SOURCES_CONTRADICTOIRES', `« ${c.fact} » : ${(c.sources || []).map((s) => `${s.id} « ${s.quote} »`).join(' / ')}`));
  return issues;
}

/** what the last snapshot says about each cited page */
export function sourceIssues(right, snapshot) {
  const issues = [];
  const sources = citedSources(right);
  const pages = snapshot?.pages || {};
  for (const s of sources) {
    const p = pages[s.url];
    if (!p) { issues.push(issue('À VÉRIFIER', 'SOURCE_NON_VERIFIEE', `non vérifié : aucune relecture enregistrée par la pré-analyse pour ${s.url}`)); continue; }
    if (p.robots === 'disallowed') { issues.push(issue('À VÉRIFIER', 'SOURCE_REFUSEE', `robots.txt du site interdit la lecture automatique de ${s.url} (lu le ${frDate(p.readAt)}) : à relire à la main`)); continue; }
    if (p.http !== 200) { issues.push(issue('À VÉRIFIER', 'SOURCE_INJOIGNABLE', `${s.url} : HTTP ${p.http ?? p.error ?? 'erreur'} le ${frDate(p.readAt)} (refus du site enregistré, non contourné) — à relire à la main`)); continue; }
    if (p.finalUrl && p.finalUrl !== s.url) issues.push(issue('À VÉRIFIER', 'SOURCE_REDIRIGEE', `${s.url} redirige vers ${p.finalUrl} (le ${frDate(p.readAt)})`));
    if (s.recordedVerifiedOn && s.kind === 'page' && /service-public\.gouv\.fr\/particuliers\/vosdroits/.test(s.url)) {
      if (!p.pageVerifiedOn) issues.push(issue('À VÉRIFIER', 'DATE_NON_TROUVEE', `${s.url} : « Vérifié le » introuvable sur la page relue le ${frDate(p.readAt)}`));
      else if (p.pageVerifiedOn !== s.recordedVerifiedOn) issues.push(issue('BLOQUANT', 'SOURCE_REVISEE', `${s.url} : page révisée — « Vérifié le » ${frDate(p.pageVerifiedOn)} (relu le ${frDate(p.readAt)}) au lieu de ${frDate(s.recordedVerifiedOn)} dans le registre : relire la règle`));
    }
    if (s.recordedInForceSince && p.inForceSince && p.inForceSince !== s.recordedInForceSince) issues.push(issue('BLOQUANT', 'SOURCE_REVISEE', `${s.url} : en vigueur depuis le ${frDate(p.inForceSince)} sur Légifrance au lieu de ${frDate(s.recordedInForceSince)} dans le registre`));
    if (p.previousSha256 && p.sha256 && p.previousSha256 !== p.sha256) issues.push(issue('INFO', 'TEXTE_MODIFIE', `${s.url} : le texte normalisé a changé depuis la relecture précédente (empreinte ${p.previousSha256.slice(0, 12)} → ${p.sha256.slice(0, 12)})`));
  }
  for (const c of right.conditions || []) {
    const figures = conditionFigures(c);
    if (!figures.length) continue;
    const { primary, extra } = sourcesForCondition(c, sources);
    const read = [...primary, ...extra].map((s) => pages[s.url]).filter((p) => p && p.http === 200 && Array.isArray(p.figuresFound));
    if (!read.length) continue;
    const found = new Set(read.flatMap((p) => p.figuresFound));
    const missing = figures.filter((f) => !found.has(f));
    if (missing.length) issues.push(issue('À VÉRIFIER', 'CHIFFRE_ABSENT_DE_LA_SOURCE', `condition « ${c.fact} » : ${missing.join(' ; ')} introuvable(s) sur la/les page(s) relue(s) (${[...primary, ...extra].map((s) => s.ids[0] || hostOf(s.url)).join(', ')})`));
  }
  return issues;
}

const ORDER = Object.fromEntries(SEVERITIES.map((s, i) => [s, i]));
const sortIssues = (list) => {
  const seen = new Set();
  return list.filter((x) => { const k = `${x.severity}|${x.code}|${x.text}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.code.localeCompare(b.code) || a.text.localeCompare(b.text));
};

// ---------------------------------------------------------------- rendering

const FACT_LABELS = { age: 'âge', residence: 'résidence', resources: 'ressources', nationality: 'nationalité / titre de séjour', activity: 'activité', activity_young: 'activité (jeunes actifs)', 'housing.status': 'statut d\'occupation du logement', housing: 'logement', exclusion: 'exclusions', disability: 'handicap', dependency: 'perte d\'autonomie', employment_loss: 'perte d\'emploi', affiliation: 'durée d\'affiliation', registration: 'inscription', automatic: 'attribution automatique', territory: 'territoire', nature: 'nature de l\'aide' };

/** the packs depend on the snapshot, not on the CLI mode: an offline run after an online one gives the same bytes */
const sourcesLine = (snapshot) => { const d = Object.values(snapshot?.pages || {}).map((p) => p.readAt).filter(Boolean).sort().pop(); return d ? `sources officielles relues automatiquement le ${frDate(d)} (\`${SNAPSHOT_FILE}\`)` : 'sources officielles non relues par la pré-analyse (« non vérifié »)'; };

export function renderPack(right, { issues, snapshot, referenceDate, registerSha }) {
  const sources = citedSources(right);
  const pages = snapshot?.pages || {};
  const count = (s) => issues.filter((i) => i.severity === s).length;
  const L = [];
  L.push(`# Pré-analyse D11 — ${right.label} (\`${right.id}\`)`, '');
  L.push(`> **${DISCLAIMER}.** Document produit par \`scripts/d11-prereview.mjs\` (outil automatique, pas une personne). Il prépare la relecture ; il ne décide rien et ne modifie aucun statut. Seule une personne qualifiée nommée peut valider une règle, par le formulaire D11 (\`docs/rules/D11_PROCEDURE_VALIDATION_EXPERTE.md\`, \`node scripts/d11-review.mjs apply <formulaire> --write\`). L'organisme compétent décide toujours de la demande.`, '');
  L.push(`- Statut dans le registre : **${right.status}**${right.status === 'OWNER_VALIDATED' ? ' (relu par le responsable du traitement ; pas une validation d\'expert)' : ''}`);
  L.push(`- Date de référence de la pré-analyse : ${frDate(referenceDate)} — ${sourcesLine(snapshot)}`);
  L.push(`- Registre analysé : \`data/rules/rights-rules.v1.json\` (SHA-256 \`${registerSha.slice(0, 16)}…\`)`);
  L.push(`- Points détectés : ${count('BLOQUANT')} BLOQUANT · ${count('À VÉRIFIER')} À VÉRIFIER · ${count('INFO')} INFO`, '');

  L.push('## Résumé en français simple', '');
  const facts = (right.conditions || []).map((c) => FACT_LABELS[c.fact] || c.fact);
  L.push(`Cette fiche décrit les conditions publiées pour « ${right.label} », telles qu'ADA les a lues sur les pages officielles citées ci-dessous. Elle compte ${facts.length} condition${facts.length > 1 ? 's' : ''} : ${facts.join(', ')}. L'organisme qui décide : ${right.decidedBy || 'non indiqué'}. ADA ne dit jamais si une personne a droit à l'aide : elle indique ce qu'il faut vérifier, et l'organisme décide.`, '');

  L.push('## Sources citées', '');
  L.push('| Identifiant | Adresse | Date propre enregistrée | Consultée le (registre) | Dernière relecture automatique |', '|---|---|---|---|---|');
  for (const s of sources) {
    const p = pages[s.url];
    const last = !p ? 'non vérifié' : p.robots === 'disallowed' ? `refusée par robots.txt (${frDate(p.readAt)})` : p.http !== 200 ? `HTTP ${p.http ?? p.error} le ${frDate(p.readAt)}` : `HTTP 200 le ${frDate(p.readAt)}${p.pageVerifiedOn ? ` · « Vérifié le » ${frDate(p.pageVerifiedOn)}` : ''}${p.inForceSince ? ` · en vigueur depuis le ${frDate(p.inForceSince)}` : ''} · empreinte \`${String(p.sha256 || '').slice(0, 12)}\``;
    const own = s.recordedVerifiedOn ? frDate(s.recordedVerifiedOn) : s.recordedInForceSince ? `en vigueur depuis le ${frDate(s.recordedInForceSince)}` : 'aucune';
    L.push(`| ${md(s.ids.join(', ') || hostOf(s.url))} | ${md(s.url)} | ${own} | ${frDate(s.consultedAt)} | ${md(last)} |`);
  }
  L.push('');

  L.push('## Conditions', '');
  for (const c of right.conditions || []) {
    const { primary } = sourcesForCondition(c, sources);
    const src = primary[0];
    L.push(`### ${FACT_LABELS[c.fact] || c.fact} (\`${c.fact}\`)`, '');
    L.push(`- Texte du registre : ${md(c.text)}`);
    L.push(`- Source : ${src ? `${md(src.ids[0] || hostOf(src.url))} — ${md(src.url)} — date propre ${frDate(src.recordedVerifiedOn)} — lue le ${frDate(src.consultedAt)}` : `**introuvable** (« ${md(c.source || 'absente')} »)`}`);
    const figures = conditionFigures(c);
    if (figures.length) L.push(`- Seuils / montants : ${figures.join(' ; ')}`);
    L.push(`- Lecture machine : ${c.draftCheck ? `\`${c.draftCheck.kind}\` (écrite par l'équipe ADA, jamais utilisée pour le public tant que la règle n'est pas validée par une personne experte)` : 'aucune — la condition reste « inconnue »'}`);
    for (const p of c.datedParts || []) L.push(`- Partie datée : en vigueur depuis le ${frDate(p.effectiveFrom)} — ${md(p.text)}`);
    L.push('');
  }

  L.push('## Base légale citée', '');
  if ((right.legalBasis || []).length) for (const b of right.legalBasis) L.push(`- ${md(b)}`);
  else L.push('- aucune');
  L.push('');

  L.push('## Points détectés', '');
  for (const sev of SEVERITIES) {
    const list = issues.filter((i) => i.severity === sev);
    L.push(`### ${sev} (${list.length})`, '');
    if (!list.length) L.push('- aucun');
    for (const i of list) L.push(`- \`${i.code}\` — ${md(i.text)}`);
    L.push('');
  }

  L.push('## Avis de l’expert', '');
  L.push(`> ${DISCLAIMER}. Ce cadre est à remplir à la main par la personne qualifiée nommée. L'avis ne prend effet que s'il est reporté dans le formulaire D11 et appliqué par \`scripts/d11-review.mjs\` ; une signature d'IA ou de système y est refusée.`, '');
  L.push(...['Nom et prénom', 'Qualification / fonction', 'Date', 'Avis par condition (accord / correction / refus)', 'Décision sur chaque ambiguïté', 'Signature'].map((f) => `- ${f} : ____________________`), '');
  return `${L.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

export function renderIndex(results, { referenceDate, registerSha, snapshot }) {
  const L = [];
  L.push('# Pré-analyse D11 des règles de droits — index', '');
  L.push(`> **${DISCLAIMER}.** Ces dossiers préparent la relecture par une personne qualifiée nommée (\`docs/rules/D11_PROCEDURE_VALIDATION_EXPERTE.md\`). Ils ne valident rien, ne modifient aucun statut et ne remplacent pas cette personne (décision D-2026-12-09-03). Régénérer : \`npm run d11:prereview\` (hors ligne) ou \`npm run d11:prereview -- --online\`.`, '');
  L.push(`- Date de référence : ${frDate(referenceDate)} — ${sourcesLine(snapshot)}`);
  L.push(`- Registre : \`data/rules/rights-rules.v1.json\` (SHA-256 \`${registerSha.slice(0, 16)}…\`)`);
  const pages = Object.values(snapshot?.pages || {});
  L.push(`- Relecture des sources (\`${SNAPSHOT_FILE}\`) : ${pages.length ? `${pages.length} page(s), dernière le ${frDate(pages.map((p) => p.readAt).sort().pop())} ; ${pages.filter((p) => p.http === 200 && p.robots !== 'disallowed').length} lue(s), ${pages.filter((p) => p.http !== 200 || p.robots === 'disallowed').length} refusée(s) ou injoignable(s)` : 'aucune (sources « non vérifiées »)'}`, '');
  L.push('| Règle | Statut | BLOQUANT | À VÉRIFIER | INFO | Dossier |', '|---|---|---|---|---|---|');
  for (const r of results) L.push(`| ${md(r.label)} | ${r.status} | ${r.counts.BLOQUANT} | ${r.counts['À VÉRIFIER']} | ${r.counts.INFO} | [${r.id}.md](${r.id}.md) |`);
  L.push('', 'Gravité : **BLOQUANT** = à corriger dans le registre avant toute relecture experte ; **À VÉRIFIER** = question pour la personne experte ou relecture manuelle d\'une source ; **INFO** = contexte.', '');
  return L.join('\n');
}

// ---------------------------------------------------------------- build

export function buildPrereview({ register, registerText, legalIndex, snapshot, referenceDate }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(referenceDate || '')) throw new Error('referenceDate YYYY-MM-DD required');
  const registerSha = sha256(registerText ?? JSON.stringify(register));
  const cross = crossRuleIssues(register);
  const files = new Map();
  const results = [];
  for (const right of register.rights || []) {
    if (!/^[a-z0-9-]+$/.test(right.id)) throw new Error(`unsafe rule id ${right.id}`);
    const issues = sortIssues([...staticIssues(right, { referenceDate, legalIndex }), ...sourceIssues(right, snapshot), ...(cross.get(right.id) || [])]);
    const counts = Object.fromEntries(SEVERITIES.map((s) => [s, issues.filter((i) => i.severity === s).length]));
    files.set(`${right.id}.md`, renderPack(right, { issues, snapshot, referenceDate, registerSha }));
    results.push({ id: right.id, label: right.label, status: right.status, counts, issues });
  }
  files.set('README.md', renderIndex(results, { referenceDate, registerSha, snapshot }));
  return { files, results };
}

// ---------------------------------------------------------------- online re-read (read-only GET)

/** visible text of an HTML page (main content when there is a <main>), normalised for hashing */
export function normalisedText(html) {
  const s = String(html);
  const main = s.match(/<main[\s>][\s\S]*?<\/main>/i)?.[0] || s;
  return main.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&#0?39;|&rsquo;/g, '\'').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}
/** « Version en vigueur depuis le 01 janvier 2016 » (Légifrance) → ISO */
export function inForceSince(html) {
  const m = String(html).replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\s+/g, ' ').match(/en vigueur depuis le (\d{1,2}|1er) ([a-zéû]+) (\d{4})/i);
  if (!m || !MONTHS[m[2].toLowerCase()]) return null;
  return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${(m[1] === '1er' ? '1' : m[1]).padStart(2, '0')}`;
}

/** a minimal robots.txt reading for « User-agent: * » (Disallow with * and $, Crawl-delay) */
export function parseRobots(text) {
  const groups = []; let cur = null; let lastWasAgent = false;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
    const [k, ...rest] = line.split(':'); const key = k.trim().toLowerCase(); const v = rest.join(':').trim();
    if (key === 'user-agent') { if (!lastWasAgent) { cur = { agents: [], disallow: [], allow: [], delay: 0 }; groups.push(cur); } cur.agents.push(v.toLowerCase()); lastWasAgent = true; continue; }
    lastWasAgent = false; if (!cur) continue;
    if (key === 'disallow' && v) cur.disallow.push(v); else if (key === 'allow' && v) cur.allow.push(v); else if (key === 'crawl-delay') cur.delay = Number(v) || 0;
  }
  const g = groups.find((x) => x.agents.includes('*')) || { disallow: [], allow: [], delay: 0 };
  const toRe = (p) => new RegExp(`^${p.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$|\$$/, '$')}`);
  return {
    delayMs: g.delay * 1000,
    allowed(pathAndQuery) {
      const hit = (list) => list.filter((p) => toRe(p).test(pathAndQuery)).reduce((m, p) => Math.max(m, p.length), -1);
      const d = hit(g.disallow); const a = hit(g.allow);
      return d < 0 || a >= d;
    },
  };
}

/** re-reads the given URLs politely; returns snapshot entries keyed by URL. figuresByUrl: figures to look for on each page. */
export async function rereadSources(urls, { fetchImpl, readAt, figuresByUrl = new Map(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), minDelayMs = MIN_DELAY_MS, log = () => {} }) {
  const robotsByHost = new Map(); const lastByHost = new Map(); const out = {};
  const polite = async (host, delayMs) => { const wait = (lastByHost.get(host) || 0) + delayMs - Date.now(); if (wait > 0) await sleep(wait); lastByHost.set(host, Date.now()); };
  const get = (url) => fetchImpl(url, { method: 'GET', redirect: 'follow', headers: { 'user-agent': USER_AGENT, accept: 'text/html,text/plain' }, signal: AbortSignal.timeout(20000) });
  for (const url of [...urls].sort()) {
    const u = new URL(url); const host = u.host;
    if (!robotsByHost.has(host)) {
      await polite(host, minDelayMs);
      try { const r = await get(`${u.protocol}//${host}/robots.txt`); robotsByHost.set(host, parseRobots(r.status === 200 ? await r.text() : '')); } catch { robotsByHost.set(host, parseRobots('')); }
    }
    const robots = robotsByHost.get(host);
    const row = { url, readAt, robots: robots.allowed(u.pathname + u.search) ? 'allowed' : 'disallowed' };
    if (row.robots === 'disallowed') { out[url] = row; log(`robots.txt refuse ${url}`); continue; }
    await polite(host, Math.max(minDelayMs, robots.delayMs));
    try {
      const res = await get(url);
      row.http = res.status; row.finalUrl = res.url || url;
      const html = await res.text();
      if (res.status === 200) {
        const text = normalisedText(html);
        row.sha256 = sha256(text);
        row.pageVerifiedOn = pageVerifiedOn(html);
        row.inForceSince = /legifrance\.gouv\.fr/.test(url) ? inForceSince(html) : null;
        const want = [...(figuresByUrl.get(url) || [])].sort();
        const have = numbersIn(text);
        row.figuresChecked = want; row.figuresFound = want.filter((f) => have.has(f));
      }
    } catch (e) { row.http = null; row.error = e?.name || 'error'; }
    log(`${row.http ?? row.error} ${url}`);
    out[url] = row;
  }
  return out;
}

/** figures to look for, per URL, across the register */
export function figuresByUrl(register) {
  const m = new Map();
  for (const r of register.rights || []) {
    const sources = citedSources(r);
    for (const c of r.conditions || []) {
      const figs = conditionFigures(c); if (!figs.length) continue;
      const { primary, extra } = sourcesForCondition(c, sources);
      for (const s of [...primary, ...extra]) { if (!m.has(s.url)) m.set(s.url, new Set()); figs.forEach((f) => m.get(s.url).add(f)); }
    }
  }
  return m;
}

const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
export const serialiseSnapshot = (snap) => `${JSON.stringify(sortKeys(snap), null, 2)}\n`;

export function parisToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// ---------------------------------------------------------------- CLI

/**
 * @param {string[]} argv
 * @param {{ fetchImpl?: typeof fetch, now?: Date, log?: (s: string) => void, err?: (s: string) => void, sleep?: (ms: number) => Promise<void>, minDelayMs?: number }} [deps]
 * @returns {Promise<number>} exit code
 */
export async function main(argv = process.argv.slice(2), deps = {}) {
  const log = deps.log || ((s) => console.log(s)); const err = deps.err || ((s) => console.error(s));
  const bad = argv.filter((a) => FORBIDDEN_FLAGS.includes(a.split('=')[0]));
  if (bad.length) {
    err(`refusé (${bad.join(', ')}) : la pré-analyse automatique ne valide rien et n'écrit aucun statut. Seule une personne qualifiée nommée valide une règle, par le formulaire D11 (scripts/d11-review.mjs apply --write).`);
    return 3;
  }
  const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const online = argv.includes('--online');
  const registerPath = path.resolve(opt('--register') || DEFAULT_REGISTER);
  const outDir = path.resolve(opt('--out-dir') || DEFAULT_OUT_DIR);
  const referenceDate = opt('--date') || parisToday(deps.now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(referenceDate)) { err('--date YYYY-MM-DD'); return 2; }
  // the packs never go next to the register or into data/
  const dataDir = path.join(ROOT, 'data');
  if (outDir === path.dirname(registerPath) || outDir === dataDir || outDir.startsWith(`${dataDir}${path.sep}`)) { err(`refusé : répertoire de sortie ${outDir} (jamais à côté du registre ni dans data/)`); return 3; }

  const registerText = fs.readFileSync(registerPath, 'utf8');
  const register = JSON.parse(registerText);
  const legalIndex = JSON.parse(fs.readFileSync(DEFAULT_LEGAL_INDEX, 'utf8'));
  const snapPath = path.join(outDir, SNAPSHOT_FILE);
  let snapshot = { schema: 'ada.d11-prereview-sources.v1', statement: `${DISCLAIMER}. Métadonnées de relecture des pages officielles citées (aucun texte de page conservé).`, pages: {} };
  try { snapshot = JSON.parse(fs.readFileSync(snapPath, 'utf8')); } catch { /* first run: sources « non vérifiées » */ }

  if (online) {
    const fetchImpl = deps.fetchImpl || globalThis.fetch;
    const urls = new Set(register.rights.flatMap((r) => citedSources(r).map((s) => s.url)));
    const fresh = await rereadSources(urls, { fetchImpl, readAt: referenceDate, figuresByUrl: figuresByUrl(register), sleep: deps.sleep, minDelayMs: deps.minDelayMs ?? MIN_DELAY_MS, log });
    const pages = { ...(snapshot.pages || {}) };
    for (const [url, row] of Object.entries(fresh)) {
      const prev = pages[url];
      pages[url] = { ...row, ...(prev?.sha256 && row.sha256 ? { previousSha256: prev.sha256 === row.sha256 ? prev.previousSha256 ?? null : prev.sha256 } : {}) };
      if (pages[url].previousSha256 === null || pages[url].previousSha256 === undefined) delete pages[url].previousSha256;
    }
    snapshot = { ...snapshot, pages };
  }

  const { files, results } = buildPrereview({ register, registerText, legalIndex, snapshot, referenceDate });
  if (argv.includes('--check')) {
    const diff = [...files].filter(([name, content]) => { try { return fs.readFileSync(path.join(outDir, name), 'utf8') !== content; } catch { return true; } }).map(([n]) => n);
    if (diff.length) { err(`packs différents : ${diff.join(', ')}`); return 1; }
    log('packs à jour');
    return 0;
  }
  fs.mkdirSync(outDir, { recursive: true });
  for (const [name, content] of files) fs.writeFileSync(path.join(outDir, name), content);
  if (online) fs.writeFileSync(snapPath, serialiseSnapshot(snapshot));
  // belt and braces: the register is byte-identical after the run
  if (fs.readFileSync(registerPath, 'utf8') !== registerText) throw new Error('register changed during the pre-review');
  for (const r of results) log(`${r.id}: ${r.counts.BLOQUANT} BLOQUANT, ${r.counts['À VÉRIFIER']} À VÉRIFIER, ${r.counts.INFO} INFO`);
  log(`${DISCLAIMER} — ${files.size} fichiers dans ${path.relative(ROOT, outDir) || outDir}`);
  return 0;
}

if (isMainModule(import.meta.url)) main().then((code) => { process.exitCode = code; }, (e) => { console.error(e?.message || e); process.exitCode = 1; });
