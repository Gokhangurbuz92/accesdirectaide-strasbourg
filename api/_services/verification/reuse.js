/**
 * Reuse terms of the publishers whose pages the platform reads (R29, extended R41-IJ). One registry for the news and the content chain.
 *
 * Reading a page to verify a fact (address, fingerprint, date kept) is allowed for every official source; REPUBLISHING its words is allowed only when the
 * publisher's legal notice or licence allows it (« open »). Each entry was read by hand on the publisher's legal notice, with its address and date. A host that
 * is not listed is NOT open (fail-closed): its words are never republished, only facts written in our own words.
 */

/** @typedef {{ status: 'open' | 'authorisation-required', publisher: string, licence?: string, evidenceUrl: string, checkedAt: string, profile?: 'service-public' | 'generic', verbatimOnly?: boolean }} ReuseTerms */
/* verbatimOnly (B18): the words may be shown only UNCHANGED, as a verbatim news item — never as an excerpt in a content record, never as the basis of a
   summary or FALC text written by a model: isReuseOpen() is false for them, only the news verifier publishes them (verbatim lane only). */
/* profile: how the news verifier reads the publisher's own page (news-verification.js); Service-Public hosts keep the R29 rules (audience « Particuliers »). */

/** @type {Readonly<Record<string, ReuseTerms>>} */
export const REUSE_BY_HOST = Object.freeze({
  'www.service-public.gouv.fr': { status: 'open', publisher: 'Service-Public.fr (DILA)', licence: 'Licence Ouverte 2.0 (etalab-2.0)', evidenceUrl: 'https://www.service-public.gouv.fr/P10025', checkedAt: '2026-10-31' },
  // the previous address of the same DILA site (it now redirects to service-public.gouv.fr): same publisher, same licence and legal notice
  'www.service-public.fr': { status: 'open', publisher: 'Service-Public.fr (DILA)', licence: 'Licence Ouverte 2.0 (etalab-2.0)', evidenceUrl: 'https://www.service-public.gouv.fr/P10025', checkedAt: '2026-10-31' },
  'entreprendre.service-public.gouv.fr': { status: 'open', publisher: 'Service-Public.fr Entreprendre (DILA)', licence: 'Licence Ouverte 2.0 (etalab-2.0)', evidenceUrl: 'https://www.service-public.gouv.fr/P10025', checkedAt: '2026-10-31' },
  // Actualités v2 (11/11/2026): legal notices read on the publishers' sites; texts only (no image is covered or taken)
  'www.insee.fr': { status: 'open', publisher: 'Insee', licence: 'Licence Ouverte 2.0 (etalab-2.0)', evidenceUrl: 'https://www.insee.fr/fr/information/2008466', checkedAt: '2026-11-11', profile: 'generic' },
  'www.vie-publique.fr': { status: 'open', publisher: 'Vie-publique.fr (DILA)', licence: 'Licence Ouverte 2.0 (etalab-2.0)', evidenceUrl: 'https://www.vie-publique.fr/mentions-legales', checkedAt: '2026-11-11', profile: 'generic' },
  'www.info.gouv.fr': { status: 'open', publisher: 'info.gouv.fr (Service d’information du Gouvernement)', licence: 'Licence Ouverte 2.0 (etalab-2.0)', evidenceUrl: 'https://www.info.gouv.fr/mentions-legales', checkedAt: '2026-11-11', profile: 'generic' },
  // own terms: reuse allowed if the item is kept intact and credited « © Union européenne – Source : Parlement européen »; a partial reproduction links the full item
  'www.europarl.europa.eu': { status: 'open', publisher: 'Parlement européen', licence: '© Union européenne – Source : Parlement européen (réutilisation autorisée, intégrité et source)', evidenceUrl: 'https://www.europarl.europa.eu/legal-notice/fr', checkedAt: '2026-11-11', profile: 'generic' },
  // B18 (30/11/2026): reuse allowed only WORD FOR WORD — the news shows these items in the verbatim lane (api/_services/news/verbatim.js: title and excerpt
  // unchanged, attribution, licence, extraction date; no summary, FALC text, translation or image)
  'www.cnil.fr': { status: 'open', publisher: 'CNIL', licence: 'CC BY-ND 4.0 FR (textes repris sans modification ; images exclues)', evidenceUrl: 'https://www.cnil.fr/fr/mentions-legales', checkedAt: '2026-11-30', profile: 'generic', verbatimOnly: true },
  'www.defenseurdesdroits.fr': { status: 'open', publisher: 'Défenseur des droits', licence: 'Informations publiques (CRPA L321-1, L322-1 : sans altération du sens, source et date citées ; images et logos exclus)', evidenceUrl: 'https://www.defenseurdesdroits.fr/mentions-legales-367', checkedAt: '2026-11-30', profile: 'generic', verbatimOnly: true },
  'www.grandest.fr': { status: 'authorisation-required', publisher: 'Région Grand Est', evidenceUrl: 'https://www.grandest.fr/mentions-legales/', checkedAt: '2026-11-03' },
  'www.grand-est.ars.sante.fr': { status: 'authorisation-required', publisher: 'ARS Grand Est', evidenceUrl: 'https://www.grand-est.ars.sante.fr/mentions-legales-9', checkedAt: '2026-11-03' },
  // R41: « Aucune reproduction … sans autorisation expresse » (rubrique « Contenu et propriété intellectuelle »)
  'www.strasbourg.eu': { status: 'authorisation-required', publisher: 'Ville et Eurométropole de Strasbourg', evidenceUrl: 'https://www.strasbourg.eu/mentions-legales', checkedAt: '2026-11-03' },
  // R41: reproduction totale ou partielle interdite sans accord préalable (art. L122-4 CPI cité par la page)
  'www.alsace.eu': { status: 'authorisation-required', publisher: 'Collectivité européenne d’Alsace', evidenceUrl: 'https://www.alsace.eu/mentions-legales/', checkedAt: '2026-11-03' },
});

