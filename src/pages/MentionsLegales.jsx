import { Trans } from 'react-i18next';
import SEO from '@/components/SEO';
import PageHeader from '@/components/layout/PageHeader';
import LegalTranslationNotice from '@/components/legal/LegalTranslationNotice';
import { Building2, Server, FileText, AlertTriangle, ExternalLink, Mail } from 'lucide-react';
import { Card, CardContent } from "@/components/ui/card";
import { LEGAL_DOCS_VERSION, LEGAL_DOCS_LABEL, LEGAL_PLACEHOLDERS } from '@/config/legal-documents';
import brand from '@/lib/brand-config';
import { errorTrackingActive, frontendEnv } from "@/config/env";
import { accountsOpened, documentsOpened } from '@/lib/publicBeta';
import { currentPublisherConfig, HOST } from '@/config/legal-publisher';
import { LEGAL_NOTICE_VARIANT_DOCUMENT as LATEST_VARIANT, currentDraftContext, draftFor, draftVisibility } from '@/config/legal-drafts';
import LegalDraftBanner from '@/components/legal/LegalDraftBanner';
import i18n, { useLanguage, useT } from '@/i18n';
import { contactFormOpen } from '@/lib/contactEmail';

// Draft text aligned on STRASBOURG_FULL_PRODUCT_PLAN/LEGAL_FR/01_MENTIONS_LEGALES.md — status: LEGAL_DOCS_VERSION.status.
// The "[À COMPLÉTER : …]" placeholders are intentional and must be filled by the owner before any public launch.
// R32: translated (namespace « legal »); the French text stays the legal reference. Values of the configuration (publisher identity, host address,
// project status, version label) are shown as written and marked as French when the interface is in another language.
// R45 integ: the service name and contact address of the variant block (proper nouns, not translated; same text as the block in force)
const SERVICE_NAME = 'AccesDirectAide (accesdirectaide.fr)';
const CONTACT_EMAIL = 'contact@accesdirectaide.fr';

