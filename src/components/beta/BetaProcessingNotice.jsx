import { Trans } from 'react-i18next';
import { errorTrackingActive, frontendEnv } from '@/config/env';
import i18n, { useLanguage, useT } from '@/i18n';
import { publicContactEmail } from '@/lib/contactEmail';
import { Link } from 'react-router-dom';
import { accountsOpened, assistantOpened, bookingOpened, documentsOpened, messagesOpened } from '@/lib/publicBeta';

/**
 * R11-W8: « a, b et c » in the interface language (Intl.ListFormat, ES2021: not in the strict type library of this project, hence the cast).
 * @param {string[]} items @param {string} locale
 */
const listOf = (items, locale) => new (/** @type {any} */ (Intl).ListFormat)(locale, { style: 'long', type: 'conjunction' }).format(items);

/**
 * R26: on the privacy, security, cookie and terms pages, what is actually processed TODAY during the restricted public beta — the rest of each page also
 * describes functions that are built but not open yet (accounts, dossiers, messages, documents, appointments, assistant), which must not read as current.
 * R32: translated (namespace « legal »); the French text stays the reference.
 */
export default function BetaProcessingNotice() {
  const { t } = useT('legal');
  const { intl } = useLanguage();
  if (!frontendEnv.flags.publicBeta) return null;
  const email = publicContactEmail();
  const accounts = accountsOpened();   // V2: personal accounts open in this build
  // R3H (live audit 24/11/2026): with appointments and the citizen assistant opened, this notice still listed both as « not open »
  const rdv = accounts && bookingOpened(true);
  const assistant = assistantOpened(true);
  const errors = errorTrackingActive();   // R5-S1: Sentry EU (errors only) active in this build — no longer listed as « not open »
  // R11-W8 (live audit 01/12/2026): the « not open » sentence said « dossiers, messages, documents » after Mon Coffre and the messages opened — one fixed
  // sentence per combination of flags went stale. It is now built from the same build flags as the screens (src/lib/publicBeta.js), item by item.
  const messages = accounts && messagesOpened(true);
  const documents = accounts && documentsOpened(true);
  const closed = [
    !accounts && t('legal:beta.item.accounts', 'comptes'),
    !documents && t('legal:beta.item.dossiers', 'dossiers'),
    !messages && t('legal:beta.item.messages', 'messages'),
    !documents && t('legal:beta.item.documents', 'documents'),
    !rdv && t('legal:beta.item.rdv', 'rendez-vous'),
    !assistant && t('legal:beta.item.assistant', 'assistant'),
    t('legal:beta.item.audience', 'mesure d’audience'),
    !errors && t('legal:beta.item.errors', 'suivi des erreurs (Sentry)'),
  ].filter(/** @param {string | false} x @returns {x is string} */ (x) => typeof x === 'string' && x !== '');
  const notice = <Link key="notice" to="/confidentialite/notice" className="underline underline-offset-2" />;
  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-950 shadow-sm" aria-labelledby="beta-processing-title" data-testid="beta-processing-notice">
      <h2 id="beta-processing-title" className="text-lg font-semibold">{t('legal:beta.title', 'Ce qui est traité aujourd’hui, pendant la bêta publique')}</h2>
      <ul className="mt-3 list-disc space-y-1.5 ps-5 text-sm leading-relaxed">
        <li>{t('legal:beta.reading', 'Vous lisez les fiches sans compte : aucune donnée personnelle ne vous est demandée.')}</li>
        {accounts
          ? <li>{t('legal:beta.logs_accounts', "L’hébergeur (Vercel) garde des journaux techniques, dont l’adresse IP, pendant un jour ; la limitation de débit (Upstash) garde des compteurs par adresse IP et, pour la connexion, la création de compte et l’envoi de liens, par empreinte de l’adresse électronique (jamais l’adresse elle-même), pendant une heure au plus.")}</li>
          : <li>{t('legal:beta.logs', 'L’hébergeur (Vercel) garde des journaux techniques, dont l’adresse IP, pendant un jour ; la limitation de débit (Upstash) garde un compteur par adresse IP pendant quelques minutes.')}</li>}
        {accounts && (
          <li data-testid="beta-accounts-open">
            <Trans i18n={i18n} i18nKey="legal:beta.accounts" defaults="Si vous créez un compte personnel, ce qui est traité, pourquoi et combien de temps est décrit dans la <0>notice des comptes</0>. Les e-mails du compte (confirmation de l’adresse, mot de passe) sont envoyés par Mailjet (groupe Sinch), avec des données hébergées dans l’Union européenne."
              components={[<Link key="notice" to="/confidentialite/notice" className="underline underline-offset-2" />]} />
          </li>
        )}
        <li>
          <Trans i18n={i18n} i18nKey="legal:beta.browser" defaults="Votre navigateur garde un cookie de sécurité (<0>__csrf</0>) et, si vous les changez, vos réglages d’affichage."
            components={[<code key="csrf" />]} />
        </li>
        {rdv && (
          <li data-testid="beta-rdv-open">
            <Trans i18n={i18n} i18nKey="legal:beta.open_rdv" defaults="Les demandes de rendez-vous sont ouvertes (avec un compte personnel) : ce qui est transmis à la structure et combien de temps c’est gardé est décrit dans la <0>notice des comptes</0>."
              components={[notice]} />
          </li>
        )}
        {messages && (
          <li data-testid="beta-messages-open">
            <Trans i18n={i18n} i18nKey="legal:beta.open_messages" defaults="Les messages liés à vos rendez-vous sont ouverts (avec un compte personnel) : ce qui est échangé et combien de temps c’est gardé est décrit dans la <0>notice des comptes</0>."
              components={[notice]} />
          </li>
        )}
        {documents && (
          <li data-testid="beta-documents-open">
            <Trans i18n={i18n} i18nKey="legal:beta.open_documents" defaults="Mon Coffre et les dossiers partagés sont ouverts (avec un compte personnel) : ce qui est conservé, où et combien de temps est décrit dans la <0>notice des comptes</0>."
              components={[notice]} />
          </li>
        )}
        {assistant && (
          <li data-testid="beta-assistant-open">
            <Trans i18n={i18n} i18nKey="legal:beta.open_assistant" defaults="L’assistant citoyen est ouvert : aucune conversation n’est enregistrée ; le prestataire qui produit les réponses est indiqué dans la <0>notice des comptes</0>."
              components={[notice]} />
          </li>
        )}
        {errors && (
          <li data-testid="beta-errors-on">
            <Trans i18n={i18n} i18nKey="legal:beta.errors_on" defaults="Le suivi des erreurs techniques du site et des serveurs (Sentry, données stockées dans l’Union européenne) est actif : quand une erreur se produit, sa description est envoyée sans votre e-mail, votre adresse IP ni ce que vous tapez ; détails dans la <0>politique de confidentialité</0>."
              components={[<Link key="privacy" to="/politique-confidentialite" className="underline underline-offset-2" />]} />
          </li>
        )}
        {email && <li>{t('legal:beta.email', 'Si vous nous écrivez à {{email}}, votre message est reçu dans notre messagerie (Microsoft Outlook) et sert seulement à vous répondre.', { email })}</li>}
      </ul>
      {closed.length > 0 && (
        <p className="mt-3 text-sm leading-relaxed" data-testid="beta-closed">
          <Trans i18n={i18n} i18nKey="legal:beta.closed_list" defaults="Ne sont <strong>pas</strong> ouverts : {{list}}. Les passages de cette page qui les décrivent s’appliqueront à leur ouverture."
            values={{ list: listOf(closed, intl) }} />
        </p>
      )}
    </section>
  );
}
