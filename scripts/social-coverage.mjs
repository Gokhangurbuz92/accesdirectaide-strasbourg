#!/usr/bin/env node
/**
 * Extension R32 — measured coverage of the social-sector reference (data/reference/social-domains.v1.json) by the PUBLISHED catalogue.
 *
 *   node scripts/social-coverage.mjs [--base https://www.accesdirectaide.fr] [--cache <dir with aide.json, demarche.json, guide.json, actualite.json,
 *        dispositif.json, structures.json>] [--scenarios <orientation results.json>] [--services <services_externes.json>] --out data/reference/social-coverage.v1.json [--md <report.md>]
 *
 * For each subdomain: the verified rights content (aides, démarches, guides, dispositifs, news) whose title or text contains one of its keywords,
 * the published places of its place types, whether the cross-language search knows its domain, and the official emergency numbers it carries.
 * Status (never one merged percentage):
 *   COVERED_VERIFIED   verified rights content AND (local places, or the subdomain is national/remote by nature)
 *   PARTIALLY_COVERED  verified rights content OR places OR a declared service of a published place (FA-D2), not the full pair
 *   TAXONOMY_ONLY      the reference names it, nothing published matches
 * A keyword match is a FINDING aid, not a relevance judgement: the matrix lists the matched slugs so a reviewer can check them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { publishedRecords } from './translate-content.mjs';
import TERMS from '../api/_services/verification/datainclusion-terms.js';
import { withoutExclusions } from '../api/lib/finess-labels.js';   // R37: « (non compris …) » clauses never match
import { isMainModule } from './lib/is-main.mjs';
import { EXTRA } from '../api/_services/verification/classify.js';   // FA-D2: the words the reference lacks, shared with the classification

/** R36: the kind of answer each need calls for (data/reference/service-response-types.v1.json) */
const RESPONSES = JSON.parse(fs.readFileSync(new URL('../data/reference/service-response-types.v1.json', import.meta.url), 'utf8')).subdomains;
const annuaireRecord = (p) => String(p.source_url || '').startsWith('https://lannuaire.service-public.gouv.fr/');

