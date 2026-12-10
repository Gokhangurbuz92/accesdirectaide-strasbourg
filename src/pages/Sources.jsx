import SEO from '@/components/SEO';
import PageHeader from '@/components/layout/PageHeader';
import { ShieldCheck, ExternalLink } from 'lucide-react';
import { useT } from '@/i18n';

/** G14: the upstream source of the calculation engine (AGPL-3.0, run unmodified) */
const ENGINE_SOURCE = 'https://github.com/openfisca/openfisca-france';
/** R6: the data·inclusion dataset and the licence it is published under (data.gouv.fr « lov2 », read 25/11/2026) */
const DATAINCLUSION_DATASET = 'https://www.data.gouv.fr/datasets/referentiel-de-loffre-dinsertion-sociale-et-professionnelle-data-inclusion';
const LICENCE_OUVERTE = 'https://www.data.gouv.fr/pages/legal/licences/etalab-2-0';
/** R13.2 (Q09 § 5B-f): the other reused data and contents, each named with its licence (checked 10/12/2026: FINESS « lov2 » on data.gouv.fr; the
 *  Strasbourg dataset « Licence Ouverte v2.0 (Etalab) » on opendata.strasbourg.eu; OpenStreetMap ODbL; the SIWIS voice CC BY 4.0, src/content/falc/falcAudio.js) */
const FINESS_DATASET = 'https://www.data.gouv.fr/datasets/finess-structures-1';
const STRASBOURG_DATASET = 'https://opendata.strasbourg.eu/explore/dataset/mediation_numerique_lieux/';
const OSM_COPYRIGHT = 'https://www.openstreetmap.org/copyright';
const CC_BY_4 = 'https://creativecommons.org/licenses/by/4.0/deed.fr';
/** R13.2 (Q09 § 5B-c): the notices of the third-party software shipped with the site (scripts/licence-inventory.mjs --notices) */
export const THIRD_PARTY_NOTICES = '/licences-tiers.txt';

