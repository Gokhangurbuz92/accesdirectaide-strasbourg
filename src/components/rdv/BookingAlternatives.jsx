// R11 phase D (addendum 02 §3, D2-§3-07, D3 M04) — when no slot can be booked, the TRUTHFUL alternatives the server found: the next day with a real
// free slot, the structure's opt-in waiting list (never a promise of a slot), the structure's own contact (the non-digital route), and the verified
// services the structure itself recommends. Nothing here is invented on the screen.
import { useId, useState } from 'react';
import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import { formatDate, useT } from '@/i18n';
import { citizenApi } from '@/lib/citizenApi';
import { WAITLIST_NOTICE_CURRENT, WAITLIST_NOTICE_TEXTS } from '@/config/waitlistNotice';

/** @param {{ alternatives: any, structureSlug: string, serviceId: string }} props */
export default function BookingAlternatives({ alternatives, structureSlug, serviceId }) {
  const { t } = useT('booking');
  const id = useId();
  const [optIn, setOptIn] = useState(false);
  const [joined, setJoined] = useState(Boolean(alternatives?.waitlist?.joined));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  if (!alternatives) return null;
  // the information text of the version the server records with the sign-up (src/config/waitlistNotice.js; an unknown id falls back to the current text)
  const version = alternatives.waitlist?.noticeVersion && WAITLIST_NOTICE_TEXTS[alternatives.waitlist.noticeVersion] ? alternatives.waitlist.noticeVersion : WAITLIST_NOTICE_CURRENT;
  const notice = { version, ...WAITLIST_NOTICE_TEXTS[version] };
  const join = async () => {
    if (!optIn) { setProblem(t('booking:alternatives.optin_required', 'Cochez la case pour vous inscrire sur la liste d’attente.')); return; }
    setBusy(true); setProblem('');
    try { await citizenApi.joinWaitlist(structureSlug, serviceId); setJoined(true); }
    catch (/** @type {any} */ err) { setProblem(err?.message || t('booking:alternatives.join_failed', 'L’inscription n’a pas pu être enregistrée.')); }
    finally { setBusy(false); }
  };
  return (
    <section aria-labelledby={`${id}-h`} className="space-y-3 rounded-lg border border-ada-line bg-ada-sunken p-4 text-sm text-ada-ink" data-testid="booking-alternatives">
      <h3 id={`${id}-h`} className="font-semibold">{alternatives.noEligibleProfessional ? t('booking:alternatives.title_none', 'Ce service ne peut pas être réservé en ligne pour le moment') : t('booking:alternatives.title', 'Pas de créneau sur cette période : autres possibilités')}</h3>
      {alternatives.nextAvailableDay ? <p data-testid="booking-alternatives-next">{t('booking:alternatives.next_day', 'Prochain jour avec un créneau libre : {{day}}. Utilisez « 14 jours suivants » pour y aller.', { day: formatDate(`${alternatives.nextAvailableDay}T12:00:00Z`, { weekday: 'long', day: 'numeric', month: 'long' }) })}</p> : null}
      {alternatives.waitlist?.available ? (
        <div className="space-y-2 rounded-md border border-ada-line bg-white p-3">
          <p className="font-medium">{t('booking:alternatives.waitlist_title', 'Liste d’attente')}</p>
          <p data-testid="booking-waitlist-notice" data-notice-version={notice.version}>{t(notice.key, notice.fr, { hours: alternatives.waitlist.offerHours || 48 })}</p>
          {joined ? <p role="status" className="text-ada-success">{t('booking:alternatives.joined', 'Vous êtes inscrit(e) sur la liste d’attente. Suivi dans Mes rendez-vous.')}</p> : (
            <>
              <label className="flex min-h-11 items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} aria-describedby={problem ? `${id}-err` : undefined} />
                <span>{t('booking:alternatives.optin', 'Je souhaite être inscrit(e) sur la liste d’attente de ce service (je peux la quitter à tout moment).')}</span></label>
              <button type="button" disabled={busy} onClick={join} className="rounded-lg border border-ada-action/60 px-4 py-2 font-medium text-ada-action hover:bg-ada-action-soft disabled:opacity-50" data-testid="booking-waitlist-join">{t('booking:alternatives.join', 'M’inscrire')}</button>
            </>
          )}
          {problem ? <p id={`${id}-err`} role="alert" className="text-ada-danger">{problem}</p> : null}
        </div>
      ) : null}
      <p>{alternatives.contact?.phone
        ? t('booking:alternatives.contact_phone', 'Vous pouvez aussi appeler la structure ({{phone}}) ou vous présenter à l’accueil : elle peut vous inscrire ou vous recevoir sans démarche en ligne.', { phone: alternatives.contact.phone })
        : t('booking:alternatives.contact', 'Vous pouvez aussi contacter la structure ou vous présenter à l’accueil : elle peut vous recevoir sans démarche en ligne.')}</p>
      {alternatives.external?.length ? (
        <div>
          <p>{t('booking:alternatives.external', 'Services vérifiés recommandés par la structure :')}</p>
          <ul className="list-disc ps-5">{alternatives.external.map((/** @type {any} */ e) => <li key={e.slug}><Link className="underline" to={`/rdv/${encodeURIComponent(e.slug)}`} lang="fr" dir="auto">{e.name}</Link>{e.city ? ` (${e.city})` : ''}</li>)}</ul>
        </div>
      ) : null}
    </section>
  );
}
BookingAlternatives.propTypes = { alternatives: PropTypes.object, structureSlug: PropTypes.string.isRequired, serviceId: PropTypes.string.isRequired };
