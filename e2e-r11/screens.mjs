/**
 * R11 UX / accessibility review — the screens visited (seven surfaces), each with the role whose session opens it. Parameters come from the synthetic
 * seed (scripts/lab/r11-ux-seed.mjs --out → R11UX_SEED: caseId, versionId). `shot` marks the D3 §37.3 screenshot set (desktop 1440 + mobile 390); `own` keeps
 * the synthetic professional whose caseload the seed created (the other professional screens rotate over the pilot's members); `r11` adds the degraded pass.
 */
/** @param {{ caseId?: string, versionId?: string }} seed */
export function screens(seed) {
  const caseId = seed.caseId || 'r11ux-inconnu'; const versionId = seed.versionId || 'r11ux-inconnu';
  return [
    // public discovery
    { id: 'public-home', surface: 'public', role: 'anonymous', path: '/', shot: 'public-discovery-home' },
    { id: 'public-par-ou-commencer', surface: 'public', role: 'anonymous', path: '/par-ou-commencer', shot: 'public-discovery-par-ou-commencer', r11: true },
    { id: 'public-structures', surface: 'public', role: 'anonymous', path: '/structures' },
    { id: 'public-structures-comparer', surface: 'public', role: 'anonymous', path: '/structures/comparer?ids=r47q-str-0004,r47q-str-0008', shot: 'public-structures-comparer', r11: true },
    { id: 'public-structure-detail', surface: 'public', role: 'anonymous', path: '/structures/r47q-structure-4', r11: true },
    { id: 'public-aides', surface: 'public', role: 'anonymous', path: '/aides' },
    { id: 'public-droits', surface: 'public', role: 'anonymous', path: '/droits' },
    { id: 'public-contradictions', surface: 'public', role: 'anonymous', path: '/registre-des-contradictions', r11: true,
      expect4xx: /^404 GET \/api\/public\/contradictions$/ },   // closed unless the owner opens it: the page says « pas encore ouvert »
    { id: 'public-observatoire', surface: 'public', role: 'anonymous', path: '/observatoire', shot: 'observatory' },
    { id: 'public-accessibilite', surface: 'public', role: 'anonymous', path: '/accessibilite', shot: 'accessibility-statement' },
    { id: 'public-booking', surface: 'public', role: 'citizen', path: '/rdv/cdgg-conseil/booking', shot: 'booking' },
    // Mon Espace (citizen)
    { id: 'citizen-dashboard', surface: 'citizen', role: 'citizen', path: '/compte', shot: 'citizen-dashboard', r11: true },
    { id: 'citizen-rendez-vous', surface: 'citizen', role: 'citizen', path: '/compte/rendez-vous', shot: 'citizen-appointment-management', r11: true },
    { id: 'citizen-accompagnements', surface: 'citizen', role: 'citizen', path: '/compte/accompagnements', r11: true },
    { id: 'citizen-documents', surface: 'citizen', role: 'citizen', path: '/compte/documents-accompagnement', shot: 'report-sharing-citizen-ack', r11: true },
    { id: 'citizen-proches', surface: 'citizen', role: 'citizen', path: '/compte/proches', r11: true },
    { id: 'citizen-code-passage', surface: 'citizen', role: 'citizen', path: '/compte/code-passage', r11: true },
    { id: 'citizen-parcours', surface: 'citizen', role: 'citizen', path: '/compte/parcours', shot: 'action-plan', r11: true },
    { id: 'citizen-orientations', surface: 'citizen', role: 'citizen', path: '/compte/orientations' },
    // Pro console
    { id: 'pro-dashboard', surface: 'pro', role: 'pro', own: true, path: '/pro/dashboard', shot: 'pro-dashboard-bureau-du-jour', r11: true },
    { id: 'pro-dossiers', surface: 'pro', role: 'pro', own: true, path: '/pro/dossiers', shot: 'case-list', r11: true },
    { id: 'pro-case-detail', surface: 'pro', role: 'pro', own: true, path: `/pro/dossiers/${caseId}`, shot: 'accompaniment-detail', r11: true, tabs: true },
    { id: 'pro-taches', surface: 'pro', role: 'pro', own: true, path: '/pro/taches', r11: true },
    { id: 'pro-documents', surface: 'pro', role: 'pro', own: true, path: '/pro/dossiers/documents', shot: 'report-generation', r11: true },
    { id: 'pro-document-print', surface: 'pro', role: 'pro', own: true, path: `/pro/dossiers/documents/${versionId}/imprimer`, r11: true },
    { id: 'pro-trames', surface: 'pro', role: 'structureAdmin', path: '/pro/dossiers/trames', r11: true },
    { id: 'pro-agenda', surface: 'pro', role: 'structureAdmin', path: '/pro/rdv/agenda', shot: 'allocation-decisions', r11: true },
    { id: 'pro-rdv-services', surface: 'pro', role: 'structureAdmin', path: '/pro/rdv/services', shot: 'waiting-list-allocation-settings', r11: true },
    { id: 'pro-appointment-detail', surface: 'pro', role: 'pro', own: true, path: '/pro/appointments/r11ux-appt-f1', r11: true },
    { id: 'pro-pilotage', surface: 'pro', role: 'structureAdmin', path: '/pro/pilotage', shot: 'organisation-dashboard', r11: true },
    { id: 'pro-organisation', surface: 'pro', role: 'structureAdmin', path: '/pro/organisation', shot: 'organisation-configuration', r11: true },
    { id: 'pro-espace-de-travail', surface: 'pro', role: 'pro', path: '/pro/espace-de-travail', r11: true },
    { id: 'pro-accueil', surface: 'pro', role: 'pro', path: '/pro/accueil', r11: true },
    { id: 'pro-actions-collectives', surface: 'pro', role: 'structureAdmin', path: '/pro/actions-collectives', r11: true },
    { id: 'pro-reunions', surface: 'pro', role: 'pro', path: '/pro/reunions', r11: true },
    { id: 'pro-ressources', surface: 'pro', role: 'pro', path: '/pro/ressources', r11: true },
    { id: 'pro-annuaire', surface: 'pro', role: 'pro', path: '/pro/annuaire', r11: true },
    { id: 'pro-orientations', surface: 'pro', role: 'pro', path: '/pro/orientations', shot: 'referral-coordination' },
    // administration / operations
    { id: 'admin-dashboard', surface: 'admin', role: 'admin', path: '/admin/dashboard', shot: 'admin' },
    { id: 'admin-observability', surface: 'admin', role: 'admin', path: '/admin/observability', shot: 'operations', r11: true },
    { id: 'admin-support', surface: 'admin', role: 'admin', path: '/admin/support', r11: true },
    { id: 'admin-sources', surface: 'admin', role: 'admin', path: '/admin/sources', shot: 'quality-source', r11: true },
    { id: 'admin-parametres', surface: 'admin', role: 'admin', path: '/admin/parametres', r11: true, noDegraded: true },   // the default tab (profile) reads nothing; the R11 recovery-code card (Security tab): unit test AUD-306
    // institution
    { id: 'institution', surface: 'institution', role: 'institution', path: '/institution' },
  ];
}
