// R11 phase D (D3 M04) — the person's waiting-list entries in « Mes rendez-vous »: their state, an OFFER (a slot reserved for them until a deadline)
// to accept or decline (declining can keep their place), and leaving the list. The rules are shown as they are applied by the server.
import { useCallback, useEffect, useId, useState } from 'react';
import PropTypes from 'prop-types';
import { Button } from '@/components/ui/button';
import { formatDate, useT } from '@/i18n';
import { citizenApi } from '@/lib/citizenApi';

const at = (/** @type {unknown} */ v) => (v ? formatDate(new Date(String(v)), { dateStyle: 'full', timeStyle: 'short', timeZone: 'Europe/Paris' }) : '');

/** @param {{ onChanged: (message: string) => void, onProblem: (message: string) => void }} props */
export default function WaitlistPanel({ onChanged, onProblem }) {
  const { t } = useT('booking');
  const id = useId();
  const [entries, setEntries] = useState(/** @type {any[]} */ ([]));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // R11-H (AUD-209): a failed load is said (an OFFERED slot must not silently disappear); a closed or absent waiting list (503 / 404) stays hidden
  const load = useCallback(async () => {
    try { const out = await citizenApi.myWaitlist(); setEntries(Array.isArray(out?.entries) ? out.entries : []); setFailed(false); }
    catch (/** @type {any} */ err) { setEntries([]); setFailed(![404, 503].includes(Number(err?.status)) && err?.code !== 'CAPABILITY_NOT_OPEN'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  if (failed) {
    return (
      <div role="alert" className="rounded-md border border-ada-warning/40 bg-ada-warning-soft p-3 text-sm text-ada-ink" data-testid="rdv-waitlist-failed">
        <p>{t('booking:waitlist.load_failed', 'Impossible de charger vos listes d’attente pour le moment. Réessayez dans un instant.')}</p>
        <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => load()}>{t('booking:waitlist.retry', 'Réessayer')}</Button>
      </div>
    );
  }
  if (!entries.length) return null;
  const run = async (/** @type {() => Promise<unknown>} */ task, /** @type {string} */ done) => {
    setBusy(true);
    try { await task(); onChanged(done); await load(); } catch (/** @type {any} */ err) { onProblem(err?.message || t('booking:waitlist.failed', 'Votre réponse n’a pas pu être enregistrée. Réessayez.')); } finally { setBusy(false); }
  };
  const status = (/** @type {string} */ s) => ({ OPEN: t('booking:waitlist.status.OPEN', 'En attente d’un créneau'), OFFERED: t('booking:waitlist.status.OFFERED', 'Un créneau vous est proposé'),
    ACCEPTED: t('booking:waitlist.status.ACCEPTED', 'Créneau accepté'), DECLINED: t('booking:waitlist.status.DECLINED', 'Proposition refusée'), EXPIRED: t('booking:waitlist.status.EXPIRED', 'Inscription expirée'),
    CANCELLED: t('booking:waitlist.status.CANCELLED', 'Inscription retirée') }[s] || s);
  return (
    <section aria-labelledby={`${id}-h`} className="space-y-2" data-testid="rdv-waitlist">
      <h2 id={`${id}-h`} className="text-lg font-semibold text-ada-ink">{t('booking:waitlist.title', 'Mes listes d’attente')}</h2>
      <p className="text-sm text-ada-ink-2">{t('booking:waitlist.rules', 'Les créneaux libérés sont proposés dans l’ordre d’inscription. Un créneau proposé est réservé pour vous jusqu’à l’heure indiquée ; sans réponse, il est libéré et vous gardez votre place.')}</p>
      <ul className="space-y-2">
        {entries.map((e) => (
          <li key={e.id} className="rounded-md border border-ada-line bg-white p-3 text-sm text-ada-ink">
            <p><span lang="fr" dir="auto">{e.structure?.name}</span> — <span lang="fr" dir="auto">{e.service}</span> — <strong>{status(e.status)}</strong></p>
            {e.offer ? <p>{t('booking:waitlist.offer', 'Créneau proposé : {{when}}. Répondez avant le {{deadline}}.', { when: at(e.offer.startAt), deadline: at(e.offer.expiresAt) })}</p> : null}
            <div className="mt-1 flex flex-wrap gap-2">
              {e.status === 'OFFERED' ? (
                <>
                  <Button type="button" size="sm" disabled={busy} onClick={() => run(() => citizenApi.answerWaitlist(e.id, 'ACCEPT'), t('booking:waitlist.accepted', 'Créneau accepté : il apparaît dans vos rendez-vous.'))}>{t('booking:waitlist.accept', 'Accepter ce créneau')}</Button>
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run(() => citizenApi.answerWaitlist(e.id, 'DECLINE', true), t('booking:waitlist.declined_stay', 'Créneau refusé : vous gardez votre place sur la liste.'))}>{t('booking:waitlist.decline_stay', 'Refuser et garder ma place')}</Button>
                </>
              ) : null}
              {['OPEN', 'OFFERED'].includes(e.status) ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run(() => citizenApi.cancelWaitlist(e.id), t('booking:waitlist.left', 'Vous n’êtes plus sur cette liste d’attente.'))}>{t('booking:waitlist.leave', 'Quitter la liste')}</Button> : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
WaitlistPanel.propTypes = { onChanged: PropTypes.func.isRequired, onProblem: PropTypes.func.isRequired };