// R35: the page was French-only (owner decision update §7: the six-language interface); the names of the official sites stay as they are written
export default function Sources() {
    const { t } = useT('about');
    const officialSources = [
        { name: "Service-Public.fr", url: "https://www.service-public.fr" },
        { name: "CAF.fr", url: "https://www.caf.fr" },
        { name: t('about:sourcespage.ameli', 'Ameli.fr (Assurance Maladie)'), url: "https://www.ameli.fr" },
        { name: "France Travail", url: "https://www.francetravail.fr" },
        { name: t('about:sourcespage.annuaire', "Annuaire de l'administration (adresses et horaires des services publics)"), url: "https://lannuaire.service-public.gouv.fr" },
        { name: t('about:sourcespage.entreprises', 'Annuaire des entreprises (associations et organismes)'), url: "https://annuaire-entreprises.data.gouv.fr" },
    ];

    return (
        <div className="min-h-screen bg-slate-50">
            <SEO
                title={t('about:sourcespage.seo_title', 'Nos sources')}
                description={t('about:sourcespage.seo_description', 'Liste des sources officielles que nous utilisons.')}
                path="/sources"
            />

            <PageHeader width="reading" title={t('about:sourcespage.title', 'Nos sources')} description={t('about:sourcespage.description', 'Les sites officiels d’où viennent les informations publiées sur AccesDirectAide.')} />
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

            <div className="bg-white p-8 rounded-lg shadow-sm border border-gray-100 mb-8">
                <div className="flex items-center gap-4 mb-6">
                    <ShieldCheck className="w-12 h-12 text-green-600" aria-hidden="true" />
                    <div>
                        <h2 className="text-xl font-bold text-gray-900">{t('about:sourcespage.principle.title', 'Principe de fiabilité')}</h2>
                        <p className="text-gray-600">{t('about:sourcespage.principle.text', "Nous utilisons uniquement des informations qui viennent de l'État ou d'organismes reconnus.")}</p>
                    </div>
                </div>

                <h3 className="font-bold text-lg mb-4">{t('about:sourcespage.used', 'Ce que nous utilisons :')}</h3>
                <ul className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
                    {officialSources.map((s, i) => (
                        <li key={i} className="flex items-center gap-2 bg-gray-50 p-3 rounded border">
                            <ExternalLink className="w-4 h-4 text-gray-400" aria-hidden="true" />
                            <a href={s.url} target="_blank" rel="noreferrer noopener" className="text-blue-700 hover:underline">
                                {s.name}
                            </a>
                        </li>
                    ))}
                </ul>

                <h3 className="font-bold text-lg mb-4 text-red-700">{t('about:sourcespage.refused', "Ce que nous REFUSONS d'utiliser :")}</h3>
                <ul className="list-disc ps-6 space-y-2 text-gray-700">
                    <li>{t('about:sourcespage.refused.forums', 'Les forums de discussion (avis personnels).')}</li>
                    <li>{t('about:sourcespage.refused.social', 'Les réseaux sociaux (sauf comptes certifiés officiels).')}</li>
                    <li>{t('about:sourcespage.refused.blogs', 'Les blogs sans auteur expert identifié.')}</li>
                    <li>{t('about:sourcespage.refused.rumours', 'Les rumeurs ou les « on-dit ».')}</li>
                </ul>
            </div>

            {/* R6: data·inclusion open data (Licence Ouverte 2.0 — the licence asks for the source and its date to be credited): the services other platforms list
                for a place, each attributed to its producer, never presented as checked by the State (api/_services/verification/datainclusion.js) */}
            <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-100 mb-8 text-sm text-gray-700" data-testid="sources-datainclusion">
                <h2 className="font-bold text-lg mb-2 text-gray-900">{t('about:sourcespage.datainclusion.title', 'Données ouvertes réutilisées : data·inclusion')}</h2>
                <p className="mb-2">
                    {t('about:sourcespage.datainclusion.text', "Les services que d'autres plateformes listent pour un lieu viennent du « Référentiel de l'offre d'insertion sociale et professionnelle — data·inclusion », publié chaque semaine par la Plateforme de l'inclusion sur data.gouv.fr. Chaque service indique qui le publie (par exemple France Travail, ou la structure elle-même sur DORA) et la date de l'export utilisé. Ces informations ne sont pas vérifiées par l'État : contactez le lieu avant de vous déplacer.")}
                </p>
                <p>
                    {t('about:sourcespage.datainclusion.licence', 'Licence : Licence Ouverte 2.0 (Etalab).')}{' '}
                    <a href={DATAINCLUSION_DATASET} target="_blank" rel="noreferrer noopener" className="text-blue-700 underline">{t('about:sourcespage.datainclusion.dataset', 'Le jeu de données sur data.gouv.fr')}</a>
                    {' · '}
                    <a href={LICENCE_OUVERTE} target="_blank" rel="noreferrer noopener" className="text-blue-700 underline">{t('about:sourcespage.datainclusion.licence_link', 'Le texte de la licence')}</a>
                </p>
            </div>

            {/* R13.2 (Q09 § 5B-f): every other source of data or content the site reuses, with its licence; the third-party software notices (§ 5B-c) */}
            <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-100 mb-8 text-sm text-gray-700" data-testid="sources-data-licences">
                <h2 className="font-bold text-lg mb-2 text-gray-900">{t('about:sourcespage.licences.title', 'Autres données et contenus réutilisés, et leurs licences')}</h2>
                <ul className="list-disc ps-6 space-y-2">
                    <li>{t('about:sourcespage.licences.finess', "FINESS (fichier national des établissements sanitaires et sociaux), publié par l'Agence du numérique en santé sur data.gouv.fr : sert à vérifier les établissements sociaux et médico-sociaux. Licence Ouverte 2.0.")}{' '}
                        <a href={FINESS_DATASET} target="_blank" rel="noreferrer noopener" className="text-blue-700 underline">{t('about:sourcespage.licences.dataset', 'Le jeu de données')}</a></li>
                    <li>{t('about:sourcespage.licences.strasbourg', 'Les lieux de la médiation numérique, publiés par la Ville et l’Eurométropole de Strasbourg sur opendata.strasbourg.eu. Licence Ouverte 2.0.')}{' '}
                        <a href={STRASBOURG_DATASET} target="_blank" rel="noreferrer noopener" className="text-blue-700 underline">{t('about:sourcespage.licences.dataset', 'Le jeu de données')}</a></li>
                    <li>{t('about:sourcespage.licences.osm', 'Fonds de carte de l’annuaire : © les contributeurs d’OpenStreetMap, données sous licence ODbL (Open Database License).')}{' '}
                        <a href={OSM_COPYRIGHT} target="_blank" rel="noreferrer noopener" className="text-blue-700 underline">{t('about:sourcespage.licences.osm_link', 'Droits d’auteur et licence d’OpenStreetMap')}</a></li>
                    <li>{t('about:sourcespage.licences.siwis', 'Version audio des pages simplifiées : voix de synthèse Piper « siwis », créée à partir de la base SIWIS (Université d’Édimbourg), licence CC BY 4.0.')}{' '}
                        <a href={CC_BY_4} target="_blank" rel="noreferrer noopener" className="text-blue-700 underline">{t('about:sourcespage.licences.cc_by_link', 'Le texte de la licence')}</a></li>
                    <li>{t('about:sourcespage.licences.lo_text', 'La Licence Ouverte 2.0 demande de citer la source et la date de sa dernière mise à jour.')}{' '}
                        <a href={LICENCE_OUVERTE} target="_blank" rel="noreferrer noopener" className="text-blue-700 underline">{t('about:sourcespage.datainclusion.licence_link', 'Le texte de la licence')}</a></li>
                    <li><a href={THIRD_PARTY_NOTICES} className="text-blue-700 underline" data-testid="sources-third-party-notices">{t('about:sourcespage.licences.software', 'Composants logiciels tiers et leurs licences')}</a>{' '}
                        {t('about:sourcespage.licences.software_hint', '(fichier texte)')}</li>
                </ul>
            </div>

            {/* G14: the engine of the indicative calculation is free software (AGPL-3.0), run unmodified on our own server — its source is linked here */}
            <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-100 mb-8 text-sm text-gray-700">
                <h2 className="font-bold text-lg mb-2 text-gray-900">{t('about:sourcespage.engine.title', 'Moteur du calcul indicatif')}</h2>
                <p>
                    {t('about:sourcespage.engine.text', 'Lorsque le calcul indicatif est disponible, il utilise OpenFisca-France, un logiciel libre publié sous licence AGPL-3.0, que nous faisons fonctionner sans modification sur notre propre serveur. Son code source :')}{' '}
                    <a href={ENGINE_SOURCE} target="_blank" rel="noreferrer noopener" className="text-blue-700 underline">{ENGINE_SOURCE.replace(/^https:\/\//, '')}</a>
                </p>
            </div>

            <div className="bg-blue-50 p-6 rounded-lg border-s-4 border-blue-600 text-sm">
                <strong>{t('about:sourcespage.important', 'Important :')}</strong>{' '}
                {t('about:sourcespage.notice', "Nous ne sommes pas l'administration. Nous travaillons dur pour ne pas faire d'erreur, mais vérifiez toujours auprès de l'organisme officiel pour votre dossier personnel. Chaque fiche vérifiée indique sa source officielle (« Consulter la source ») et la date de sa dernière vérification.")}
            </div>
            </div>
        </div>
    );
}