/**
 * R13 A04 (D06, programme A11) — the strasbourg.eu connector, CLOSED until the Ville et Eurométropole de Strasbourg grants a written reuse authorisation
 * (register C08) and a named reviewer of the FSL pages exists (DEC-R42-04). Three environment values, all required (fail closed):
 *   ADA_STRASBOURG_CONNECTOR=on
 *   ADA_STRASBOURG_REUSE_AUTHORISATION=<reference of the written authorisation>|<YYYY-MM-DD of the authorisation>
 *   ADA_STRASBOURG_FSL_REVIEWER_SET=true   (the reviewer is named in the owner's register, never here)
 * Until then strasbourg.eu stays « authorisation-required »: its pages are read to verify facts (hash and date only), their words are never republished.
 * @param {Record<string, string | undefined>} [envVars] @returns {ReuseTerms | null} the « open » terms granted by the authorisation, or null
 */
export function strasbourgAuthorisedTerms(envVars = process.env) {
  if (String(envVars.ADA_STRASBOURG_CONNECTOR || '').trim() !== 'on') return null;
  if (String(envVars.ADA_STRASBOURG_FSL_REVIEWER_SET || '').trim() !== 'true') return null;
  const m = /^([A-Za-z0-9][A-Za-z0-9 ._/-]{2,79})\|(\d{4}-\d{2}-\d{2})$/.exec(String(envVars.ADA_STRASBOURG_REUSE_AUTHORISATION || '').trim());
  if (!m || Number.isNaN(Date.parse(`${m[2]}T00:00:00Z`))) return null;
  return { status: 'open', publisher: 'Ville et Eurométropole de Strasbourg', licence: `Autorisation écrite de réutilisation ${m[1].trim()} du ${m[2]}`,
    evidenceUrl: REUSE_BY_HOST['www.strasbourg.eu'].evidenceUrl, checkedAt: m[2], profile: 'generic' };
}

/** the reuse terms of an address's host, or null when the host is not registered @param {string} url @param {Record<string, string | undefined>} [envVars] @returns {ReuseTerms | null} */
export function reuseOf(url, envVars = process.env) {
  let host = '';
  try { host = new URL(String(url)).hostname; } catch { return null; }
  if (host === 'www.strasbourg.eu') { const granted = strasbourgAuthorisedTerms(envVars); if (granted) return granted; }   // A04: closed by default
  return Object.prototype.hasOwnProperty.call(REUSE_BY_HOST, host) ? REUSE_BY_HOST[host] : null;
}

/** may the words of this address be republished (excerpts, texts written from them)? Only a registered « open » host that is not verbatim-only (B18);
 * anything else (unknown, malformed) is not @param {string} url */
export const isReuseOpen = (url) => { const r = reuseOf(url); return r?.status === 'open' && r.verbatimOnly !== true; };
