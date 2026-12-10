import { Trans } from 'react-i18next';
import SEO from '@/components/SEO';
import PageHeader from '@/components/layout/PageHeader';
import BetaProcessingNotice from '@/components/beta/BetaProcessingNotice';
import LegalTranslationNotice from '@/components/legal/LegalTranslationNotice';
import LegalDraftLinks from '@/components/legal/LegalDraftLinks';
import { EyeOff, UserCheck, ShieldAlert, Database, HelpCircle, Bot, BarChart3 } from 'lucide-react';
import { Card, CardContent } from "@/components/ui/card";
import { LEGAL_DOCS_VERSION, LEGAL_PLACEHOLDERS, PRIVACY_NOTICE_LINK_LABEL, legalSummaryLabel, privacyPageReferenceSentence } from '@/config/legal-documents';
import ClearDeviceAnswers from '@/components/privacy/ClearDeviceAnswers';
import { errorTrackingActive, frontendEnv } from "@/config/env";
import { Link } from 'react-router-dom';
import { accountsOpened, assistantOpened, bookingOpened } from '@/lib/publicBeta';
import { orientationBrowserOnly } from '@/lib/orientationBrowserOnly';
import { approvedVersionOf, currentDraftContext, draftFor, draftTextKeys } from '@/config/legal-drafts';
import i18n, { useLanguage, useT } from '@/i18n';
import { useAudienceMeasurementActive } from '@/lib/serverFeatures';

// Draft text aligned on STRASBOURG_FULL_PRODUCT_PLAN/LEGAL_FR/02_POLITIQUE_CONFIDENTIALITE.md and FAITS_TECHNIQUES.md
// (status: LEGAL_DOCS_VERSION.status). Only describe what the code really does; "[À COMPLÉTER : …]" placeholders are intentional.
// R32: translated (namespace « legal »); the French text stays the legal reference. Values of the configuration (publisher identity, contact, version
// label) are shown as written and marked as French when the interface is in another language.

/** @param {{ icon: import('react').ElementType, children: import('react').ReactNode }} props */
const SectionTitle = ({ icon: Icon, children }) => (
  <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
    <div className="p-2 bg-blue-50 rounded-lg">
      <Icon className="w-5 h-5 text-blue-600" />
    </div>
    <h2 className="text-xl font-bold text-slate-900">{children}</h2>
  </div>
);

/** @param {{ title: import('react').ReactNode, children: import('react').ReactNode }} props */
const Item = ({ title, children }) => (
  <div>
    <h3 className="font-semibold text-slate-900 mb-1 flex items-center gap-2">
      <span className="w-2 h-2 rounded-full bg-blue-500"></span>{title}
    </h3>
    <p className="text-sm">{children}</p>
  </div>
);

/**
 * What the weekly purge applies today, as [data, duration] (translated at render; the French text is the default). R12.2 audit L-05: with a notice in
 * force, the rows it states differently are replaced by its approved paragraph, as [paragraph] (one cell): the audit log (§ 4 « 12 mois », not automated)
 * and the assistant (no conversation recorded; anonymous counters 90 days) instead of « 365 jours » and « Conversations avec l'assistant 90 jours ».
 * @param {(key: string, fr: string) => string} t @param {{ securityLogs?: [string, string] | null, assistant?: [string, string] | null }} [inForce]
 * @returns {string[][]}
 */
const retentionRows = (t, inForce = {}) => retentionApplied(t).flatMap(([what, how, id]) => {
  const approved = id === 'audit' ? inForce.securityLogs : (id === 'conversations' || id === 'aiQuality') ? inForce.assistant : null;
  if (!approved) return [[what, how]];
  return id === 'aiQuality' ? [] : [[t(approved[0], approved[1])]];   // the assistant paragraph covers both assistant rows: shown once
});

/** [data, duration, row id] @param {(key: string, fr: string) => string} t @returns {string[][]} */
const retentionApplied = (t) => [
  [t('legal:privacy.retention.audit', 'Journal d\'audit (sécurité, contient l\'adresse IP)'), t('legal:privacy.retention.d365', '365 jours'), 'audit'],
  [t('legal:privacy.retention.proActions', 'Journal des actions des professionnels'), t('legal:privacy.retention.d365', '365 jours')],
  [t('legal:privacy.retention.consents', 'Preuves de consentement'), t('legal:privacy.retention.d1095', '1 095 jours (3 ans)')],
  [t('legal:privacy.retention.conversations', 'Conversations avec l\'assistant'), t('legal:privacy.retention.d90', '90 jours'), 'conversations'],
  [t('legal:privacy.retention.aiQuality', 'Mesures de qualité de l\'IA'), t('legal:privacy.retention.d90', '90 jours'), 'aiQuality'],
  [t('legal:privacy.retention.versions', 'Historique des versions d\'enregistrements'), t('legal:privacy.retention.d90', '90 jours')],
  [t('legal:privacy.retention.updates', 'Journal des mises à jour'), t('legal:privacy.retention.d90', '90 jours')],
  [t('legal:privacy.retention.sharedCopy', 'Copie partagée du questionnaire'), t('legal:privacy.retention.sharedCopyDuration', 'à l\'expiration du lien (7 jours) ou au plus 90 jours, sauf conservation légale en cas de litige')],
  [t('legal:privacy.retention.tokens', 'Jetons de connexion et consentements'), t('legal:privacy.retention.atExpiry', 'à leur expiration')],
  [t('legal:privacy.retention.invitations', 'Invitations, jetons d\'agenda'), t('legal:privacy.retention.afterExpiry30', '30 jours après expiration')],
  // R3 (24/11/2026): the in-force notice (v13 / v14 § 4) and the code (retention-policy.js approvedChoices.A7 = 365; 90 / 90 days) — no longer « 730 jours »
  [t('legal:privacy.retention.appointments', 'Rendez-vous'), t('legal:privacy.retention.appointmentsRule', 'confirmés, tenus ou manqués : anonymisés 1 an après leur date ; demandes refusées, expirées ou sans réponse : 90 jours après la date prévue ; annulés : 90 jours après l\'annulation')],
];