const arg = (n, d = null) => { const i = process.argv.indexOf(`--${n}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, "'");
const text = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(text).join(' ') : v && typeof v === 'object' ? Object.values(v).map(text).join(' ') : '');
const RIGHTS_FIELDS = ['titre', 'cest_quoi', 'description', 'pour_qui', 'description_courte', 'contenu_detaille', 'resume', 'contenu', 'contenu_json', 'summary_falc', 'description_falc', 'mots_cles'];
/** subdomains that are served nationally or remotely (official numbers, national procedures): local places are not required to cover them */
const REMOTE = new Set(['signalement', 'crise-suicide', 'violences-conjugales', 'violences-sexuelles', 'victimes', 'maltraitance-ages', 'harcelement', 'minima-sociaux', 'couverture-sante', 'prestations-familiales', 'mdph-droits', 'apa-aspa', 'titre-sejour', 'protection-temporaire', 'impots', 'surendettement', 'inclusion-bancaire', 'dalo', 'recours', 'mesures', 'deces-deuil', 'defenseur-droits']);

/** the Eurométropole de Strasbourg: postal codes and towns */
const EMS_POSTCODE = /^(67000|67100|67200|67300|67380|67400|67450|67540|67800|67810|67118|67201|67202|67203|67204|67205|67206|67207|67210|67460|67500|67550|67610|67640|67720|67770|67830|67840|67850|67870|67880|67960)$/;
const EMS_TOWN = /strasbourg|schiltigheim|illkirch|lingolsheim|bischheim|hoenheim|ostwald|souffelweyersheim|eckbolsheim|wolfisheim|oberhausbergen|mittelhausbergen|niederhausbergen|reichstett|vendenheim|lampertheim|mundolsheim|la wantzenau|geispolsheim|entzheim|holtzheim|plobsheim|eschau|fegersheim|blaesheim|lipsheim|achenheim|breuschwickersheim|hangenbieten|kolbsheim|oberschaeffolsheim/i;
const finessRecord = (p) => String(p.source_url || '').startsWith('https://finess.esante.gouv.fr/');
const isEms = (p) => EMS_POSTCODE.test(String(p.code_postal || '')) || EMS_TOWN.test(fold(p.ville));
/** data·inclusion thématique label → code (the schema's own vocabulary) */
const CODE_OF_THEME = new Map(Object.entries(TERMS.lists.thematiques || {}).map(([code, label]) => [label, code]));

/**
 * FA-D2 (18/11/2026): the subdomains the verification chain placed a record in (auto_check.classification, kept in the --cache dump as « cls »; a public Level 1
 * record also carries them as mots_cles [domain, subdomain]), or null for a record nobody classified (hand-written content: words decide, as before).
 * With 1 400 Level 1 fiches in the LAB catalogue, context-blind words counted « pension alimentaire » as food aid, « permis de construire » as mobility to work
 * and « budget prévisionnel d'une copropriété » as budget advice: a classified record now counts only where the classification put it.
 * @param {any} r @returns {Set<string> | null}
 */
export function classifiedSubdomains(r) {
  const c = r?.cls || r?.auto_check?.classification;
  if (c && typeof c === 'object') return new Set([...(Array.isArray(c.subdomains) ? c.subdomains : []), ...(c.domain && c.subdomain ? [`${c.domain}/${c.subdomain}`] : [])]);
  const official = r?.mode === 'OFFICIAL_SOURCE' || r?.auto_check?.textsMode === 'OFFICIAL_SOURCE';
  if (official && Array.isArray(r.mots_cles) && r.mots_cles.length) return new Set(r.mots_cles[1] ? [`${r.mots_cles[0]}/${r.mots_cles[1]}`] : []);
  return null;
}

export function matchKeyword(haystack, kw) {
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  const k = fold(kw); const h = fold(haystack);
  if (/^[a-z0-9]{2,5}$/i.test(kw) && kw === kw.toUpperCase()) return new RegExp(`(?<![\\p{L}\\d])${k}(?![\\p{L}\\d])`, 'u').test(h);   // acronyms: whole word
  return h.includes(k);
}

/** @param {any} ref @param {any} data @param {Set<string>} lexiconIds @param {Map<string, number>} [scenarioHits] passing orientation scenarios per subdomain */
export function coverage(ref, data, lexiconIds, scenarioHits = new Map(), responses = RESPONSES) {
  const rows = [];
  for (const d of ref.domains) for (const s0 of d.subdomains) {
    // FA-D2: the classification's extra words (EXTRA) count here too — one list, so a need the classifier reaches is not measured empty
    const extra = EXTRA[`${d.id}/${s0.id}`] || [];
    const s = { ...s0, keywords: [...s0.keywords, ...extra] };
    // a classified record counts where the chain placed it, or where a curated EXTRA word names it in its title (a record classified before the word was added)
    const placedHere = (r, placed) => placed.has(`${d.id}/${s.id}`) || extra.some((kw) => matchKeyword(text(r.titre), kw));
    const rights = [];
    for (const kind of ['aide', 'demarche', 'guide', 'dispositif', 'actualite']) {
      for (const r of data[kind] || []) {
        const placed = classifiedSubdomains(r);
        if (placed) { if (placedHere(r, placed)) rights.push(`${kind}:${r.slug}`); continue; }
        const hay = RIGHTS_FIELDS.map((f) => text(r[f])).join(' ');
        if (s.keywords.some((kw) => matchKeyword(hay, kw))) rights.push(`${kind}:${r.slug}`);
      }
    }
    const places = (data.structures || []).filter((p) => s.structureTypes.includes(p.type_structure));
    const inEms = places.filter(isEms);
    const answer = responses[s.id] || null;
    // R36: a need served by an official national channel (hotline, benefit, national procedure) is remote by nature, as the R32 list already said for others
    const remote = REMOTE.has(s.id) || s.emergency.length > 0 || answer?.national === true;
    // R34: the stricter evidence ladder. A keyword in a long text, or a building of the right type, is not proof that a service exists for this need.
    const titled = []; const procedures = [];
    for (const kind of ['aide', 'demarche', 'guide', 'dispositif']) for (const r of data[kind] || []) {
      const placed = classifiedSubdomains(r);
      if (placed ? placedHere(r, placed) : s.keywords.some((kw) => matchKeyword(text(r.titre), kw))) { titled.push(`${kind}:${r.slug}`); if (kind === 'demarche' || kind === 'guide') procedures.push(`${kind}:${r.slug}`); }
    }
    // the services of a place: its own declared list, and the services data·inclusion attributes to it (Structure.services_externes: schema labels only,
    // each with its producer and authority — a public operator, the managing body, or a self-declaration on a platform)
    const themeOk = (label) => { const code = CODE_OF_THEME.get(label); return Boolean(code) && s.dataInclusion.some((t) => (t.endsWith('--') ? code.startsWith(t) : code === t)); };
    const matching = (p) => [
      // R35: on a record made from FINESS, « services » are the activities the register records as authorized and exercised (an official authorization)
      // (the activity is read with the establishment's official FINESS category: « SESSAD » is the category, « Éducation générale et soins spécialisés… » the
      // authorized activity; a category with no active authorized activity counts for nothing)
      ...(Array.isArray(p.services) ? p.services : []).filter((x) => s.keywords.some((kw) => matchKeyword(finessRecord(p) ? `${p.type_structure} ${withoutExclusions(x)}` : String(x), kw)))
        .map(() => ({ authority: finessRecord(p) ? 'AUTORISATION_FINESS' : 'STRUCTURE', updatedAt: p.date_verification })),
      ...((p.services_externes && p.services_externes.services) || []).filter((x) => (x.themes || []).some(themeOk) || s.keywords.some((kw) => matchKeyword(`${x.nom} ${(x.themes || []).join(' ')}`, kw))),
      // R36: where the place IS the public service (a mairie, a CCAS, a health centre: placeIsService), its official directory record — Annuaire de
      // l'administration or FINESS — is the service; a place of another kind, or from another source, is still only a building
      ...(answer?.placeIsService && s.structureTypes.includes(p.type_structure) && (annuaireRecord(p) || finessRecord(p)) ? [{ authority: 'LIEU_SERVICE_PUBLIC', updatedAt: p.date_verification }] : []),
    ];
    const services = (data.structures || []).map((p) => ({ p, list: matching(p) })).filter((x) => x.list.length);
    // R38: a national hotline (service-response-types « national-hotline ») is a service when a PUBLISHED official Service-Public sheet states its number
    // for this need: the number (spaces ignored, at least 3 digits — never « 15 » alone) within 300 characters of a keyword of the subdomain. A typed,
    // separately counted path (serviceEvidence = OFFICIAL_SHEET_HOTLINE): the sheet text is the State's own statement that the channel exists and is reachable.
    const hotlineSheets = !(answer?.types || []).includes('national-hotline') ? [] : (data.guide || []).filter((g) => /service-public\.(gouv\.)?fr/.test(text(g.sources_urls) + text(g.contenu_json?.provenance))).filter((g) => {
      const t = fold(RIGHTS_FIELDS.map((f) => text(g[f])).join(' ')).replace(/(\d) (?=\d)/g, '$1');
      return s.emergency.filter((n) => /^\d{3,}$/.test(n)).some((n) => [...t.matchAll(new RegExp(`(?<!\\d)${n}(?!\\d)`, 'g'))].some((m) => s.keywords.filter((kw) => !/^\d+$/.test(kw)).some((kw) => t.slice(Math.max(0, m.index - 300), m.index + 300).includes(fold(kw)))));
    }).map((g) => `guide:${g.slug}`);
    const servicesEms = services.filter((x) => isEms(x.p));
    // FA-D2: TAXONOMY_ONLY means nothing published matches — a published place that declares a service for this need (data·inclusion) is something:
    // such a need is PARTIALLY_COVERED, never COVERED_VERIFIED on services alone (LAB 18/11: iae, illettrisme, isolement had 2 / 9 / 46 such services)
    const status = rights.length && (places.length || remote) ? 'COVERED_VERIFIED' : rights.length || places.length || services.length ? 'PARTIALLY_COVERED' : 'TAXONOMY_ONLY';
    const contact = (p) => Boolean(p.telephone || p.email || p.site_web);
    const official = (x) => x.list.some((v) => ['OPERATEUR_PUBLIC', 'ORGANISME_GESTIONNAIRE', 'AUTORISATION_FINESS', 'LIEU_SERVICE_PUBLIC'].includes(v.authority));
    const fresh = (x) => x.p.date_verification && Date.now() - Date.parse(x.p.date_verification) < 90 * 86400e3 && x.list.some((v) => v.updatedAt && Date.now() - Date.parse(v.updatedAt) < 365 * 86400e3);
    const evidence = {
      taxonomy: true,
      officialTopicSource: titled.length > 0 || s.emergency.length > 0,
      verifiedRightsContent: rights.length > 0,
      verifiedRightsByTitle: titled.length > 0,
      verifiedProcedure: procedures.length > 0,
      verifiedEstablishment: places.length > 0,
      declaredSpecificService: services.length > 0,
      verifiedSpecificService: services.some(official),
      territorialEligibility: remote || servicesEms.length > 0,
      accessModality: remote ? s.emergency.length > 0 || titled.length > 0 : servicesEms.some((x) => contact(x.p)),
      currentAvailability: !remote && servicesEms.some((x) => contact(x.p) && fresh(x)),
      orientationTested: (scenarioHits.get(s.id) || 0) > 0,
      officialHotlineInSheet: hotlineSheets.length > 0,
    };
    // SERVICE_VERIFIED: the right is named by an official title AND a person can reach it — by the official national channel for a need served
    // remotely by nature, or by a verified local service of the Eurométropole with a way to contact it and its opening hours
    // SERVICE_DECLARED: the same, but the local service is only self-declared on a platform (attributed to its producer, not verified by the State)
    const localOk = (pred) => servicesEms.some((x) => pred(x) && contact(x.p));
    const byTitle = evidence.verifiedRightsByTitle && (remote ? evidence.accessModality : localOk(official));
    const serviceStatus = byTitle || (remote && evidence.officialHotlineInSheet) ? 'SERVICE_VERIFIED'
      : evidence.verifiedRightsByTitle && !remote && localOk(() => true) ? 'SERVICE_DECLARED'
        : evidence.verifiedRightsByTitle || evidence.declaredSpecificService ? 'SERVICE_PARTIAL' : 'NO_VERIFIED_SERVICE';
    rows.push({ domain: d.id, letter: d.letter, subdomain: s.id, fr: s.fr, status,
      rightsContent: rights.length, rightsSlugs: rights.slice(0, 12), places: places.length, placesEurometropole: inEms.length, placeTypes: s.structureTypes,
      emergency: s.emergency, crossLanguageSearch: d.lexicon.some((c) => lexiconIds.has(c)), casf: s.casf, dataInclusion: s.dataInclusion,
      remoteByNature: remote, responseTypes: answer?.types || null, nationalChannel: answer?.channel || null, insufficient: answer?.insufficient || null, evidence, serviceStatus, serviceEvidence: serviceStatus === 'SERVICE_VERIFIED' ? (byTitle ? 'OFFICIAL_TITLE_AND_CHANNEL' : 'OFFICIAL_SHEET_HOTLINE') : null, hotlineSheets, titledSlugs: titled.slice(0, 8), services: services.length, servicesEurometropole: servicesEms.length, servicesOfficial: services.filter(official).length, servicePlaces: servicesEms.slice(0, 6).map((x) => x.p.slug), gap: status === 'COVERED_VERIFIED' ? null : rights.length ? 'missing verified local service data' : places.length ? 'missing verified rights content' : services.length ? 'missing verified rights content (declared services only)' : 'missing content and service data' });
  }
  const count = (k) => rows.reduce((a, r) => ({ ...a, [r[k]]: (a[r[k]] || 0) + 1 }), {});
  return { schema: 'ada-social-coverage/1', reference: ref.version, measuredAt: new Date().toISOString(), totals: { subdomains: rows.length, byStatus: count('status'), byServiceStatus: count('serviceStatus'),
      evidence: Object.fromEntries(Object.keys(rows[0]?.evidence || {}).map((k) => [k, rows.filter((r) => r.evidence[k]).length])) },
    byDomain: ref.domains.map((d) => ({ domain: d.id, letter: d.letter, fr: d.fr, ...Object.fromEntries(['COVERED_VERIFIED', 'PARTIALLY_COVERED', 'TAXONOMY_ONLY'].map((st) => [st, rows.filter((r) => r.domain === d.id && r.status === st).length])) })),
    rows, note: 'Two measurements. status = content coverage (keyword anywhere in published rights content, or places of the type). serviceStatus = stricter service coverage (official title naming the need, and a reachable channel: the national one for remote needs, a local SERVICE — not a building — with a contact channel otherwise: SERVICE_VERIFIED when a public operator or the managing body lists it, SERVICE_DECLARED when it is only self-declared on a platform). Keyword and place-type matches against the published (D-5 verified) catalogue. A match is not a relevance judgement; places are physical establishments, not verified services (the catalogue has no service-level records yet).' };
}

async function main() {
  const ref = JSON.parse(fs.readFileSync('data/reference/social-domains.v1.json', 'utf8'));
  const lex = JSON.parse(fs.readFileSync('data/i18n/search-lexicon.json', 'utf8'));
  const cache = arg('cache'); const base = arg('base', 'https://www.accesdirectaide.fr');
  const data = {};
  for (const kind of ['aide', 'demarche', 'guide', 'dispositif', 'actualite']) data[kind] = cache ? JSON.parse(fs.readFileSync(path.join(cache, `${kind}.json`), 'utf8')) : await publishedRecords(base, kind);
  data.structures = cache ? JSON.parse(fs.readFileSync(path.join(cache, 'structures.json'), 'utf8')) : [];
  // the list API does not carry the data·inclusion services of a place: --services <file [{ id, ext }]> (read from the database) adds them
  if (arg('services')) { const ext = new Map(JSON.parse(fs.readFileSync(arg('services'), 'utf8')).map((x) => [x.id, x.ext])); for (const p of data.structures) if (ext.has(p.id)) p.services_externes = ext.get(p.id); }
  // passing orientation scenarios (scripts/orientation-scenarios.mjs --out) count for a subdomain when one of its keywords is in the scenario's words
  const scenarioHits = new Map();
  if (arg('scenarios')) {
    const sc = JSON.parse(fs.readFileSync('data/reference/orientation-scenarios.v1.json', 'utf8')).scenarios;
    const res = JSON.parse(fs.readFileSync(arg('scenarios'), 'utf8')).rows;
    for (const d of ref.domains) for (const sd of d.subdomains) {
      const n = res.filter((r) => r.pass && r.expect !== 'abstain').filter((r) => { const s = sc.find((x) => x.id === r.id); return s && sd.keywords.some((kw) => [s.query, ...(s.words || [])].some((w) => matchKeyword(w, kw) || matchKeyword(kw, w))); }).length;
      if (n) scenarioHits.set(sd.id, n);
    }
  }
  const out = coverage(ref, data, new Set(lex.concepts.map((c) => c.id)), scenarioHits);
  out.catalogue = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length]));
  fs.writeFileSync(arg('out', 'data/reference/social-coverage.v1.json'), `${JSON.stringify(out, null, 1)}\n`);
  if (arg('md')) {
    const lines = ['| Domaine | Couvert (vérifié) | Partiel | Seulement nommé |', '|---|---|---|---|', ...out.byDomain.map((d) => `| ${d.letter}. ${d.fr} | ${d.COVERED_VERIFIED} | ${d.PARTIALLY_COVERED} | ${d.TAXONOMY_ONLY} |`)];
    fs.writeFileSync(arg('md'), `${lines.join('\n')}\n`);
  }
  console.log(JSON.stringify({ totals: out.totals, catalogue: out.catalogue }));
}

if (isMainModule(import.meta.url)) main().catch((e) => { console.error(e?.stack || e); process.exitCode = 1; });
