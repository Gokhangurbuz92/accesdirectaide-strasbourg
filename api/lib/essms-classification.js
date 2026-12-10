// @ts-check
/**
 * R13 A01 (programme A4, R06–R08) — the FINESS category → ESSMS classification for the pro.case_management HDS decision (api/_utils/capabilities.js
 * `hdsDependsOnStructure`: HDS is waived only for a structure positively classified NOT_ESSMS).
 *
 * DATA, not a decision: an engineering classification aid, AI-drafted from official sources read on 2026-12-10 (CONTROL/master/completion/
 * R13_CLOSURE_2026-12-10/A4/ESSMS_FRAMEWORK.md and FINESS_CATEGORY_MAPPING.csv). Not legal advice: whether a site is an ESSMS follows from its
 * authorisation (CASF L313-1, L313-3). Sources:
 *   S1 CASF art. L312-1, LEGIARTI000054137518 (in force since 2026-05-28), read from the DILA LEGI open data (dump 2026-11-08 + daily deltas to 2026-12-09);
 *   S5 FINESS+ nomenclature TRE-R397 « Catégorie entité géographique exercice » (ANS),
 *      https://interop.esante.gouv.fr/terminologies/CodeSystem-tre-r397-categorie-entite-geographique-exercice.json;
 *   S6 data.gouv « FINESS – Structures » (dataset 69fb10fd3d405934d1077e01, Licence Ouverte 2.0).
 *
 * FAIL CLOSED: a structure counts as NOT_ESSMS only when its FINESS category is NOT_ESSMS here AND a named qualified reviewer confirmed that row
 * (ESSMS_REVIEW, D11 flow). No row is reviewed yet (10/12/2026), so every structure stays UNKNOWN for pro.case_management (HDS required: unchanged).
 * A_VERIFIER, a category absent from the table, or no FINESS category at all are UNKNOWN too (no FINESS record is not proof of a non-ESSMS).
 */
export const ESSMS_CLASSIFICATION_SOURCE = Object.freeze({
  readOn: '2026-12-10',
  framework: 'CONTROL/master/completion/R13_CLOSURE_2026-12-10/A4/ESSMS_FRAMEWORK.md',
  casf: 'CASF L312-1 LEGIARTI000054137518 (VIGUEUR depuis le 2026-05-28)',
  nomenclature: 'FINESS+ TRE-R397 (ANS)',
  status: 'AI_DRAFT_AWAITING_NAMED_REVIEWER',
});

