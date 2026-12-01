// @ts-nocheck
import { Link } from 'react-router-dom';
import { formatDate, useT } from '@/i18n';
import { appointmentPreparation } from '@/lib/appointmentPrep';

const FR = { lang: 'fr', dir: 'ltr' };
const when = (d) => formatDate(d, { dateStyle: 'full', timeStyle: 'short' });

/**
 * R11-E (directive 03 §3.4, M05; D3-§3.4-01) — « Préparer mon rendez-vous », a disclosure in each upcoming appointment of « Mes rendez-vous »: the objective
 * (the service chosen), date and modality, place (and whether ADA verified it) with a map, accessibility as declared by the place, documents (not
 * published by the structures today: ask them), how to move or cancel and until when, and how to reach the structure otherwise. Built only from the
 * appointment the server returned (src/lib/appointmentPrep.js); asks for nothing and shows no personal or medical information.
 * @param {{ appointment: any, onWrite?: () => void }} props
 */
export default function AppointmentPreparation({ appointment, onWrite }) {
  const { t } = useT('journey');
  const p = appointmentPreparation(appointment);
  if (!p) return null;
  return (
    <details className="rounded-md border border-ada-line bg-ada-sunken p-3" data-testid="rdv-prep">
      <summary className="min-h-11 cursor-pointer font-semibold text-ada-ink">{t('journey:prep.title', 'Préparer mon rendez-vous')}</summary>
      <ul className="mt-2 space-y-2 text-sm text-ada-ink-2">
        {p.objective ? <li data-testid="rdv-prep-objective"><strong className="text-ada-ink">{t('journey:prep.objective', 'Pour quoi :')}</strong> <span {...FR}>{p.objective}</span></li> : null}
        <li><strong className="text-ada-ink">{t('journey:prep.when', 'Quand :')}</strong> {when(p.startsAt)}{appointment.state === 'REQUESTED' ? ` — ${t('journey:prep.requested', 'demande pas encore acceptée par la structure')}` : ''}</li>
        {p.video ? <li>{t('journey:prep.video', 'En visio : la salle ouvre peu avant l’heure, depuis cette page. Prévoyez un endroit calme et votre accord pour la visio.')}</li> : null}
        {p.place ? (
          <li data-testid="rdv-prep-place"><strong className="text-ada-ink">{t('journey:prep.where', 'Où :')}</strong> <span {...FR}>{p.place.address}</span>
            {p.place.verified ? null : <span> {t('journey:prep.unverified', '(adresse pas encore vérifiée : confirmez-la auprès de la structure)')}</span>}{' '}
            <a href={p.place.map} target="_blank" rel="noopener noreferrer" className="font-medium text-ada-link underline">{t('journey:prep.map', 'Voir sur une carte (OpenStreetMap)')}<span className="sr-only">{t('journey:new_window', ' (nouvelle fenêtre)')}</span></a>
            <span className="block">{t('journey:prep.transport', 'Pour le trajet en transports en commun, utilisez le calculateur de votre réseau de transport : AccesDirectAide ne donne pas d’horaires.')}</span>
          </li>
        ) : null}
        {p.access ? <li data-testid="rdv-prep-access"><strong className="text-ada-ink">{t('journey:prep.access', 'Accessibilité :')}</strong> {p.access === 'step_free'
          ? t('journey:prep.step_free', 'accessible aux personnes à mobilité réduite, selon la structure.')
          : t('journey:prep.access_unknown', 'non renseignée. Si vous avez besoin d’un aménagement, prévenez la structure avant le rendez-vous.')}</li> : null}
        <li data-testid="rdv-prep-documents"><strong className="text-ada-ink">{t('journey:prep.documents', 'Documents :')}</strong> {t('journey:prep.documents_unknown', 'la structure n’a pas publié de liste. Demandez-lui quels papiers apporter ; n’envoyez pas d’information de santé par message.')}</li>
        <li data-testid="rdv-prep-change"><strong className="text-ada-ink">{t('journey:prep.change', 'Si vous ne pouvez pas venir :')}</strong>{' '}
          {p.canMove && p.moveUntil ? t('journey:prep.move_until', 'vous pouvez déplacer le rendez-vous jusqu’au {{until}}.', { until: when(p.moveUntil) }) : t('journey:prep.no_move', 'le rendez-vous ne peut plus être déplacé en ligne.')}{' '}
          {p.canCancel ? t('journey:prep.cancel', 'Vous pouvez aussi l’annuler ici : le créneau est libéré pour quelqu’un d’autre.') : null}</li>
        <li><strong className="text-ada-ink">{t('journey:prep.contact', 'Autre moyen de contact :')}</strong>{' '}
          <button type="button" className="font-medium text-ada-link underline" onClick={onWrite}>{t('journey:prep.write', 'écrire à la structure')}</button>
          {appointment.structure?.slug ? <>{' · '}<Link to={`/structures/${appointment.structure.slug}`} className="font-medium text-ada-link underline">{t('journey:prep.structure_page', 'téléphone et adresse sur sa fiche')}</Link></> : null}</li>
      </ul>
    </details>
  );
}
