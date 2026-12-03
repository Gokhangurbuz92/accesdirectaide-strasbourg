// PKG-1 / D-5 — ratchet: every server file that reads the public content tables (Aide, Demarche, Structure, Dispositif) is either GUARDED by the central publication contract
// (api/lib/publicVisibility.js) or REVIEWED as not a public read path. A new reader that is in neither list fails here, so a new public surface cannot silently bypass D-5.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
// R11: also a table map ({ table: Aide, … }) read through a variable (api/_services/page-head.js)
const READS = /query\.(Aide|Demarche|Structure|Dispositif)\b|from\((schema\.)?(Aide|Demarche|Structure|Dispositif)\)|(FROM|JOIN) "?(Aide|Demarche|Structure|Dispositif)"?\b|\btable: (Aide|Demarche|Structure|Dispositif)\b/;
const walk = (dir, out = []) => {
  for (const n of readdirSync(join(root, dir))) {
    const rel = join(dir, n); const st = statSync(join(root, rel));
    if (st.isDirectory()) { if (!['node_modules', 'dist'].includes(n)) walk(rel, out); } else if (/\.(js|mjs|cjs|ts)$/.test(n) && !/\.test\./.test(n)) out.push(rel);
  }
  return out;
};

/** public read paths: MUST apply the publication contract */
const GUARDED = [
  'api/_handlers/translations.js',   // R32: decide()/visibleWhere before any translation is returned
  'api/_handlers/aides.js', 'api/_handlers/demarches.js', 'api/_handlers/structures.js', 'api/_handlers/dispositifs/index.js', 'api/_handlers/drees.js', 'api/_handlers/pdf.js',
  // R31 (D16): api/_handlers/search.js no longer reads a content table itself — its démarche and place sections go through api/lib/search-query.js (guarded)
  'api/_handlers/search-pro.js', 'api/_handlers/sitemap.js', 'api/_handlers/taxonomy.js',
  'api/lib/search-query.js', 'api/lib/hybrid-search.js', 'api/lib/gemini.js', 'scripts/generate-sitemap.mjs',
  // P22 (R11): the record pages' initial HTML (scripts/prerender.mjs no longer reads any record)
  'api/_services/page-head.js',
  // PKG-2: favourites only accept/show records that pass decide(); the access log / document list name organisations that HOLD a grant on the person's dossier (sharing domain)
  'api/_services/mon-espace.js',
  // G8: public indicators — counts only, every content query goes through visibleSql(kind, { mode: 'strict' }) or decide(…, { mode: 'strict' })
  'api/_services/public-indicators.js',
  // G14-OBS: the observatoire's supply map and appointment requests — counts only, every Structure read goes through visibleSql('structure', { mode: 'strict' })
  'api/_services/demand-signals.js',
  // R11-X §7.9: the professional directory — every Structure read goes through visibleSql('structure', { mode: 'strict' }) (verified, published, not held)
  'api/_services/pro-resources.js',
];
/** reviewed: not a citizen-facing content read path (reason in the comment) */
const REVIEWED_NOT_PUBLIC = {
  'api/_services/legal-basis.js': 'R12 SEL2: the declared retention of linked selections of the caller\'s own structure — reads and writes Structure.settings_json.selectionLinkedRetention of ctx.structureId (active member; written by an administrator); never a public read path',
  'api/_services/referral-lifecycle.js': 'R11-M: the declared reply window of a receiving structure — reads Structure.settings_json (referralReplyWindow) of one structure by id, inside a referral flow; no content, never a public read path',
  'api/_services/relations.js': 'R11-X M01: the person\'s own relations — reads the name (nom) of the structures that follow HER (her own cases) and of an MJPM service of her own mandates; never a public listing',
  'api/_handlers/cron/gdpr-purge.js': 'CR-01 B5e-1: the daily purge step receptionCountersPruned reads and prunes Structure.settings_json.receptionCounts (counts only, no row returned to anyone); never a public read path',
  'api/_services/reception.js': 'R11-X M02: the caller\'s own structure counters (Structure.settings_json of ctx.structureId) and the structure names of the person\'s own linked visits; never a public read path',
  'api/_services/gdpr-purge-r11-steps.js': 'R11 opening review (CR-01 C8): the daily purge steps collectiveActionMetaMinimised / collectiveActionAggregatesDeleted read and minimise Structure.settings_json.collectiveActions (counts only, no row returned to anyone); never a public read path',
  'api/_services/event-indicators.js': 'R12 (B17): counts the attendance COUNTS of collective actions from Structure.settings_json (no structure field returned, no public read path; ADA console only)',
  'api/_services/collective-actions.js': 'R11-X M03: the caller\'s own structure (name, settings_json.collectiveActions) for its collective actions; never a public read path',
  'api/_services/case-documents.js': 'R11 phase C: the prefill of a case document by a member who may open the case — reads the titre of the Aide / Demarche records linked (by id) to that case and the name of the case\'s own Structure; never a public listing',
  'api/_services/case-acknowledgements.js': 'R11 phase C: the documents shared with the person / her acknowledgement requests (rows keyed on her) — reads the name (nom) of the Structure that sent them; never a public read path',
  'api/_services/trames.js': 'R11 phase C: the trames a structure activated — reads Structure.settings_json (caseTrames) of the caller\'s own structure; no content, never a public read path',
  'api/_services/casework-plan.js': 'R11 phase B: the case sections of a member who may open the case — reads the titre of the Aide / Demarche records the professional linked (by id) to that case; never a public listing',
  'api/_services/casework-citizen.js': 'R11 phase B: the person\'s own accompaniments — reads the name (nom) of the Structure of each case on a dossier they own; never a public read path',
  'api/_services/casework-tasks.js': 'R11 phase B: a task assigned to a partner organisation — checks that the Structure id exists (tracking only, grants nothing); never a public read path',
  'api/_services/export-account-sections.js': 'R11 (0066): the person\'s own art. 15 export — reads the name (nom) of the Structure of their own waiting-list entries and acknowledgement requests (rows keyed on the person), never a public listing',
  'api/_services/legal-protection.js': 'G14-R3G: the verified representative of a protected adult (and that person) — reads the name of the Structure of the person\'s own appointments and of a declared MJPM service by SIRET; never a public read path',
  'api/_handlers/pro/hds-ticket.js': 'G14-R4: the professional HDS ticket — reads the caller\'s own membership and the statut of ITS Structure (active member of an active organisation) and the structure of one conversation; never a public read path',
  'api/_services/messaging-policy.js': 'R3: decides whether an appointment conversation is served (structure classification + service review of the appointment); reads Structure classification columns only, returns a yes / no, never a public read path',
  'api/_services/social-referrals.js': 'G14-PS: social referral (MFA professional members of verified organisations, and the person about their own referrals): reads Structure identity / classification of the parties only; never a public read path',
  'api/_services/pro-org.js': 'R11-P: internal organisation of the caller\'s OWN structure (administrator / unit manager): reads its settings_json keys (template choice, taxonomy of its services) and its verification / FINESS category for the MJPM authority; never a public read path',
  'api/_services/pro-workspace.js': 'R11-P: the composed workspace of the signed-in member: reads the template key of the member\'s OWN Structure; never a public read path',
  // administration / operations (authenticated staff; reviewers must see hidden records)
  'api/_handlers/admin/dashboard.js': 'admin', 'api/_handlers/admin/national-stats.js': 'admin', 'api/_handlers/admin/rag-health.js': 'admin', 'api/_handlers/admin/stats.js': 'admin',
  'api/_handlers/cron/health-alert.js': 'cron', 'api/_handlers/cron/ingest-annuaire.js': 'cron ingestion (writes)', 'api/_handlers/cron/ingest-structures.js': 'cron ingestion (writes)', 'api/_handlers/cron/link-check.js': 'cron',
  'api/_handlers/pro/health-check.js': 'professional back office', 'api/_handlers/pro/rdv-settings.js': 'professional back office (own organization)', 'api/_handlers/pro/system-maintenance.js': 'admin maintenance', 'api/_handlers/pro/auth/register.js': 'professional registration (writes own structure)',
  'api/_services/duplicate-register.js': 'admin: D13 duplicate register (MFA administrators compare records, hidden ones included)',
  'api/_services/admin-tasks.js': 'admin: « À traiter » counts for the administrator dashboard (counts only, hidden records included, nothing public)',
  'api/_services/verification/chain.js': 'automatic verification chain: reads every record (hidden ones included) to check it against the official sources; publishes only through content-verification.js, returns nothing public',
  'api/lib/agent-orchestrator.js': 'admin orchestrator (discovery of records to review)', 'api/_utils/dataQuality.js': 'data-quality monitor',
  // booking and sharing: governed by the ORGANIZATION's own publication (RDV settings / Pro membership), not by directory content verification; see docs/pkg1-d5-publication-policy-and-structure-model.md (open decision recorded)
  'api/_handlers/rdv.js': 'booking governed by StructureRdvSettings.isPublished', 
  'api/_services/rdv-booking-config.js': 'R42: the structure\'s own booking configuration (settings_json.rdvBooking), read by the booking engine; never returned publicly',
  'api/_services/rdv-request-actions.js': 'R11 phase D: reads "Structure" only for the name of the receiving organisation of a transfer the person was proposed (their own Mes rendez-vous view); the organisation was checked VERIFIED / NOT_ESSMS by the social referral',
  'api/_services/rdv-waitlist.js': 'R11 phase D: the waiting list of a booking structure (governed by StructureRdvSettings.isPublished, like rdv.js); external recommendations only for statut actif + VERIFIED structures',
  'api/_services/rdv-member-hours.js': 'R42-CDGG: the members\' own working hours (settings_json.rdvMemberHours) of one structure by id, read by the booking engine and the pro hours screen; never returned publicly',
  'api/_services/external-booking.js': 'G14 release 3: a place\'s own booking page — reads "Structure" only to check that an id exists (writes) and for the administrator review queue (name, slug, website); its public reads take ids the D-5-filtered directory list or record already returned',
  'api/_services/service-sensitivity-review.js': 'R45 ENG-LR-2: the administrator-verified sensitivity of a structure\'s services (settings_json.serviceSensitivity) by structure id, read by the booking engine and the administrator review route; never returned publicly',
  'api/_handlers/public/dossier-grants.js': 'sharing targets = Pro organizations with active members', 'api/_utils/share-access.js': 'authorization helper (membership)', 'api/_handlers/auth/outlook-callback.js': 'OAuth callback (writes)',
  // PKG-4: organization NAMES in the person's own DSR export / follow-ups, and in the professional back office (cases of the caller's organization; referral targets limited
  // to statut 'actif' + verification_status 'VERIFIED' organizations with active members). Not a citizen-facing directory read; no unverified fact is published.
  'api/_services/privacy.js': 'DSR export of the person (names of organizations that hold their grant)', 'api/_services/pro-cases.js': 'professional back office + the person\'s own follow-ups',
  'api/_services/referrals.js': 'professional back office (verified receivers only) + the person\'s own referrals',
  'api/_services/dossier-referent.js': 'M2: the organization NAME of a contact person, for the dossier\'s owner and for organizations holding a grant (authenticated; not a public read path)',
  'api/_services/dsr-review.js': 'ADA MFA review of a person\'s access request (organization names of their own case notes); never public',
  'api/_services/content-versions.js': 'PKG-5 / A07: administrator versions and rollback of a record (MFA); never public',
  'api/_services/privacy-console.js': 'PKG-5 / A12: administrator privacy console (legal-hold existence check by id); never public',
  'scripts/lab-local.mjs': 'PKG-5 local LAB CLI (owner machine): counts records for the status line; never public',
  'api/_services/falc-governance.js': 'PKG-6 / D19: administrator FALC review (reads public text of one record by id); never public',
  'api/lib/local-ai-metrics.js': 'PKG-6 / A14: administrator AI metrics (counts Aide rows with an embedding, using visibleSql for the public count); never public',
  'api/_services/territorial-stats.js': 'PKG-5 / I03 I04: counts of verified organizations per commune for institutional aggregates (no record content); signed partners / admins only',
  'api/_services/org-lifecycle.js': 'PKG-5 / E01: administrator organization list (identity, activity, D-5 decision shown apart); admin sessions only, never public',
  'api/_services/pro-mfa-invitation.js': 'G14: reads the member\'s Structure statut / verification_status to refuse an MFA invitation to an unverified structure; professional / admin sessions only, never public',
  'api/_services/pro-self-registration.js': 'G14: administrator decision on a structure\'s own ADA Pro sign-up request (reads the Structure it verifies); admin MFA sessions only, never public',
  'api/_handlers/pro/dossier/redeem.js': 'E01: reads only statut / verification_status of the redeeming organization (eligibility check); never public',
  'api/lib/structure-model.js': 'D8: read-only Organisation / Établissement / Service view of one record for LAB analysis (identifiers, service origins); not wired to any public route',
  'api/_utils/org-eligibility.js': 'D8: names the record an active SAME_ENTITY duplicate decision keeps (id / nom) for a SUPERADMIN invitation refusal; never public',
  'api/_services/platform-invitation.js': 'Release A / G-1: reads only id / nom / statut / verification_status of the ONE organization a second-factor SUPERADMIN names for its first administrator\'s invitation (eligibility check); never public',
  'api/_handlers/pro/auth/proconnect.js': 'R46 / N09: reads only the nom of the organizations of the identified person\'s own active accounts, so that they choose one; never public',
  'api/_handlers/pro/auth/login.js': 'PRO-11: reads only id / nom of the organizations whose account matched the password (the person\'s own), so that they choose one; never public',
  'api/_services/pro-public-profile.js': '02/12/2026: professionalSignatureName reads the nom of the caller\'s OWN structure for « Préparé par » on a recap the caller is already authorized to print (pro auth + dossier grant); never public',
  'api/_handlers/pro/auth/forgot-password.js': 'PRO-11: reads only the nom of the organizations of the address\'s own accounts, for the reset e-mail sent to that address; never public',
  'api/_services/org-stats.js': 'organization statistics: own organization, or k-anonymous aggregates over VERIFIED organizations (no organization named); never public',
  'api/_services/structure-proposals.js': 'Espace Structure: the organization\'s OWN record (members only) and the ADA MFA review queue; never public',
  'api/lib/retrieval-index.js': 'PKG-11 / D16: index rebuild of the D-5-VISIBLE aides only (visibleSql); writes vectors, no public output',
  'scripts/lab/seed-cdgg-conseil.mjs': 'R42-CDGG: LAB fixture writer of the fictional « CDGG Conseil » (refuses a non-local, non-LAB database and a non-lab mode); writes and removes only its own synthetic_fixture rows, never served',
  'scripts/lab/r11-ux-seed.mjs': 'R11 UX review: LAB fixture writer on a loopback *_test database only (refuses production, enforcement on, a non-local DB); reads one synthetic Demarche id and rewrites the synthetic r47q- places\' audience label; never served',
  'scripts/pro-superadmin-bootstrap.mjs': 'R43 (E3): one-time owner CLI creating the first platform SUPERADMIN; reads only the id of its own internal draft structure (fixed slug), never served',
  'scripts/search-eval.mjs': 'PKG-11 / D16: LAB measurement on its own synthetic fixtures (refuses a non-local database); no public output',
  'api/_handlers/pro/orientation-baskets.js': 'R18 (R31): reads only the nom of the caller\'s own organization for the summary heading; the catalogue items go through visibleSql (api/_services/orientation-basket.js)',
  'api/_services/link-check.js': 'PKG-11 / A05: link check of the D-5-VISIBLE records only (visibleSql), allow-listed official hosts; no public output',
  'api/_services/job-board.js': 'X05 (expansion, closed by default): reads only id / nom / statut / verification_status of the EMPLOYER organization — its own listings (pro side), the review queue (MFA admin), and the public board, which names only the employer of a listing that employer itself published (active and E01-verified); no content record is served',
  'api/_services/org-closure.js': 'PKG-11 / E08: the organization\'s own closure request and the ADA two-person MFA review (organization name, counts); never public',
  'api/_services/admin-content.js': 'PKG-11 / A02: the administrators\' catalogue editing (only through /api/admin/content: admin session + MFA); found by the R11 table-map detection, never a public read',
  'scripts/q11-multi-instance.mjs': 'R11: Q11 local SIMULATION on a DISPOSABLE local database (refuses another): inserts and deletes its own synthetic rows, never served',
  'scripts/finess-add-category.mjs': 'R38: owner command on the owner machine (bounded FINESS category insert): reads only the FINESS numbers already listed and the row count; never served; the records are created and verified by the veille FINESS step (D-5 ledger)',
  'scripts/finess-activities-import.mjs': 'R36: owner command on the owner machine (bounded FINESS activity import): reads the FINESS records for the change set and counts; never served, writes only `services` of published verified records with a VERIFY of its evidence (D-5 ledger)',
  'scripts/lib/finess-activities.mjs': 'R36: the library of that owner command (same scope); never imported by a served handler',
  'scripts/lib/datainclusion-import.mjs': 'R6: owner command library (data·inclusion open-data import, dry-run by default): reads the Structure records to match the places; writes only services_externes of records NOT shown to the public, new DRAFT records (brouillon, UNVERIFIED) and review-queue entries; never publishes, never served',
  'scripts/transfer-rehearsal.mjs': 'R8: operator rehearsal of the content transfer on a NEW local database it creates (refuses a non-local server); counts and hashes only, never served',
  'api/_services/guardianship.js': 'R12 B12: reads only Structure.nom of the minor\'s OWN appointments for her verified legal guardian (purpose RDV_READ; capability citizen.guardian_access, not openable); no content record is served',
  // maintenance scripts run by an operator, never served
  'scripts/cleanup-test-accounts.js': 'operator script', 'scripts/fix-source-urls.js': 'operator script', 'scripts/measure-phase10-baseline.js': 'operator script', 'scripts/recalculate-quality-scores.js': 'operator script',
  'scripts/seed-test-accounts.js': 'operator script', 'scripts/seed-test-pro-profiles.ts': 'operator script', 'scripts/test-db-development.cjs': 'operator script', 'scripts/test-db-production.cjs': 'operator script',
};