/**
 * R12.2 audit (L-01, L-02): a paragraph of the approved notice IN FORCE, as [translation key, French text], or null. The summary page shows such approved
 * paragraphs word for word (French, or the « legaldraft » translation) where its own older sentences contradicted the notice in force:
 *   - retention « p1_vNN » (v21 § 4): which daily deletions run — instead of « … pas encore activée : rien n'est supprimé automatiquement »;
 *   - P19 and « retention.assistant_g14c »: the citizen assistant sends admissible questions to Cloudflare Workers AI and records no conversation — instead of
 *     « vos questions ne sont envoyées à aucun fournisseur d'IA extérieur » and « conversations … gardées 90 jours ».
 * @param {string | null} noticeVersion @param {RegExp} keyPattern
 * @returns {[string, string] | null}
 */
const inForceNoticeParagraph = (noticeVersion, keyPattern) => inForceNoticeParagraphs(noticeVersion, keyPattern)[0] || null;

/**
 * Every paragraph of the approved notice IN FORCE whose key matches, in the notice's order, as [translation key, French text] (empty when no notice is in
 * force). R12.2 audit L-10: the summary's processor list is the notice's § 6 list, word for word (names exactly as approved).
 * @param {string | null} noticeVersion @param {RegExp} keyPattern
 * @returns {[string, string][]}
 */
const inForceNoticeParagraphs = (noticeVersion, keyPattern) => {
  if (!noticeVersion) return [];
  const doc = draftFor('notice-confidentialite', currentDraftContext());
  if (!doc || doc.version !== noticeVersion) return [];
  return draftTextKeys(doc).filter(([key]) => keyPattern.test(key)).map(([key, text]) => /** @type {[string, string]} */ ([`legaldraft:${doc.key}.${key}`, text]));
};

/** L-10: the § 6 paragraphs that name a processor (not the general § 6 statements on video, HDS hosting or the processors' own processing) */
const PROCESSOR_ITEM = /^processors\.(i\d+|microsoft|provider|cloudflare|scaleway|scalingo|sentry)(_|$)/;