/** FINESS category code → proposed class (ESSMS | NOT_ESSMS | A_VERIFIER), confidence, framework rule, CASF L312-1 item */
export const FINESS_CATEGORY_CLASS = Object.freeze({
  '101': Object.freeze({ label: "Centre Hospitalier Régional (C.H.R.)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '106': Object.freeze({ label: "Centre hospitalier, ex Hôpital local", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '109': Object.freeze({ label: "Etablissement de santé privé autorisé en SSR", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '114': Object.freeze({ label: "Hôpital des armées", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '115': Object.freeze({ label: "Etablissement de Soins du Service de Santé des Armées", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '122': Object.freeze({ label: "Etablissement Soins Obstétriques Chirurgico-Gynécologiques", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '124': Object.freeze({ label: "Centre de Santé", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '126': Object.freeze({ label: "Etablissement Thermal", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '127': Object.freeze({ label: "Hospitalisation à Domicile", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '128': Object.freeze({ label: "Etablissement de Soins Chirurgicaux", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '129': Object.freeze({ label: "Etablissement de Soins Médicaux", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '131': Object.freeze({ label: "Centre de Lutte Contre Cancer", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '132': Object.freeze({ label: "Etablissement de Transfusion Sanguine", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '141': Object.freeze({ label: "Centre de dialyse", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '142': Object.freeze({ label: "Dispensaire Antituberculeux", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '143': Object.freeze({ label: "Centre de Vaccination BCG", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '146': Object.freeze({ label: "Structure d'Alternative à la dialyse en centre", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '156': Object.freeze({ label: "Centre Médico-Psychologique (C.M.P.)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '161': Object.freeze({ label: "Maison de Santé pour Maladies Mentales", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '165': Object.freeze({ label: "Appartement de Coordination Thérapeutique (A.C.T.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 9°" }),
  '166': Object.freeze({ label: "Centre Parents-Enfants de moins de 3 ans", cls: 'ESSMS', confidence: 'medium', rule: 'R1', casf: "I 1°" }),
  '172': Object.freeze({ label: "Pouponnière à Caractère Social", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 1°" }),
  '175': Object.freeze({ label: "Foyer de l'Enfance", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 1°" }),
  '176': Object.freeze({ label: "Village d'Enfants", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 1°" }),
  '177': Object.freeze({ label: "Maison d'Enfants à Caractère Social", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 1°" }),
  '178': Object.freeze({ label: "Ctre.Accueil- Accomp.Réduc.Risq.Usag. Drogues (C.A.A.R.U.D.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 9°" }),
  '180': Object.freeze({ label: "Lits Halte Soins Santé (L.H.S.S.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 9°" }),
  '182': Object.freeze({ label: "Service d'Éducation Spéciale et de Soins à Domicile", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 2°" }),
  '183': Object.freeze({ label: "Institut Médico-Educatif (I.M.E.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 2°" }),
  '186': Object.freeze({ label: "Institut Thérapeutique Éducatif et Pédagogique (I.T.E.P.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 2°" }),
  '188': Object.freeze({ label: "Etablissement pour Enfants ou Adolescents Polyhandicapés", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 2°" }),
  '189': Object.freeze({ label: "Centre Médico-Psycho-Pédagogique (C.M.P.P.)", cls: 'ESSMS', confidence: 'medium', rule: 'R1', casf: "I 2°" }),
  '190': Object.freeze({ label: "Centre Action Médico-Sociale Précoce (C.A.M.S.P.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 3°" }),
  '192': Object.freeze({ label: "Institut d'éducation motrice", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 2°" }),
  '194': Object.freeze({ label: "Institut pour Déficients Visuels", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 2°" }),
  '195': Object.freeze({ label: "Institut pour Déficients Auditifs", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 2°" }),
  '196': Object.freeze({ label: "Institut d'Education Sensorielle Sourd-Aveugle", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 2°" }),
  '197': Object.freeze({ label: "Centre soins accompagnement prévention addictologie (CSAPA)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 9°" }),
  '198': Object.freeze({ label: "Établissement et Service de Préorientation", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 5° b)" }),
  '202': Object.freeze({ label: "Résidences autonomie", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 6°" }),
  '207': Object.freeze({ label: "Centre de Jour pour Personnes Agées", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 6°" }),
  '209': Object.freeze({ label: "Service autonomie aide et soins (SAAS)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 6° / I 7°" }),
  '213': Object.freeze({ label: "Lits d'Accueil Médicalisés (L.A.M.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 9°" }),
  '214': Object.freeze({ label: "Centre Hébergement & Réinsertion Sociale (C.H.R.S.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 8°" }),
  '216': Object.freeze({ label: "Résidence Hôtelière à Vocation Sociale (R.H.V.S)", cls: 'NOT_ESSMS', confidence: 'medium', rule: 'R3', casf: "— (CCH)" }),
  '219': Object.freeze({ label: "Autre Centre d'Accueil", cls: 'A_VERIFIER', confidence: 'low', rule: 'R6', casf: "I 8° ?" }),
  '221': Object.freeze({ label: "Bureau d'Aide Psychologique Universitaire (B.A.P.U.)", cls: 'A_VERIFIER', confidence: 'low', rule: 'R6', casf: "?" }),
  '223': Object.freeze({ label: "Protection Maternelle et Infantile (P.M.I.)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '224': Object.freeze({ label: "Etablissement de Consultation Pré et Post-natale", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '228': Object.freeze({ label: "Centre de Santé Sexuelle", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '230': Object.freeze({ label: "Etablissement Consultation Protection Infantile", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '231': Object.freeze({ label: "Espaces de vie affective, relationnelle et sexuelle (EVARS)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '236': Object.freeze({ label: "Service de placement familial", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 1°" }),
  '238': Object.freeze({ label: "Centre d'Accueil Familial Spécialisé", cls: 'ESSMS', confidence: 'medium', rule: 'R1', casf: "I 2°" }),
  '241': Object.freeze({ label: "Établissement de Placement", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 4°" }),
  '242': Object.freeze({ label: "Service d’Activité de Jour", cls: 'ESSMS', confidence: 'medium', rule: 'R1', casf: "I 4°" }),
  '246': Object.freeze({ label: "Etablissement et Service d'Aide par le Travail (E.S.A.T.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 5° a)" }),
  '247': Object.freeze({ label: "Entreprise adaptée", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R4', casf: "— (Code du travail)" }),
  '249': Object.freeze({ label: "Établissement et Service de Réadaptation Professionnelle", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 5° b)" }),
  '252': Object.freeze({ label: "Foyer Hébergement Adultes Handicapés", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 7°" }),
  '253': Object.freeze({ label: "Foyer d'Accueil Polyvalent pour Adultes Handicapés", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 7°" }),
  '255': Object.freeze({ label: "Maison d'Accueil Spécialisée (M.A.S.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 7°" }),
  '256': Object.freeze({ label: "Foyer Travailleurs Migrants non transformé en Résidence Soc.", cls: 'NOT_ESSMS', confidence: 'medium', rule: 'R3', casf: "— (CCH)" }),
  '257': Object.freeze({ label: "Foyers de jeunes travailleurs", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 10°" }),
  '258': Object.freeze({ label: "Maisons Relais - Pensions de Famille", cls: 'NOT_ESSMS', confidence: 'medium', rule: 'R3', casf: "— (CCH)" }),
  '259': Object.freeze({ label: "Autres résidences sociales", cls: 'NOT_ESSMS', confidence: 'medium', rule: 'R3', casf: "— (CCH)" }),
  '266': Object.freeze({ label: "Dispensaire Antivénérien", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '267': Object.freeze({ label: "Dispensaire Antihansénien", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '268': Object.freeze({ label: "Centre Médico-Scolaire", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '269': Object.freeze({ label: "Centre de Médecine Universitaire", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '270': Object.freeze({ label: "Centre de Médecine Sportive", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '271': Object.freeze({ label: "Maison d'accueil Hospitalière", cls: 'A_VERIFIER', confidence: 'low', rule: 'R6', casf: "?" }),
  '286': Object.freeze({ label: "Service de prévention spécialisée", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 1°" }),
  '292': Object.freeze({ label: "Centre Hospitalier Spécialisé lutte Maladies Mentales", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '294': Object.freeze({ label: "Centre de Consultations Cancer", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '295': Object.freeze({ label: "Service AEMO et AED", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 1° / I 4°" }),
  '300': Object.freeze({ label: "Ecoles Formant aux Professions Sanitaires", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '330': Object.freeze({ label: "Ecoles Formant aux Professions Sociales", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '340': Object.freeze({ label: "Service mandataire judiciaire à la protection des majeurs", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 14°" }),
  '341': Object.freeze({ label: "Service dédié mesures d'accompagnement social personnalisé", cls: 'A_VERIFIER', confidence: 'low', rule: 'R6', casf: "?" }),
  '342': Object.freeze({ label: "Service d'information et de soutien aux tuteurs familiaux", cls: 'A_VERIFIER', confidence: 'low', rule: 'R6', casf: "?" }),
  '344': Object.freeze({ label: "Service délégué aux prestations familiales", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 15°" }),
  '347': Object.freeze({ label: "Centre d'Examens de Santé", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '354': Object.freeze({ label: "Service de Soins Infirmiers A Domicile (S.S.I.A.D)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 6° / I 7°" }),
  '355': Object.freeze({ label: "Centre Hospitalier (C.H.)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '362': Object.freeze({ label: "Etablissement de Soins Longue Durée", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '365': Object.freeze({ label: "Etablissement de Soins Pluridisciplinaire", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '366': Object.freeze({ label: "Atelier Thérapeutique", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '370': Object.freeze({ label: "Etablissement Expérimental pour personnes handicapées", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 12°" }),
  '374': Object.freeze({ label: "Ecole Nationale Santé Publique (E.N.S.P.)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '377': Object.freeze({ label: "Etablissement Expérimental pour Enfance Handicapée", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 12°" }),
  '378': Object.freeze({ label: "Etablissement Expérimental Enfance Protégée", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 12°" }),
  '379': Object.freeze({ label: "Etablissement Expérimental pour Adultes Handicapés", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 12°" }),
  '380': Object.freeze({ label: "Etablissement Expérimental Autres Adultes", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 12°" }),
  '381': Object.freeze({ label: "Etablissement Expérimental pour Personnes Agées", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 12°" }),
  '382': Object.freeze({ label: "Foyer de Vie pour Adultes Handicapés", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 7°" }),
  '390': Object.freeze({ label: "Etablissement d'Accueil Temporaire d'Enfants Handicapés", cls: 'ESSMS', confidence: 'medium', rule: 'R1', casf: "I 2°" }),
  '395': Object.freeze({ label: "Etablissement d'Accueil Temporaire pour Adultes Handicapés", cls: 'ESSMS', confidence: 'medium', rule: 'R1', casf: "I 7°" }),
  '396': Object.freeze({ label: "Foyer Hébergement Enfants et Adolescents Handicapés", cls: 'ESSMS', confidence: 'medium', rule: 'R1', casf: "I 2°" }),
  '402': Object.freeze({ label: "Jardin d'Enfants Spécialisé", cls: 'ESSMS', confidence: 'medium', rule: 'R1', casf: "I 2°" }),
  '411': Object.freeze({ label: "Services accompagnement TDC et ADB", cls: 'A_VERIFIER', confidence: 'low', rule: 'R6', casf: "I 1°" }),
  '412': Object.freeze({ label: "Appartement Thérapeutique", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '415': Object.freeze({ label: "Service Médico-Psychologique Régional (S.M.P.R.)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '422': Object.freeze({ label: "Traitements Spécialisés à Domicile", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '425': Object.freeze({ label: "Centre d'Accueil Thérapeutique à temps partiel (C.A.T.T.P.)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '426': Object.freeze({ label: "Syndicat Inter Hospitalier (S.I.H.)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '430': Object.freeze({ label: "Centre Postcure Malades Mentaux", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '433': Object.freeze({ label: "Etablissement Sanitaire des Prisons", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '436': Object.freeze({ label: "Ecoles Formant aux Professions Sanitaires et Sociales", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '437': Object.freeze({ label: "Foyer d'Accueil Médicalisé pour Adultes Handicapés (F.A.M.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 7°" }),
  '438': Object.freeze({ label: "Centre de Médecine collective", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '440': Object.freeze({ label: "Service d’Investigation Educative", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 4°" }),
  '441': Object.freeze({ label: "Service d’Intervention Educative en Milieu Ouvert", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 4°" }),
  '442': Object.freeze({ label: "Centre Provisoire Hébergement (C.P.H.)", cls: 'ESSMS', confidence: 'medium', rule: 'R1', casf: "I 8°" }),
  '443': Object.freeze({ label: "Centre Accueil Demandeurs Asile (C.A.D.A.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 13°" }),
  '444': Object.freeze({ label: "Centre Crise Accueil Permanent", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '445': Object.freeze({ label: "Service d'accompagnement médico-social adultes handicapés", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 7°" }),
  '446': Object.freeze({ label: "Service d'Accompagnement à la Vie Sociale (S.A.V.S.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 7°" }),
  '448': Object.freeze({ label: "Etab.Acc.Médicalisé en tout ou partie personnes handicapées", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 7°" }),
  '449': Object.freeze({ label: "Etab.Accueil Non Médicalisé pour personnes handicapées", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 7°" }),
  '460': Object.freeze({ label: "Service autonomie aide (SAA)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 6° / I 7°" }),
  '461': Object.freeze({ label: "Centres de Ressources S.A.I. (Sans Aucune Indication)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 11°" }),
  '462': Object.freeze({ label: "Lieux de Vie et d’Accueil", cls: 'A_VERIFIER', confidence: 'medium', rule: 'R7', casf: "III" }),
  '463': Object.freeze({ label: "Centres Locaux Information Coordination P.A.(C.L.I.C.)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 11°" }),
  '464': Object.freeze({ label: "Unités Evaluation Réentraînement et d'Orient. Soc. et Pro.", cls: 'ESSMS', confidence: 'medium', rule: 'R1', casf: "I 5° b) / I 7°" }),
  '500': Object.freeze({ label: "Etablissement d'hébergement pour personnes âgées dépendantes", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 6°" }),
  '501': Object.freeze({ label: "EHPA percevant des crédits d'assurance maladie", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 6°" }),
  '502': Object.freeze({ label: "EHPA ne percevant pas des crédits d'assurance maladie", cls: 'ESSMS', confidence: 'medium', rule: 'R1', casf: "I 6°" }),
  '603': Object.freeze({ label: "Maison de santé (L.6223-3)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '604': Object.freeze({ label: "Communauté Professionnelle Territoriale de Santé (CPTS)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '606': Object.freeze({ label: "Dispositif d'appui à la coordination (DAC)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '607': Object.freeze({ label: "Groupement Régional d'Appui au Développement de la e-Santé (GRADeS)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '608': Object.freeze({ label: "Equipe mobile médico-sociale précarité (EMMSP)", cls: 'ESSMS', confidence: 'medium', rule: 'R1', casf: "I 9° ?" }),
  '609': Object.freeze({ label: "Maison Départementale pour Personnes Handicapées (MDPH)", cls: 'NOT_ESSMS', confidence: 'medium', rule: 'R5', casf: "— (L146-4 GIP)" }),
  '610': Object.freeze({ label: "Laboratoire d'Analyses", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '611': Object.freeze({ label: "Laboratoire de Biologie Médicale", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '612': Object.freeze({ label: "Autre Laboratoire de Biologie Médicale sans FSE", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '614': Object.freeze({ label: "Dispositif Spécifique Régional du Cancer (DSRC)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '616': Object.freeze({ label: "Services de Prévention et de Santé au Travail (SPST)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '617': Object.freeze({ label: "Lieu de soins non programmés", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '618': Object.freeze({ label: "Autre structure de soins non programmés (SNP)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '620': Object.freeze({ label: "Pharmacie d'Officine", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '624': Object.freeze({ label: "Laboratoire pharmaceutique préparant délivrant allergènes", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '627': Object.freeze({ label: "Propharmacie", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '628': Object.freeze({ label: "Pharmacie Minière", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '629': Object.freeze({ label: "Pharmacie Mutualiste", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '630': Object.freeze({ label: "Installation autonome de chirurgie esthétique", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '631': Object.freeze({ label: "Maisons de naissance", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '632': Object.freeze({ label: "Structure Dispensatrice à domicile d'Oxygène à usage médical", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '633': Object.freeze({ label: "Structure Expérimentale en Santé", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '636': Object.freeze({ label: "Centre de soins et de prévention", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '637': Object.freeze({ label: "Centre de Lutte Antituberculeuse (CLAT)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '638': Object.freeze({ label: "Centre gratuit d'information de dépistage et de diagnostic (CeGIDD)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '639': Object.freeze({ label: "Sociétés de téléconsultation (STLC)", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '640': Object.freeze({ label: "Service d'aide et d'accompagnement à domicile aux familles (SAADF)", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 16°" }),
  '641': Object.freeze({ label: "Antenne de Pharmacie d'officine", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '642': Object.freeze({ label: "Services départementaux d'incendie et de secours", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '643': Object.freeze({ label: "Serv. d'éval de la minorité de l'isolement pour les pers. se déclarant mineures", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 17°" }),
  '644': Object.freeze({ label: "Etab. de mise à l'abri pour les pers. se déclarant mineures non accompagnées", cls: 'ESSMS', confidence: 'high', rule: 'R1', casf: "I 1°" }),
  '645': Object.freeze({ label: "Centre de Vaccination", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '646': Object.freeze({ label: "Centre de Vaccination Internationale", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '647': Object.freeze({ label: "Equipe de Soins Spécialisés", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '648': Object.freeze({ label: "Structure qui contribue au Service d'Accès aux Soins", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '649': Object.freeze({ label: "Centre de santé et de médiation en santé sexuelle", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '650': Object.freeze({ label: "Dispositifs Spécifiques Régionaux en périnatalité", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '695': Object.freeze({ label: "Groupement de coopération sanitaire de moyens - Exploitant", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '696': Object.freeze({ label: "Groupement de coopération sanitaire de moyens", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '697': Object.freeze({ label: "Groupement de coopération sanitaire - Etablissement de santé", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '698': Object.freeze({ label: "Autre Etablissement Loi Hospitalière", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '699': Object.freeze({ label: "Entité Ayant Autorisation", cls: 'NOT_ESSMS', confidence: 'high', rule: 'R2', casf: "— (CSP / enseignement)" }),
  '700': Object.freeze({ label: "Maison sport-santé", cls: 'NOT_ESSMS', confidence: 'medium', rule: 'R5', casf: "—" }),
  '701': Object.freeze({ label: "Maison des adolescents (MDA)", cls: 'NOT_ESSMS', confidence: 'medium', rule: 'R5', casf: "—" }),
  '702': Object.freeze({ label: "Point Accueil Ecoute Jeunes (PAEJ)", cls: 'NOT_ESSMS', confidence: 'medium', rule: 'R5', casf: "—" }),
  '703': Object.freeze({ label: "Espace Santé Jeunes (ESJ)", cls: 'NOT_ESSMS', confidence: 'medium', rule: 'R5', casf: "—" }),
  '704': Object.freeze({ label: "Autre service territorial", cls: 'A_VERIFIER', confidence: 'low', rule: 'R6', casf: "—" }),
  '705': Object.freeze({ label: "Groupe d’Entraide Mutuelle (GEM)", cls: 'NOT_ESSMS', confidence: 'medium', rule: 'R5', casf: "— (L114-1-1)" }),
});

/**
 * Reviews recorded by a named qualified reviewer (social-sector jurist, D11 flow): code → { cls, reviewedOn, reviewRef }. The reviewer's name stays in
 * the owner's register, never in the code. EMPTY: no review exists yet (10/12/2026).
 * @type {Readonly<Record<string, { cls: string, reviewedOn: string, reviewRef: string }>>}
 */
export const ESSMS_REVIEW = Object.freeze({});

/**
 * The category of a structure for pro.case_management (capabilityState opts.structureCategory).
 * @param {{ categorie_finess?: string | null, type_finess?: string | null } | null | undefined} s
 * @param {Readonly<Record<string, { cls: string, reviewedOn: string, reviewRef: string }>>} [reviews]
 * @returns {{ structureCategory: 'ESSMS' | 'NOT_ESSMS' | 'UNKNOWN', reason: string }}
 */
export function caseManagementStructureCategory(s, reviews = ESSMS_REVIEW) {
  const code = String(s?.categorie_finess ?? s?.type_finess ?? '').trim();
  if (!code) return { structureCategory: 'UNKNOWN', reason: 'NO_FINESS_CATEGORY' };
  /** @type {any} */
  const table = FINESS_CATEGORY_CLASS;
  const row = Object.prototype.hasOwnProperty.call(table, code) ? table[code] : null;
  if (!row) return { structureCategory: 'UNKNOWN', reason: 'CATEGORY_NOT_IN_TABLE' };
  if (row.cls === 'ESSMS') return { structureCategory: 'ESSMS', reason: 'PROPOSED_ESSMS' };
  if (row.cls !== 'NOT_ESSMS') return { structureCategory: 'UNKNOWN', reason: 'A_VERIFIER' };
  const review = Object.prototype.hasOwnProperty.call(reviews, code) ? reviews[code] : null;
  if (!review || review.cls !== 'NOT_ESSMS' || !review.reviewedOn || !review.reviewRef) return { structureCategory: 'UNKNOWN', reason: 'NOT_REVIEWED' };
  return { structureCategory: 'NOT_ESSMS', reason: 'REVIEWED_NOT_ESSMS' };
}