export default function MentionsLegales() {
  const { t } = useT('legal');
  const { isSource } = useLanguage();
  const fr = isSource ? {} : { lang: 'fr', dir: 'ltr' };
  const intro = t('legal:mentions.intro', "Qui édite AccesDirectAide, qui l'héberge, d'où viennent les informations.");
  const dbLabel = t('legal:mentions.host.dbLabel', 'Base de données :');
  // R5-S1: Sentry EU, errors only — named when this build sends errors (errorTrackingActive)
  const errorsActive = t('legal:mentions.host.errorsActive', "Functional Software, Inc. (Sentry), San Francisco, États-Unis — données d'erreurs stockées dans l'Union européenne (Francfort, Allemagne) ; erreurs techniques du site et des serveurs seulement, sans traces de performance ni enregistrement des sessions.");
  const filesLabel = t('legal:mentions.host.filesLabel', 'Stockage des fichiers (Coffre, pièces jointes) :');
  const rateLabel = t('legal:mentions.host.rateLabel', 'Limitation de débit (sécurité) :');
  const errorsLabel = t('legal:mentions.host.errorsLabel', 'Journal des erreurs techniques :');
  const toComplete = t('legal:mentions.host.toComplete', '[À COMPLÉTER : prestataire retenu, adresse et téléphone]');
  const planned = t('legal:mentions.host.planned', 'prévu.');
  // R11-W7 (live audit 01/12/2026): the file line said « non utilisé » while Mon Coffre was open. With the documents surface open, a deployed server serves
  // the vault, the shared dossiers and the conversation attachments only through the certified HDS service (api/_utils/capabilities.js, hds-gateway.js):
  // the line then names that host, in the words of the approved notice (legal-drafts.js LEGAL_DRAFTS_R4_SCALINGO). The notice gives no address for it: in
  // the beta block it is named like Mailjet and Microsoft (no address); the pre-launch block keeps its « [À COMPLÉTER] » placeholder after the name.
  const filesOpen = documentsOpened(frontendEnv.flags.publicBeta);
  const filesHds = <span data-testid="host-files-hds">{t('legal:mentions.host.filesHds', "Scalingo SAS (France) — hébergement de Mon Coffre, des dossiers partagés et des pièces jointes des conversations, lorsque ces fonctions sont ouvertes, dans un service séparé, en France (région osc-fr1), sous son certificat d'hébergeur de données de santé n° 38436 ; il ne conserve que des données chiffrées qu'il ne peut pas lire.")}</span>;
  // R45 (ENG-LR-4): A-I / A-II variant of the publisher block. UNSET (Production today) = the block below, unchanged. The variant text is a draft:
  // it renders only when approved (VITE_LEGAL_DOCS_APPROVED_VERSION) or in LAB preview, otherwise the page keeps the current block (fail-closed).
  const publisher = currentPublisherConfig();
  const draftCtx = currentDraftContext();
  const LEGAL_NOTICE_VARIANT_DOCUMENT = draftFor(LATEST_VARIANT.id, draftCtx) || LATEST_VARIANT;   // v7: the newest approved version (v6 or v7)
  const variantState = draftVisibility(LEGAL_NOTICE_VARIANT_DOCUMENT, draftCtx);
  const mode = variantState === 'HIDDEN' ? 'UNSET' : publisher.mode;
  const privacyLink = <a key="privacy" href="/politique-confidentialite" className="text-blue-600 underline underline-offset-2 hover:text-blue-800">politique de confidentialité</a>;
  return (
    <div className="min-h-screen bg-slate-50 pb-20">
      <SEO
        title={t('legal:mentions.title', 'Mentions légales')}
        description={t('legal:mentions.seo.description', 'Informations légales : éditeur, hébergement, responsabilités et contact du site AccesDirectAide.')}
        path="/mentions-legales"
      />

      {/* Hero Section — French keeps its written heading (read by e2e/legal-pages.spec.js and the source guard); the other languages show its translation */}
      {isSource
        ? <PageHeader width="reading" title={<>Mentions légales</>} description={intro} />
        : <PageHeader width="reading" title={t('legal:mentions.title', 'Mentions légales')} description={intro} />}

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <LegalTranslationNotice />
        <Card className="border-slate-200 shadow-md">
          <CardContent className="p-6 md:p-10 space-y-12">

            <section className="space-y-4">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                <div className="p-2 bg-blue-50 rounded-lg">
                  <Building2 className="w-5 h-5 text-blue-600" />
                </div>
                <h2 className="text-xl md:text-2xl font-bold text-slate-900">{t('legal:mentions.publisher.title', '1. Éditeur du site')}</h2>
              </div>
              {mode === 'UNSET' ? (
                <div className="space-y-3 text-slate-700 leading-relaxed px-2">
                  <p><strong>{t('legal:mentions.publisher.serviceLabel', 'Nom du service :')}</strong> AccesDirectAide (accesdirectaide.fr)</p>
                  <p><strong>{t('legal:mentions.publisher.natureLabel', 'Nature du service :')}</strong> {t('legal:mentions.publisher.nature', "Service gratuit d'information sur les droits sociaux et d'aide à l'orientation. Ce n'est pas un site de l'administration. Il n'est pas édité par l'État, une collectivité, la CAF ou un autre organisme payeur.")}</p>
                  <p><strong>{t('legal:mentions.publisher.publisherLabel', 'Éditeur :')}</strong> <em {...fr}>{LEGAL_PLACEHOLDERS.publisherIdentity}</em></p>
                  {/* R42-A01 (04/11/2026): the project status, which is NOT the publisher identification — no association has been created; the publisher is the natural-person project carrier */}
                  <p data-testid="legal-project-status"><strong>{t('legal:mentions.publisher.statusLabel', 'État du projet :')}</strong> <span {...fr}>{brand.legal.projectStatement}</span> {t('legal:mentions.publisher.statusNote', "Aucune association n'a été créée à ce jour : le site est édité par une personne physique, porteuse du projet AccesDirectAide. L'association envisagée n'existe pas encore ; si elle est créée puis inscrite au registre des associations du tribunal judiciaire de Strasbourg, ces mentions seront mises à jour.")}</p>
                  <p><strong>{t('legal:mentions.publisher.emailLabel', 'Adresse électronique :')}</strong> contact@accesdirectaide.fr</p>
                  <p><strong>{t('legal:mentions.publisher.directorLabel', 'Directeur ou directrice de la publication :')}</strong> <em {...fr}>{LEGAL_PLACEHOLDERS.publicationDirector}</em></p>
                  <p><strong>{t('legal:mentions.publisher.territoryLabel', 'Territoire :')}</strong> {t('legal:mentions.publisher.territory', 'Centré sur Strasbourg et le Bas-Rhin.')}</p>
                </div>
              ) : (
                <div className="space-y-3 text-slate-700 leading-relaxed px-2" data-testid="legal-publisher-variant" data-publisher-mode={mode}>
                  {variantState === 'PREVIEW' && <LegalDraftBanner version={`${LEGAL_NOTICE_VARIANT_DOCUMENT.id}@${LEGAL_NOTICE_VARIANT_DOCUMENT.version}`} />}
                  <p><strong>{t('legal:mentions.publisher.serviceLabel', 'Nom du service :')}</strong> {SERVICE_NAME}</p>
                  <p><strong>{t('legal:mentions.publisher.natureLabel', 'Nature du service :')}</strong> {t('legal:mentions.publisher.nature', "Service gratuit d'information sur les droits sociaux et d'aide à l'orientation. Ce n'est pas un site de l'administration. Il n'est pas édité par l'État, une collectivité, la CAF ou un autre organisme payeur.")}</p>
                  {mode === 'A_II' ? (
                    <>
                      <p><strong>{t('legal:mentions.publisher.publisherLabel', 'Éditeur :')}</strong> {t('legal:mentions.a2.publisher', "AccesDirectAide est édité à titre non professionnel, gratuitement et sans but lucratif, par une personne physique. Aucune association n'a été créée à ce jour.")}</p>
                      <p data-testid="legal-a2-anonymity">{t('legal:mentions.a2.anonymity', "Conformément à l'article 1-1, II de la loi n° 2004-575 du 21 juin 2004 pour la confiance dans l'économie numérique, l'éditeur, personne physique agissant à titre non professionnel, ne rend pas publics son domicile ni son numéro de téléphone. Il a communiqué l'ensemble de ses éléments d'identification à l'hébergeur indiqué ci-dessous, tenu au secret professionnel sauf à l'égard de l'autorité judiciaire. Pour toute demande, y compris un droit de réponse, écrivez à l'adresse de contact de la publication.")}</p>
                      <p data-testid="legal-publication-contact"><strong>{t('legal:mentions.a2.contactLabel', 'Contact de la publication :')}</strong> {publisher.publicationContact
                        ? <span {...fr}>{publisher.publicationContact}</span>
                        : <em>{t('legal:mentions.a2.contactPending', 'en cours de désignation')}</em>}</p>
                    </>
                  ) : (
                    <>
                      <p><strong>{t('legal:mentions.publisher.publisherLabel', 'Éditeur :')}</strong> {t('legal:mentions.a1.publisher', "AccesDirectAide est édité par une personne physique, à titre personnel, gratuitement et sans but lucratif. Aucune association n'a été créée à ce jour.")}</p>
                      <p><strong>{t('legal:mentions.a1.nameLabel', 'Nom et prénoms :')}</strong> <span {...fr}>{LEGAL_PLACEHOLDERS.publisherIdentity}</span></p>
                      <p data-testid="legal-a1-domicile"><strong>{t('legal:mentions.a1.domicileLabel', 'Domicile :')}</strong> <span {...fr}>{publisher.identification ? publisher.identification.domicile : t('legal:mentions.a1.missing', '[À COMPLÉTER : variable de build manquante]')}</span></p>
                      <p><strong>{t('legal:mentions.a1.phoneLabel', 'Téléphone :')}</strong> <span {...fr}>{publisher.identification ? publisher.identification.phone : t('legal:mentions.a1.missing', '[À COMPLÉTER : variable de build manquante]')}</span></p>
                      <p><strong>{t('legal:mentions.publisher.emailLabel', 'Adresse électronique :')}</strong> {CONTACT_EMAIL}</p>
                      <p><strong>{t('legal:mentions.publisher.directorLabel', 'Directeur ou directrice de la publication :')}</strong> <em {...fr}>{LEGAL_PLACEHOLDERS.publicationDirector}</em> — {t('legal:mentions.a1.directorNote', "lorsque le service est fourni par une personne physique, le directeur de la publication est cette personne (loi n° 82-652 du 29 juillet 1982, art. 93-2).")}</p>
                    </>
                  )}
                  <p data-testid="legal-host-lcen"><strong>{t('legal:mentions.hostBlock.label', 'Hébergeur :')}</strong> <span {...fr}>{HOST.name}, {HOST.address}</span>{mode === 'A_II' && !publisher.host.phoneVerified ? null : <> — {t('legal:mentions.hostBlock.phoneLabel', 'téléphone :')} <span {...fr}>{publisher.host.phone}</span></>}</p>
                  <p className="text-sm text-slate-600">{t('legal:mentions.hostBlock.source', 'Nom et adresse publiés par Vercel (vercel.com/legal/privacy-policy, page lue le 5 novembre 2026).')}</p>
                  <h3 className="pt-2 text-lg font-semibold text-slate-900">{t('legal:mentions.reply.title', 'Droit de réponse')}</h3>
                  <p data-testid="legal-right-of-reply">{t('legal:mentions.reply.text', "Toute personne nommée ou désignée sur le site peut demander l'insertion d'une réponse, dans les trois mois qui suivent la mise à la disposition du public du contenu en cause. Indiquez le contenu visé, son adresse web et le texte de la réponse demandée.")}</p>
                  <p>{mode === 'A_II'
                    ? t('legal:mentions.reply.a2', "Envoyez la demande à l'adresse de contact de la publication ci-dessus, ou à l'hébergeur : l'éditeur ayant gardé l'anonymat, l'hébergeur transmet sans délai la demande au directeur de la publication.")
                    : t('legal:mentions.reply.a1', "Envoyez la demande au directeur de la publication, à l'adresse électronique ci-dessus.")}</p>
                  <p>{t('legal:mentions.reply.delay', 'La réponse est insérée dans les trois jours qui suivent la réception de la demande (loi n° 2004-575 du 21 juin 2004, art. 1-1, III).')}</p>
                  <p><strong>{t('legal:mentions.publisher.territoryLabel', 'Territoire :')}</strong> {t('legal:mentions.publisher.territory', 'Centré sur Strasbourg et le Bas-Rhin.')}</p>
                </div>
              )}
            </section>

            <section className="space-y-4">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                <div className="p-2 bg-blue-50 rounded-lg">
                  <Server className="w-5 h-5 text-blue-600" />
                </div>
                <h2 className="text-xl md:text-2xl font-bold text-slate-900">{t('legal:mentions.host.title', '2. Hébergement et stockage des données')}</h2>
              </div>
              <div className="space-y-3 text-slate-700 leading-relaxed px-2">
                <p>
                  {t('legal:mentions.host.intro', "Voici l'hébergeur et les prestataires qui stockent des données pour le service. Certains sont seulement prévus pour la mise en ligne.")}
                </p>
                <ul className="list-disc ps-5 mt-2 space-y-2">
                  <li>
                    <strong>{t('legal:mentions.host.appLabel', "Hébergement de l'application (site et fonctions serveur) :")}</strong> Vercel Inc. — <Trans i18n={i18n} i18nKey="legal:mentions.host.region" defaults="région d'exécution choisie : Francfort (<0>fra1</0>)" components={[<code key="region" />]} /> — <em {...fr}>{LEGAL_PLACEHOLDERS.hostAddress}</em> — {frontendEnv.flags.publicBeta
                      ? t('legal:mentions.host.appBeta', "en service pour la bêta publique. Les fonctions serveur s'exécutent à Francfort ; les pages et fichiers publics sont distribués par le réseau mondial de Vercel, au plus près du visiteur.")
                      : t('legal:mentions.host.appPlanned', 'prévu pour la production.')}
                  </li>
                  {frontendEnv.flags.publicBeta ? (
                    <>
                      <li data-testid="beta-host-db"><strong>{dbLabel}</strong> {t('legal:mentions.host.dbBeta', "Neon, LLC (groupe Databricks ; Databricks, Inc., 160 Spear Street, Suite 1300, San Francisco, CA 94105, États-Unis) — base hébergée à Francfort (Union européenne), souscrite par l'intermédiaire de Vercel.")}</li>
                      <li data-testid={filesOpen ? 'host-files-open' : 'host-files-closed'}><strong>{filesLabel}</strong> {filesOpen ? filesHds : t('legal:mentions.host.filesBeta', 'non utilisé pendant la bêta publique (aucun document ne peut être envoyé).')}</li>
                      <li data-testid="host-backups"><strong>{t('legal:mentions.host.backupsLabel', 'Copies de sauvegarde de la base de données :')}</strong> {t('legal:mentions.host.backups', "Scaleway SAS (France) et Cloudflare, Inc. La tâche de sauvegarde s'exécute chez Scaleway, à Paris, et chiffre la copie avant tout envoi ; Cloudflare la stocke dans l'Union européenne sans pouvoir la lire.")}</li>
                      <li><strong>{rateLabel}</strong> {t('legal:mentions.host.rateBeta', "Upstash, Inc. — données hébergées à Francfort (Union européenne), souscrit par l'intermédiaire de Vercel ; coordonnées : https://upstash.com.")}</li>
                      <li data-testid={errorTrackingActive() ? 'host-errors-active' : 'host-errors-off'}><strong>{errorsLabel}</strong> {errorTrackingActive() ? errorsActive : t('legal:mentions.host.errorsBeta', "Sentry n'est pas activé pendant la bêta publique.")}</li>
                      <li><strong>{t('legal:mentions.host.mailLabel', 'Messagerie de contact :')}</strong> {accountsOpened() ? t('legal:mentions.host.mailAccounts', "Mailjet (groupe Sinch), pour les e-mails des comptes personnels (confirmation de l'adresse, mot de passe), données hébergées dans l'Union européenne ; Microsoft (Outlook), pour l'adresse de contact publiée ci-dessus : les messages reçus servent seulement à répondre.") : t('legal:mentions.host.mailBeta', "Microsoft (Outlook), pour l'adresse de contact publiée ci-dessus : les messages reçus servent seulement à répondre.")}</li>
                    </>
                  ) : (
                    <>
                      <li><strong>{dbLabel}</strong> <em>{toComplete}</em> — {planned}</li>
                      <li data-testid={filesOpen ? 'host-files-open' : 'host-files-closed'}><strong>{filesLabel}</strong> {filesOpen ? <>{filesHds} — <em>{t('legal:mentions.host.addressToComplete', '[À COMPLÉTER : adresse et téléphone]')}</em></> : <><em>{toComplete}</em> — {planned}</>}</li>
                      <li><strong>{rateLabel}</strong> <em>{toComplete}</em> — {planned}</li>
                      {errorTrackingActive()
                        ? <li data-testid="host-errors-active"><strong>{errorsLabel}</strong> {errorsActive}</li>
                        : <li><strong>{errorsLabel}</strong> Sentry — <em>{t('legal:mentions.host.errorsToComplete', '[À COMPLÉTER : entité contractante, adresse et téléphone]')}</em> — {t('legal:mentions.host.errorsPlanned', 'actif si configuré.')}</li>}
                    </>
                  )}
                </ul>
                <p className="text-sm text-slate-600">
                  <Trans i18n={i18n} i18nKey="legal:mentions.host.transfers" defaults="Plusieurs de ces prestataires appartiennent à des groupes établis aux États-Unis : Vercel Inc., Databricks, Inc. (Neon), Upstash, Inc., Cloudflare, Inc. et, lorsque le suivi des erreurs est actif, l'éditeur de Sentry (Functional Software, Inc.) ; Mailjet appartient au groupe suédois Sinch, qui a des filiales aux États-Unis. Un accès depuis les États-Unis est donc possible. Scaleway SAS fait exception : c'est une société française. Les garanties de transfert sont décrites dans la <0>politique de confidentialité</0> et dans la <1>notice des comptes</1> (section 7)."
                    components={[privacyLink, <a key="notice" href="/confidentialite/notice" className="text-blue-600 underline underline-offset-2 hover:text-blue-800">notice des comptes</a>]} />
                </p>
              </div>
            </section>

            <section className="space-y-4">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                <div className="p-2 bg-blue-50 rounded-lg">
                  <FileText className="w-5 h-5 text-blue-600" />
                </div>
                <h2 className="text-xl md:text-2xl font-bold text-slate-900">{t('legal:mentions.content.title', '3. Contenus, sources et propriété intellectuelle')}</h2>
              </div>
              <div className="space-y-3 text-slate-700 leading-relaxed px-2">
                <p>
                  <Trans i18n={i18n} i18nKey="legal:mentions.content.rights" defaults="Les textes originaux, la mise en forme et l'identité visuelle d'AccesDirectAide appartiennent à <0/>, sauf mention contraire."
                    components={[<em key="holder" {...fr}>{LEGAL_PLACEHOLDERS.rightsHolder}</em>]} />
                </p>
                <p>
                  {t('legal:mentions.content.sources', "Les informations sur les aides proviennent de sources publiques (par exemple les fiches de Service-Public.gouv.fr / DILA, réutilisées sous Licence Ouverte 2.0) et de contenus rédigés par AccesDirectAide. Chaque réutilisation indique sa source, sa date de mise à jour et un lien. Cette réutilisation ne signifie aucune caution de l'administration.")}
                </p>
                <p data-testid="legal-third-party-notices">
                  {t('legal:mentions.content.thirdParty', 'Les composants logiciels tiers distribués avec le site restent sous leur propre licence :')}{' '}
                  <a href="/licences-tiers.txt" className="text-blue-700 underline">{t('legal:mentions.content.thirdPartyLink', 'Composants tiers et licences')}</a>
                  {'. '}{t('legal:mentions.content.dataSourcesHint', 'Les sources de données réutilisées et leurs licences sont sur la page')}{' '}
                  <a href="/sources" className="text-blue-700 underline">{t('legal:mentions.content.dataSourcesLink', 'Nos sources')}</a>.
                </p>
                <p>
                  {t('legal:mentions.content.falc', "Les textes simplifiés (FALC — Facile à lire et à comprendre) peuvent être rédigés automatiquement, par un modèle exécuté par AccesDirectAide, à partir de la source officielle. Ils ne sont publiés qu'après un contrôle automatique de leur cohérence avec cette source ; la fiche indique quand un texte a aussi été relu par une personne. Chacun renvoie à sa source officielle.")}
                </p>
              </div>
            </section>

            <section className="space-y-4">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                <div className="p-2 bg-amber-50 rounded-lg">
                  <AlertTriangle className="w-5 h-5 text-amber-600" />
                </div>
                <h2 className="text-xl md:text-2xl font-bold text-slate-900">{t('legal:mentions.liability.title', '4. Responsabilité et limites')}</h2>
              </div>
              <div className="space-y-3 text-slate-700 leading-relaxed px-2">
                <p>
                  <Trans i18n={i18n} i18nKey="legal:mentions.liability.indicative" defaults="Les informations sur les aides, montants, conditions et délais sont données à titre indicatif. Elles peuvent changer. Une simulation ou une orientation sur AccesDirectAide <strong>n'est pas une décision</strong> : seul l'organisme compétent (CAF, MSA, CPAM, France Travail, Collectivité européenne d'Alsace, CCAS, etc.) décide de l'attribution d'une aide." />
                </p>
                <p>
                  <Trans i18n={i18n} i18nKey="legal:mentions.liability.assistant" defaults="L'assistant automatique ne donne pas de conseil juridique. L'éditeur corrige les erreurs signalées dans les meilleurs délais et reste responsable de ses fautes dans les conditions prévues par la loi. La sécurité des données est décrite dans la <0>politique de confidentialité</0>."
                    components={[privacyLink]} />
                </p>
              </div>
            </section>

            <section className="space-y-4">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                <div className="p-2 bg-blue-50 rounded-lg">
                  <Mail className="w-5 h-5 text-blue-600" />
                </div>
                <h2 className="text-xl md:text-2xl font-bold text-slate-900">{t('legal:mentions.contact.title', '5. Nous contacter')}</h2>
              </div>
              <div className="space-y-3 text-slate-700 leading-relaxed px-2">
                {/* R3 (live audit 24/11/2026): while the contact form is closed, the address only (like ContactLink and /securite-et-rgpd), never « ou le formulaire de contact » */}
                <p data-testid="legal-contact-legal">
                  {contactFormOpen()
                    ? t('legal:mentions.contact.legal', "Pour une question d'ordre légal, un droit d'auteur, signaler un contenu illicite ou une erreur, ou nos conditions d'utilisation : contact@accesdirectaide.fr ou le formulaire de contact.")
                    : t('legal:mentions.contact.legal_email', "Pour une question d'ordre légal, un droit d'auteur, signaler un contenu illicite ou une erreur, ou nos conditions d'utilisation : contact@accesdirectaide.fr.")}
                </p>
                {/* G14 (owner decision 23/11/2026; text approved by the owner 23/11/2026, OWNER_VALIDATED): the single point of contact of Regulation (EU) 2022/2065 (art. 11 and 12), the site's existing address */}
                <p data-testid="legal-dsa-contact">
                  {t('legal:mentions.contact.dsa', "Point de contact unique au sens du règlement (UE) 2022/2065 sur les services numériques (articles 11 et 12), pour les autorités des États membres, la Commission européenne et les utilisateurs : contact@accesdirectaide.fr. Les messages sont lus par une personne. Langue utilisable : le français.")}
                </p>
                <p>
                  <a href="/charte-de-moderation" className="text-blue-600 underline underline-offset-2 hover:text-blue-800" data-testid="legal-charter-link">
                    {t('legal:mentions.contact.charter', 'Charte de modération des contenus publiés')}
                  </a>
                </p>
                <p>
                  <Trans i18n={i18n} i18nKey="legal:mentions.contact.security" defaults="Pour signaler une faille de sécurité : <0/>."
                    components={[<em key="security" {...fr}>{LEGAL_PLACEHOLDERS.securityContact}</em>]} />
                </p>
                <p>
                  <Trans i18n={i18n} i18nKey="legal:mentions.contact.data" defaults="Pour vos données personnelles : <0/>."
                    components={[<em key="data" {...fr}>{LEGAL_PLACEHOLDERS.dataProtectionContact}</em>]} />
                </p>
                {contactFormOpen() && (
                <p className="mt-4">
                  <a href="/contact" className="text-blue-600 font-medium hover:text-blue-700 hover:underline inline-flex items-center gap-1">
                    {t('legal:mentions.contact.form', 'Remplir notre formulaire de contact')} <ExternalLink className="w-4 h-4 rtl-flip" />
                  </a>
                </p>
                )}
                <p className="text-sm mt-8 text-slate-500 border-t border-slate-100 pt-4" data-legal-version={LEGAL_DOCS_VERSION.version} {...fr}>
                  {LEGAL_DOCS_LABEL}
                </p>
              </div>
            </section>

          </CardContent>
        </Card>
      </div>
    </div>
  );
}
