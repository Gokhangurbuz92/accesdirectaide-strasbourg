// @ts-nocheck
import { useT } from '@/i18n';
import { useFalc } from '@/contexts/FalcContext';
import EmergencyNumbers from '@/components/help/EmergencyNumbers';
import { formatDueDate } from './dueDate.js';

const CNIL_URL = 'https://www.cnil.fr';

/** the FALC draft of this notice (French whatever the interface language, like src/components/FalcPageDraft.jsx; not yet proofread by readers) */
export const FALC_ABSENCE_LINES = Object.freeze([
  'Une seule personne s’occupe d’AccesDirectAide.',
  'En ce moment, cette personne ne peut pas vous répondre.',
  'Votre demande est bien gardée.',
  'Pour vos données personnelles, la loi donne une date limite.',
  'La date limite est écrite plus haut.',
  'Urgence : appelez un numéro de la liste.',
  'Vous pouvez aussi écrire à la CNIL.',
]);

/**
 * R12 S2 (support AIPD risk S2; CR-01 C3 « ne pas promettre une disponibilité inexistante ») — what the support and rights-request forms say while the single
 * operator is away (absence recorded by him) or behind (a rights request is overdue): the request is still recorded; the legal one-month deadline still
 * applies (its date); urgent situations go to the emergency numbers the site already lists; a complaint can be lodged with the CNIL at any time (art. 77).
 * Nothing is shown when the operator is available and on time. `availability` comes from GET /api/support or GET /api/auth/delete-account.
 * @param {{ availability?: { absence?: { until: string, planned: boolean } | null, dueAt?: string, dueBeforeReturn?: boolean, delayed?: boolean } | null, testid?: string }} props
 */
export default function OperatorAvailabilityNotice({ availability, testid = 'operator-availability' }) {
  const { t } = useT('contact');
  const { isFalcEnabled } = useFalc();
  if (!availability || (!availability.absence && !availability.delayed)) return null;
  const a = availability.absence;
  const date = a ? formatDueDate(`${a.until}T12:00:00Z`) : '';
  const due = formatDueDate(availability.dueAt);
  // the answer is PROMISED by a date only when the operator will be back before it and is not behind; otherwise the date is said as what is owed
  const promise = a && !availability.dueBeforeReturn && !availability.delayed;
  const titleId = `${testid}-title`;
  return (
    <section aria-labelledby={titleId} data-testid={testid} data-state={a ? (a.planned ? 'planned' : 'unplanned') : 'delayed'} className="space-y-2 rounded-lg border border-ada-warning/40 bg-ada-warning-soft p-3 text-sm text-ada-ink">
      <h2 id={titleId} className="text-base font-semibold">{a ? t('contact:availability.absent_title', 'L’exploitant d’AccesDirectAide est absent') : t('contact:availability.delayed_title', 'Nos réponses ont du retard')}</h2>
      <p>{a ? (a.planned ? t('contact:availability.absent_planned', 'AccesDirectAide est exploité par une seule personne. Elle est absente jusqu’au {{date}} inclus.', { date })
        : t('contact:availability.absent_unplanned', 'AccesDirectAide est exploité par une seule personne. Elle est indisponible au moins jusqu’au {{date}}.', { date }))
        : t('contact:availability.delayed', 'AccesDirectAide est exploité par une seule personne. Certaines demandes n’ont pas reçu de réponse dans le délai prévu.')}</p>
      <p>{t('contact:availability.recorded', 'Votre demande est quand même enregistrée, avec une référence.')}</p>
      {due ? <p data-testid={`${testid}-due`}>{promise ? t('contact:availability.legal_due_promise', 'Pour une demande sur vos données personnelles, le délai légal d’un mois s’applique toujours : la réponse vous sera donnée au plus tard le {{due}}.', { due })
        : t('contact:availability.legal_due_owed', 'Pour une demande sur vos données personnelles, le délai légal d’un mois s’applique toujours : la réponse est due au plus tard le {{due}}. S’il n’est pas respecté, vous pouvez saisir la CNIL.', { due })}</p> : null}
      <p>{t('contact:availability.urgent', 'En cas d’urgence, n’attendez pas notre réponse : appelez l’un de ces numéros.')}</p>
      <EmergencyNumbers testid={`${testid}-emergency`} />
      <p>{t('contact:availability.cnil', 'Vous pouvez à tout moment adresser une réclamation à la CNIL au sujet de vos données personnelles (RGPD, article 77) :')}{' '}
        <a href={CNIL_URL} className="font-medium underline underline-offset-2" dir="ltr">{new URL(CNIL_URL).host}</a></p>
      {isFalcEnabled ? (
        <div lang="fr" dir="ltr" className="rounded border border-ada-line bg-ada-surface p-2 text-lg leading-8" data-testid={`${testid}-falc`}>
          <p className="text-sm font-semibold">{t('contact:availability.falc_label', 'Facile à lire (brouillon, pas encore relu par des lecteurs)')}</p>
          {FALC_ABSENCE_LINES.map((l) => <p key={l}>{l}</p>)}
        </div>
      ) : null}
    </section>
  );
}