describe('D-5 read-path coverage ratchet', () => {
  const readers = [...walk('api'), ...walk('scripts')].filter((f) => READS.test(readFileSync(join(root, f), 'utf8')));
  it('every file that reads a content table is guarded or explicitly reviewed (a new reader fails until it is classified)', () => {
    const unclassified = readers.filter((f) => !GUARDED.includes(f) && !(f in REVIEWED_NOT_PUBLIC));
    expect(unclassified, 'unreviewed readers of Aide/Demarche/Structure/Dispositif').toEqual([]);
  });
  it('every guarded public path really uses the publication contract', () => {
    const missing = GUARDED.filter((f) => !/publicVisibility/.test(readFileSync(join(root, f), 'utf8')) && !/search-query|hybrid-search/.test(readFileSync(join(root, f), 'utf8')));
    expect(missing).toEqual([]);
    for (const f of GUARDED) expect(readers, f + ' is expected to read a content table').toContain(f);
  });
  it('no stale entries: every reviewed file still exists', () => {
    for (const f of Object.keys(REVIEWED_NOT_PUBLIC)) expect(statSync(join(root, f)).isFile(), f).toBe(true);
  });
  it('search-pro (citizen directory search) applies the structure contract before any user filter', () => {
    const s = readFileSync(join(root, 'api/_handlers/search-pro.js'), 'utf8');
    expect(s).toMatch(/const whereParts = \[visibleSql\('structure', \{ alias: 's' \}\)\];/);
  });
});