export default function Confidentialite() {
  const { t } = useT('legal');
  // R13.2 (A18): the real state (build flag AND server), not the build flag alone; « not active » while unknown or on error
  const measured = useAudienceMeasurementActive(frontendEnv.flags.audienceMeasurement);
  const { isSource } = useLanguage();
  const fr = isSource ? {} : { lang: 'fr', dir: 'ltr' };
  const noticeVersion = approvedVersionOf('notice-confidentialite', currentDraftContext().approved);
  const retentionStatement = inForceNoticeParagraph(noticeVersion, /^retention\.p1_v\d+$/);
  // L-02: the assistant is open in this build and the notice in force describes it (P19 names Cloudflare Workers AI, § 4 says no conversation is kept)
  const assistantNotice = assistantOpened(frontendEnv.flags.publicBeta) ? inForceNoticeParagraph(noticeVersion, /^purposes\.p19_v\d+$/) : null;
  // L-05: what the notice in force says about the assistant's data (no conversation recorded; anonymous counters 90 days) is true whether or not the
  // assistant is open: it replaces « conversations … gardées 90 jours » in both cases
  const assistantRetention = inForceNoticeParagraph(noticeVersion, /^retention\.assistant_/);
  // L-05: administration and security logs — the notice in force (§ 4) says « 12 mois », and § 4 (retention.p1_vNN) says that deletion is not automated yet
  const securityLogs = inForceNoticeParagraph(noticeVersion, /^retention\.i10$/);
  // L-10: the processors named by the notice in force (§ 6), its general processor statement and its transfer paragraph
  const processors = inForceNoticeParagraphs(noticeVersion, PROCESSOR_ITEM);
  const processorsTitle = processors.length ? inForceNoticeParagraph(noticeVersion, /^processors\.title$/) : null;
  const processorsGeneral = processors.length ? inForceNoticeParagraph(noticeVersion, /^processors\.p1$/) : null;
  const transfers = processors.length ? inForceNoticeParagraph(noticeVersion, /^transfers\.p1$/) : null;
  const contact = LEGAL_PLACEHOLDERS.dataProtectionContact;
  const contactValue = (/** @type {string} */ key) => <em key={key} {...fr}>{contact}</em>;
  const title = t('legal:privacy.title', 'Politique de confidentialité');
  const intro = t('legal:privacy.intro', 'Quelles données nous traitons, pourquoi, combien de temps, et vos droits.');
  const cookiesLink = <a key="cookies" href="/cookies" className="text-blue-600 underline underline-offset-2 hover:text-blue-800">Cookies</a>;
  return (
    <div className="min-h-screen bg-slate-50 pb-20">
      <SEO
        title={title}
        description={intro}
        path="/politique-confidentialite"
      />

      {/* Hero Section — French keeps its written heading (read by e2e/legal-pages.spec.js and the source guard); the other languages show its translation */}
      {isSource
        ? <PageHeader width="reading" title={<>Politique de confidentialité</>} description={intro} />
        : <PageHeader width="reading" title={title} description={intro} />}

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <LegalTranslationNotice />
        {/* R45: the R45 documents, only when approved (Production) or in LAB preview; renders nothing otherwise */}
        <LegalDraftLinks />
        <BetaProcessingNotice />

        {/* En bref */}
        <Card className="border-indigo-200 bg-indigo-50/50 shadow-sm overflow-hidden">
          <CardContent className="p-6 md:p-8">
            <div className="flex items-start gap-4">
              <div className="p-3 bg-indigo-100 text-indigo-700 rounded-full mt-1">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-indigo-900 mb-2">{t('legal:privacy.summary.title', 'En bref')}</h2>
                <ul className="list-disc ps-5 space-y-1 text-indigo-900/90 leading-relaxed text-sm">
                  <li>{t('legal:privacy.summary.minimum', 'Nous traitons seulement les données nécessaires au service. Nous ne les vendons pas et ne faisons pas de publicité.')}</li>
                  <li>{t('legal:privacy.summary.noAccount', 'Vous pouvez lire les fiches sans compte.')}</li>
                  <li>{t('legal:privacy.summary.sharing', 'Vous choisissez avec quelle structure vous partagez votre dossier, et vous pouvez arrêter le partage quand vous voulez.')}</li>
                  <li>{t('legal:privacy.summary.encryption', "Les échanges avec le site sont chiffrés pendant le transport (HTTPS). Vos messages, vos notes, les réponses de vos dossiers partagés et le nom et les notes d'un rendez-vous sont en plus chiffrés sur nos serveurs avec une clé que détient le service : ce n'est pas un chiffrement de bout en bout. Les documents de Mon Coffre, les dossiers partagés avec une structure et les pièces jointes des conversations, lorsque ces fonctions sont ouvertes, sont chiffrés dans votre navigateur avant tout envoi et conservés en France par Scalingo SAS, hébergeur certifié pour les données de santé (certificat HDS n° 38436) : ni AccesDirectAide ni l'hébergeur ne peuvent les lire (chiffrement de bout en bout). L'adresse e-mail de votre compte et le numéro de téléphone saisi par une structure ne sont pas chiffrés à l'enregistrement : ils servent à vous reconnaître et à vous joindre. Pour un rendez-vous pris sans compte, le nom, l'adresse e-mail, le téléphone et le message sont chiffrés à l'enregistrement. Les administrateurs n'ont pas accès au contenu des dossiers ; un accès d'urgence est limité, enregistré et revu par un autre administrateur.")}</li>
                  <li>{t('legal:privacy.summary.assistant', "L'assistant est un programme informatique (IA), pas une personne. Il ne décide pas de vos droits.")}</li>
                  <li>{t('legal:privacy.summary.rights', 'Vous pouvez télécharger vos données, demander à les corriger ou à les effacer, et vous plaindre à la CNIL.')}</li>
                </ul>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Détails */}
        <Card className="border-slate-200 shadow-sm">
          <CardContent className="p-6 md:p-8 space-y-8">

            <section className="space-y-4">
              <SectionTitle icon={UserCheck}>{t('legal:privacy.controller.title', 'Qui est responsable de vos données ?')}</SectionTitle>
              <div className="space-y-3 text-slate-700 leading-relaxed px-2 text-sm">
                <p><strong>{t('legal:privacy.controller.label', 'Responsable de traitement :')}</strong> <em {...fr}>{LEGAL_PLACEHOLDERS.controllerIdentity}</em></p>
                <p><strong>{t('legal:privacy.controller.contactLabel', 'Contact protection des données :')}</strong> {contactValue('contact')}</p>
                <p>{t('legal:privacy.controller.noDpo', "Nous n'avons pas désigné de délégué à la protection des données à ce jour.")}</p>
                {/* R42-LEGAL: the structures' role (own controller, joint controller, or other) is not decided (R40 E3; CONTROL/r42/R42_ROLES_RESPONSABLE_TRAITEMENT_FR.md) */}
                <p>{t('legal:privacy.controller.structures', "Le rôle des structures (CCAS, associations, professionnels) qui utiliseront AccesDirectAide n'est pas encore fixé : selon le cas, elles seront responsables de leurs propres traitements ou responsables avec nous. Il sera précisé ici, pour chaque fonction, avant l'ouverture des fonctions qui leur transmettent vos informations.")}</p>
              </div>
            </section>

            <section className="space-y-4">
              <SectionTitle icon={Database}>{t('legal:privacy.data.title', 'Données traitées et pourquoi')}</SectionTitle>
              <div className="space-y-5 text-slate-700 leading-relaxed px-2">
                <Item title={t('legal:privacy.data.reading.title', '1. Lire le site sans compte')}>
                  {t('legal:privacy.data.reading.noAccount', 'Vous pouvez lire les fiches sans compte.')}{' '}
                  {frontendEnv.flags.publicBeta && !measured
                    ? t('legal:privacy.data.reading.beta', "Pendant la bêta publique, nous ne mesurons pas l'audience et n'enregistrons pas les erreurs chez un prestataire ; l'hébergeur garde ses journaux techniques (dont l'adresse IP) un jour, et la limitation de débit garde un compteur par adresse IP pendant quelques minutes.")
                    : !measured
                      ? <Trans i18n={i18n} i18nKey="legal:privacy.data.reading.noAudience" defaults="Nous ne mesurons pas l&apos;audience ; nous enregistrons les erreurs techniques." />
                      : t('legal:privacy.data.reading.audience', "Nous mesurons l'audience pour notre seul usage (pages vues, actions principales) et enregistrons les erreurs techniques.")}{' '}
                  {securityLogs
                    ? <span data-testid="privacy-security-logs-in-force">{t(securityLogs[0], securityLogs[1])}</span>
                    : t('legal:privacy.data.reading.securityLogs', "Les journaux de sécurité contiennent l'adresse IP ; ils sont gardés 365 jours.")}
                </Item>
                <Item title={t('legal:privacy.data.questionnaire.title', '2. Le questionnaire')}>
                  {/* G8 (live check 19/11): since the G4 opening the questionnaire runs in the browser — the server/24 h text was no longer true. The text shown
                      is the APPROVED privacy notice v8 paragraph (P3, legaldraft privacyNotice.purposes.p3_v8), not new wording. */}
                  {orientationBrowserOnly()
                    ? <span data-testid="privacy-questionnaire-browser-only">{t('legaldraft:privacyNotice.purposes.p3_v8', "La page publique « Explorer les droits par besoin » (/droits) et le questionnaire d'orientation (/orientation), lorsqu'il fonctionne entièrement dans votre navigateur, font leurs calculs dans votre navigateur : ils n'envoient aucune de vos réponses à AccesDirectAide et n'enregistrent rien, ni chez nous ni sur votre appareil. Seuls subsistent, comme pour toute page du site, les journaux techniques habituels de l'hébergeur sur les pages demandées (P1 ci-dessus ; durée en section 4, « Journaux techniques des prestataires »).")}</span>
                    : <>
                      {t('legal:privacy.data.questionnaire.text', 'Vos réponses sont envoyées à notre serveur pour le calcul, sans y être conservées. Votre appareil les garde 24 heures, puis les efface à votre visite suivante ; sur un appareil partagé, effacez-les tout de suite. Si vous partagez votre dossier avec une structure, une copie chiffrée de vos réponses est conservée pour ce partage.')}
                      <ClearDeviceAnswers />
                    </>}
                </Item>
                <Item title={t('legal:privacy.data.account.title', '3. Votre compte')}>
                  {t('legal:privacy.data.account.text', "Les messages, les notes et les réponses partagées sont chiffrés à l'enregistrement sur nos serveurs (pas de chiffrement de bout en bout) ; les documents de Mon Coffre, des dossiers partagés avec une structure et des pièces jointes sont chiffrés de bout en bout dans votre navigateur et conservés chez Scalingo SAS, hébergeur certifié pour les données de santé (certificat HDS n° 38436). Votre compte est conservé tant que vous l'utilisez. La suppression automatique des comptes inactifs n'est pas encore en place.")}
                </Item>
                {/* R42-LEGAL: decided product rules (DEC-R42-01, R42-A06, R42-A07), stated as planned while the appointments surface is closed.
                    R3H (live audit 24/11/2026): with appointments open in the build, the section said « pas encore ouverts »; it now points to the notice in force */}
                {bookingOpened(frontendEnv.flags.publicBeta) && frontendEnv.flags.publicBeta ? (
                <Item title={t('legal:privacy.data.appointments.title_open', '4. Les rendez-vous')}>
                  <span data-testid="privacy-appointments-open">
                    <Trans i18n={i18n} i18nKey="legal:privacy.data.appointments.text_open" defaults="La demande de rendez-vous est ouverte, depuis un compte personnel. Ce qui est traité, ce qui est transmis à la structure et combien de temps c’est gardé sont décrits dans la <0>notice des comptes</0> (sections 3, 4 et 9), qui fait foi."
                      components={[<Link key="notice" to="/confidentialite/notice" className="underline underline-offset-2" />]} />
                  </span>
                </Item>
                ) : (
                <Item title={t('legal:privacy.data.appointments.title', '4. Les rendez-vous (pas encore ouverts)')}>
                  {t('legal:privacy.data.appointments.text', "La prise de rendez-vous n'est pas encore ouverte. Quand elle le sera, il faudra être connecté(e) à son compte : la réservation sans compte, un temps envisagée, n'est plus prévue. Seules les personnes majeures pourront créer un compte. Un court motif facultatif pourra être demandé : n'y indiquez ni diagnostic ni document médical. Les informations demandées, leurs destinataires, la base légale et la durée de conservation seront indiquées ici avant l'ouverture.")}
                </Item>
                )}
              </div>
            </section>

            <section className="space-y-4">
              <SectionTitle icon={Bot}>{t('legal:privacy.assistant.title', "L'assistant d'information (IA)")}</SectionTitle>
              <div className="space-y-3 text-slate-700 leading-relaxed px-2 text-sm">
                {assistantNotice ? <>
                  <p data-testid="privacy-assistant-in-force">{t(assistantNotice[0], assistantNotice[1])}</p>
                  {assistantRetention && <p data-testid="privacy-assistant-retention-in-force">{t(assistantRetention[0], assistantRetention[1])}</p>}
                </> : <>
                  <p>{t('legal:privacy.assistant.what', "L'assistant est un programme informatique (intelligence artificielle), pas une personne. Il fonctionne sur nos serveurs : vos questions ne sont envoyées à aucun fournisseur d'IA extérieur. Il répond seulement à partir de fiches vérifiées, cite ses sources et s'abstient s'il ne trouve pas de réponse fiable. Il ne décide pas de vos droits.")}</p>
                  {assistantRetention
                    ? <p data-testid="privacy-assistant-retention-in-force">{t(assistantRetention[0], assistantRetention[1])}</p>
                    : <p><Trans i18n={i18n} i18nKey="legal:privacy.assistant.retention" defaults="Les conversations et les mesures de qualité sont gardées <strong>90 jours</strong>." /></p>}
                </>}
                <p><strong>{t('legal:privacy.assistant.never', 'Ne lui transmettez jamais votre numéro de sécurité sociale, ni de données de santé ou bancaires.')}</strong></p>
              </div>
            </section>

            <section className="space-y-4">
              <SectionTitle icon={BarChart3}>{t('legal:privacy.measurement.title', "Mesure d'audience et erreurs techniques")}</SectionTitle>
              <div className="space-y-3 text-slate-700 leading-relaxed px-2 text-sm">
                <p>
                  <Trans i18n={i18n} i18nKey="legal:privacy.measurement.vercel" defaults="<strong>Vercel Web Analytics et Vercel Speed Insights</strong> (Vercel Inc., société américaine) : pages vues, actions principales et vitesse d'affichage, pour notre seul compte. Nous n'envoyons pas le texte de vos recherches. Base : intérêt légitime ; vous pouvez vous y opposer en nous écrivant." />
                  {!measured && <>{' '}<Trans i18n={i18n} i18nKey="legal:privacy.measurement.vercelOff" defaults="<strong>Cette mesure n'est pas activée</strong> : aucune donnée n'est envoyée à Vercel Web Analytics ni à Speed Insights." /></>}
                </p>
                {errorTrackingActive()
                  ? <p data-testid="sentry-active"><Trans i18n={i18n} i18nKey="legal:privacy.measurement.sentryActive" defaults="<strong>Suivi des erreurs techniques : Sentry, actif.</strong> Prestataire : Functional Software, Inc. (Sentry), société américaine. Les données sont stockées dans l'Union européenne (Francfort, Allemagne, région « EU » de Sentry). Un accès depuis les États-Unis ne peut pas être exclu : il est encadré par l'accord de traitement des données de Sentry, qui intègre les clauses contractuelles types de la Commission européenne, et Sentry déclare adhérer au Data Privacy Framework UE–États-Unis (pages du prestataire lues le 24/11/2026). Quand une erreur se produit sur le site (dans votre navigateur) ou sur nos serveurs, nous envoyons seulement : la description de l'erreur, le type de navigateur et de système, et le chemin de la page sans ses paramètres. Avant l'envoi, nous retirons votre e-mail, votre adresse IP, les paramètres et fragments d'adresse, les cookies et les en-têtes de connexion, les identifiants et jetons présents dans l'adresse (liens de partage, passeport, mot de passe, rendez-vous) et tout ce que vous tapez dans les formulaires. Aucune trace de performance n'est envoyée, ni par le site ni par les serveurs. <strong>L'enregistrement des sessions (Session Replay) est désactivé par défaut et n'est pas utilisé.</strong> Durée de conservation chez Sentry : 30 jours (offre gratuite du prestataire). Base : intérêt légitime (faire fonctionner le service et corriger ses erreurs). Ces données ne permettent pas, en principe, de vous identifier ; vous pouvez néanmoins vous opposer à ce traitement ou exercer vos autres droits en nous écrivant (voir « Vos droits »), et vous plaindre à la CNIL." /></p>
                  : <p data-testid="sentry-off"><Trans i18n={i18n} i18nKey="legal:privacy.measurement.sentryOff" defaults="<strong>Sentry</strong> (Functional Software, Inc., société américaine), suivi des erreurs techniques : <strong>il n'est pas activé</strong> sur ce site, aucune donnée ne lui est envoyée. S'il l'était, seules les erreurs seraient envoyées, sans votre e-mail, votre adresse IP, les paramètres de l'adresse de la page, les cookies ni les en-têtes de connexion, et cette page le dirait. <strong>L'enregistrement des sessions (Session Replay) est désactivé par défaut.</strong>" /></p>}
                {processors.length ? (
                  // L-10: the notice in force lists its processors (§ 6): the summary shows that list as approved, not its own older list
                  <div className="space-y-2" data-testid="privacy-processors-in-force">
                    {processorsTitle && <p><strong>{t(processorsTitle[0], processorsTitle[1]).replace(/^\d+\.\s*/, '')}</strong></p>}
                    <ul className="list-disc ps-5 space-y-1">
                      {processors.map(([key, text]) => <li key={key}>{t(key, text)}</li>)}
                    </ul>
                    {processorsGeneral && <p>{t(processorsGeneral[0], processorsGeneral[1])}</p>}
                    {transfers && <p>{t(transfers[0], transfers[1])}</p>}
                    <p>{t('legal:privacy.measurement.mapTiles', "Si vous choisissez la vue « Carte » de l'annuaire, votre navigateur charge aussi des fonds de carte depuis les serveurs de la fondation OpenStreetMap (Royaume-Uni), qui reçoivent votre adresse IP ; la vue « Liste » n'en charge aucun.")}</p>
                  </div>
                ) : frontendEnv.flags.publicBeta && !measured && accountsOpened() ? (
                  <p data-testid="beta-processors-accounts">{errorTrackingActive()
                    ? <Trans i18n={i18n} i18nKey="legal:privacy.measurement.betaProcessorsAccountsErrors" defaults="Pendant la bêta publique, la mesure d'audience n'est <strong>pas activée</strong> ; le suivi des erreurs (Sentry, données stockées dans l'Union européenne) est actif, comme décrit ci-dessus. Les autres prestataires sont : Vercel Inc. (hébergement : fonctions exécutées à Francfort, pages publiques distribuées par son réseau mondial) ; Neon, LLC (groupe Databricks, base de données hébergée à Francfort) ; Upstash, Inc. (limitation de débit, données à Francfort) ; pour les comptes personnels, Mailjet (groupe Sinch : envoi des e-mails du compte, données dans l'Union européenne). Chacun agit selon un accord de traitement des données intégré à ses conditions. Un accès depuis les États-Unis ne peut pas être exclu : il est encadré par les clauses contractuelles types de la Commission européenne et, selon le prestataire, par le Data Privacy Framework UE–États-Unis ; le détail figure dans la <0>notice des comptes</0>. Si vous choisissez la vue « Carte » de l'annuaire, votre navigateur charge aussi des fonds de carte depuis les serveurs de la fondation OpenStreetMap (Royaume-Uni), qui reçoivent votre adresse IP ; la vue « Liste » n'en charge aucun. Copies de sauvegarde chiffrées : Scaleway SAS (tâche de sauvegarde, à Paris) et Cloudflare, Inc. (stockage dans l'Union européenne, sans pouvoir les lire)."
                      components={[<Link key="notice" to="/confidentialite/notice" className="underline underline-offset-2" />]} />
                    : <Trans i18n={i18n} i18nKey="legal:privacy.measurement.betaProcessorsAccounts" defaults="Pendant la bêta publique, la mesure d'audience et Sentry ne sont <strong>pas activés</strong>. Les prestataires sont : Vercel Inc. (hébergement : fonctions exécutées à Francfort, pages publiques distribuées par son réseau mondial) ; Neon, LLC (groupe Databricks, base de données hébergée à Francfort) ; Upstash, Inc. (limitation de débit, données à Francfort) ; pour les comptes personnels, Mailjet (groupe Sinch : envoi des e-mails du compte, données dans l'Union européenne). Chacun agit selon un accord de traitement des données intégré à ses conditions. Un accès depuis les États-Unis ne peut pas être exclu : il est encadré par les clauses contractuelles types de la Commission européenne et, selon le prestataire, par le Data Privacy Framework UE–États-Unis ; le détail figure dans la <0>notice des comptes</0>. Si vous choisissez la vue « Carte » de l'annuaire, votre navigateur charge aussi des fonds de carte depuis les serveurs de la fondation OpenStreetMap (Royaume-Uni), qui reçoivent votre adresse IP ; la vue « Liste » n'en charge aucun. Copies de sauvegarde chiffrées : Scaleway SAS (tâche de sauvegarde, à Paris) et Cloudflare, Inc. (stockage dans l'Union européenne, sans pouvoir les lire)."
                      components={[<Link key="notice" to="/confidentialite/notice" className="underline underline-offset-2" />]} />}</p>
                ) : frontendEnv.flags.publicBeta && !measured ? (
                  <p data-testid="beta-processors">{errorTrackingActive()
                    ? <Trans i18n={i18n} i18nKey="legal:privacy.measurement.betaProcessorsErrors" defaults="Pendant la bêta publique, la mesure d'audience n'est <strong>pas activée</strong> ; le suivi des erreurs (Sentry, données stockées dans l'Union européenne) est actif, comme décrit ci-dessus. Les autres prestataires sont : Vercel Inc. (hébergement : fonctions exécutées à Francfort, pages publiques distribuées par son réseau mondial) ; Neon, LLC (groupe Databricks, base de données hébergée à Francfort) ; Upstash, Inc. (limitation de débit, données à Francfort). Ce sont des sociétés américaines : un accès depuis les États-Unis ne peut pas être exclu. Leurs garanties de transfert (Data Privacy Framework UE–États-Unis ou clauses contractuelles types) et leurs accords de traitement des données sont en cours de vérification. Si vous choisissez la vue « Carte » de l'annuaire, votre navigateur charge aussi des fonds de carte depuis les serveurs de la fondation OpenStreetMap (Royaume-Uni), qui reçoivent votre adresse IP ; la vue « Liste » n'en charge aucun." />
                    : <Trans i18n={i18n} i18nKey="legal:privacy.measurement.betaProcessors" defaults="Pendant la bêta publique, la mesure d'audience et Sentry ne sont <strong>pas activés</strong>. Les seuls prestataires sont : Vercel Inc. (hébergement : fonctions exécutées à Francfort, pages publiques distribuées par son réseau mondial) ; Neon, LLC (groupe Databricks, base de données hébergée à Francfort) ; Upstash, Inc. (limitation de débit, données à Francfort). Ce sont des sociétés américaines : un accès depuis les États-Unis ne peut pas être exclu. Leurs garanties de transfert (Data Privacy Framework UE–États-Unis ou clauses contractuelles types) et leurs accords de traitement des données sont en cours de vérification. Si vous choisissez la vue « Carte » de l'annuaire, votre navigateur charge aussi des fonds de carte depuis les serveurs de la fondation OpenStreetMap (Royaume-Uni), qui reçoivent votre adresse IP ; la vue « Liste » n'en charge aucun." />}</p>
                ) : (
                  <p><Trans i18n={i18n} i18nKey="legal:privacy.measurement.transfers" defaults="Un accès depuis les États-Unis ne peut pas être exclu. <0>[À COMPLÉTER : garanties de transfert (Data Privacy Framework ou clauses contractuelles types) vérifiées pour chaque prestataire]</0> La vue « Carte » de l'annuaire charge des fonds de carte depuis les serveurs de la fondation OpenStreetMap (Royaume-Uni), qui reçoivent votre adresse IP ; la vue « Liste » n'en charge aucun."
                    components={[<em key="todo" />]} /></p>
                )}
              </div>
            </section>

            <section className="space-y-4">
              <SectionTitle icon={UserCheck}>{t('legal:privacy.rights.title', 'Vos droits')}</SectionTitle>
              <div className="space-y-3 text-slate-700 leading-relaxed px-2">
                <p className="text-sm">
                  <Trans i18n={i18n} i18nKey="legal:privacy.rights.contact" defaults="Pour toute question sur vos données, écrivez à : <0/>. Nous n'avons pas désigné de délégué à la protection des données (DPO) à ce jour."
                    components={[contactValue('contact')]} />
                </p>
                <div className="grid sm:grid-cols-2 gap-3 mt-3">
                  <div className="bg-slate-50 p-3 rounded border border-slate-100">
                    <strong className="text-slate-900 block mb-1">{t('legal:privacy.rights.access.title', "Droit d'accès et portabilité")}</strong>
                    <span className="text-sm">{t('legal:privacy.rights.access.text', "Exportez vos données en un clic depuis les paramètres de votre compte. Pour les notes tenues par une structure : demande revue par deux personnes, extrait communiqué, informations sur d'autres personnes masquées.")}</span>
                  </div>
                  <div className="bg-slate-50 p-3 rounded border border-slate-100">
                    <strong className="text-slate-900 block mb-1">{t('legal:privacy.rights.erasure.title', "Droit à l'effacement")}</strong>
                    <span className="text-sm">{t('legal:privacy.rights.erasure.text', "Demandez la suppression depuis votre compte. La demande est enregistrée tout de suite, puis exécutée après une vérification humaine. Certaines données peuvent être conservées si la loi l'impose.")}</span>
                  </div>
                  <div className="bg-slate-50 p-3 rounded border border-slate-100 sm:col-span-2">
                    <strong className="text-slate-900 block mb-1">{t('legal:privacy.rights.other.title', 'Rectification, opposition, limitation')}</strong>
                    {/* A-20: limitation (art. 18) and objection (art. 21) are requested from the account settings; the e-mail / form stays for everything else */}
                    <span className="text-sm block mb-1">{t('legal:privacy.rights.other.account', 'Limitation et opposition : faites la demande depuis les paramètres de votre compte. La limitation s’applique tout de suite ; l’opposition est examinée par une personne, qui vous répond.')}</span>
                    <span className="text-sm">
                      <Trans i18n={i18n} i18nKey="legal:privacy.rights.other.text" defaults="Pour toute autre demande, écrivez à <0/> ou utilisez notre formulaire. Nous répondons dans un délai d'un mois, prolongeable de deux mois si la demande est complexe (nous vous prévenons alors)."
                        components={[contactValue('contact')]} />
                    </span>
                  </div>
                </div>
                <p className="text-sm">{t('legal:privacy.rights.cnil', "Si vous n'êtes pas satisfait(e) de notre réponse, vous pouvez saisir la CNIL (www.cnil.fr).")}</p>
              </div>
            </section>

            <section className="space-y-4">
              <SectionTitle icon={HelpCircle}>{t('legal:privacy.cookies.title', 'Cookies et stockage local')}</SectionTitle>
              <div className="space-y-3 text-slate-700 leading-relaxed px-2 text-sm">
                <p>
                  {t('legal:privacy.cookies.noAds', 'Pas de publicité ni de réseaux sociaux.')}{' '}
                  {frontendEnv.flags.publicBeta && !measured
                    ? <Trans i18n={i18n} i18nKey="legal:privacy.cookies.beta" defaults="Pendant la bêta publique, ni mesure d&apos;audience ni journal d&apos;erreurs chez un prestataire : détails et choix sur la page <0>Cookies</0>." components={[cookiesLink]} />
                    : measured
                      ? <Trans i18n={i18n} i18nKey="legal:privacy.cookies.measured" defaults="Nous utilisons une mesure d'audience et un journal d'erreurs : détails et choix sur la page <0>Cookies</0>." components={[cookiesLink]} />
                      : <Trans i18n={i18n} i18nKey="legal:privacy.cookies.notMeasured" defaults="Pas de mesure d'audience ; un journal d'erreurs technique : détails et choix sur la page <0>Cookies</0>." components={[cookiesLink]} />}
                </p>
              </div>
            </section>

            <section className="space-y-4">
              <SectionTitle icon={Database}>{t('legal:privacy.retention.title', 'Durées de conservation')}</SectionTitle>
              <div className="space-y-3 text-slate-700 leading-relaxed px-2 text-sm">
                {retentionStatement
                  ? <p data-testid="privacy-retention-in-force">{t(retentionStatement[0], retentionStatement[1])}</p>
                  : <p>{t('legal:privacy.retention.introDaily', "Durées prévues. Elles seront appliquées par une tâche automatique quotidienne (chaque jour à 3 h, heure UTC), qui n'est pas encore activée : tant qu'elle ne l'est pas, rien n'est supprimé automatiquement.")}</p>}
                <div className="relative overflow-x-auto">
                  <table className="w-full text-sm text-start border border-slate-200 rounded-lg overflow-hidden">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="px-4 py-2 font-semibold text-slate-900 border-b border-slate-200">{t('legal:privacy.retention.data', 'Données')}</th>
                        <th className="px-4 py-2 font-semibold text-slate-900 border-b border-slate-200">{t('legal:privacy.retention.duration', 'Durée prévue')}</th>
                      </tr>
                    </thead>
                    <tbody className="text-slate-700 divide-y divide-slate-100">
                      {retentionRows(t, { securityLogs, assistant: assistantRetention }).map(([what, how]) => (how === undefined
                        ? <tr key={what} data-testid="privacy-retention-row-in-force"><td className="px-4 py-2" colSpan={2}>{what}</td></tr>
                        : <tr key={what}><td className="px-4 py-2">{what}</td><td className="px-4 py-2">{how}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {/* G9: the retention periods were approved by the controller (09/11) and are in the approved notice § 4: « pas encore validées » was no longer true */}
                {!noticeVersion && <p>{t('legal:privacy.retention.notValidated', "Ces durées sont des valeurs proposées par le code. Elles n'ont pas encore été validées par le responsable de traitement et peuvent changer avant l'ouverture des comptes.")}</p>}
                <p><strong>{t('legal:privacy.retention.notYetLabel', 'Pas encore appliqué automatiquement :')}</strong> {t('legal:privacy.retention.notYet', "suppression des comptes inactifs ; durée des messages et documents du Coffre (conservés jusqu'à leur suppression ou celle du compte) ; dossiers de suivi des structures ; demandes de contact.")}</p>
                <p>{t('legal:privacy.retention.deletion', 'Pour supprimer votre compte : la demande est enregistrée tout de suite, puis exécutée après une vérification humaine.')}</p>
                <p><Trans i18n={i18n} i18nKey="legal:privacy.retention.contact" defaults="Contact protection des données : <0/>." components={[contactValue('contact')]} /></p>
              </div>
            </section>

            <section className="space-y-4">
              <SectionTitle icon={EyeOff}>{t('legal:privacy.never.title', 'Ce que nous ne faisons pas')}</SectionTitle>
              <div className="space-y-3 text-slate-700 leading-relaxed px-2">
                <ul className="list-none space-y-3 text-sm">
                  <li className="flex gap-2 items-start"><span className="text-red-500 font-bold">✕</span> <span>{t('legal:privacy.never.sell', 'Vendre vos données ou les utiliser pour de la publicité.')}</span></li>
                  <li className="flex gap-2 items-start"><span className="text-red-500 font-bold">✕</span> <span>{t('legal:privacy.never.transmit', 'Transmettre vos données à un organisme (France Travail, CAF…) sans votre accord, sauf si la loi nous y oblige — nous vérifions alors chaque demande.')}</span></li>
                  {/* L-02: not said while the notice in force names Cloudflare Workers AI for the open assistant */}
                  {!assistantNotice && <li className="flex gap-2 items-start"><span className="text-red-500 font-bold">✕</span> <span>{t('legal:privacy.never.ai', "Envoyer vos questions ou vos dossiers à un fournisseur d'IA extérieur.")}</span></li>}
                </ul>

                {/* L-12 (D-2026-12-08-03): a summary of the approved notice says so; without an approved notice the draft label stays */}
                <p className="text-sm mt-8 text-slate-500 border-t border-slate-100 pt-4" data-legal-version={LEGAL_DOCS_VERSION.version} data-testid="legal-status-label" {...fr}>
                  {legalSummaryLabel('la notice de confidentialité', noticeVersion)}
                </p>
                {/* G8: the approved, in-force reference text is named and linked (VITE_LEGAL_DOCS_APPROVED_VERSION) */}
                {noticeVersion && (
                  <p className="text-sm text-slate-500" data-testid="privacy-reference-notice" {...fr}>
                    {privacyPageReferenceSentence(noticeVersion)}{' '}
                    <Link to="/confidentialite/notice" className="underline">{PRIVACY_NOTICE_LINK_LABEL}</Link>.
                  </p>
                )}
              </div>
            </section>

          </CardContent>
        </Card>
      </div>
    </div>
  );
}
