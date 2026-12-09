// R11 phase D (addendum 02 §4) — handling an appointment request with the v2 actions: accept, reassign in the team, propose a transfer (social
// referral, nothing sent before the person's consent), ask a question, propose another slot (reserved), refuse with a MANDATORY structured reason
// and the standard sentence the person will read (+ a short additional explanation for « Autre » or when the standard one is not enough). The
// internal note is separate and never shown to the person. The server validates everything (src/lib/rdvRequestCatalogue.js); this panel only helps.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { proRdvClient, proRdvRequest } from '@/api/pro-rdv-client';
import { CLARIFICATION_CODES, EXTRA_TEXT_MAX, INTERNAL_NOTE_MAX, REFUSAL_CATALOGUE, REFUSAL_REASON_CODES_V2, REQUEST_ACTION_KINDS } from '@/lib/rdvRequestCatalogue';
import { actionLabel, allocationCodeLabel, explanationText, questionText, reasonLabel } from '@/lib/rdvRequestText';
import { socialReferralLabels } from '@/lib/socialReferralLabels';

// nosemgrep: node_insecure_random_generator -- idempotency key scoped server-side to the caller, uniqueness only
const newKey = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);
const field = 'w-full rounded-md border border-ada-line-strong bg-white px-2 py-1 text-sm text-ada-ink';

/**
 * @param {{ appointment: any, members: Array<{ id: string, label: string }>, services: Array<{ id: string, name: string }>, onDone: (message: string) => void, onCancel: () => void }} props
 */
export default function RequestActionsPanel({ appointment, members, services, onDone, onCancel }) {
  const { t } = useT('pro');
  const id = useId();
  const headingRef = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  useEffect(() => { headingRef.current?.focus(); }, []);
  const status = String(appointment.status || '');
  const kinds = REQUEST_ACTION_KINDS.filter((/** @type {any} */ k) => (k === 'REASSIGN_INTERNAL' ? true : ['requested', 'clarification_requested'].includes(status)) && !(k === 'REQUEST_CLARIFICATION' && status !== 'requested'));
  const [kind, setKind] = useState(kinds[0] || 'REASSIGN_INTERNAL');
  const [reason, setReason] = useState('');
  const [explanation, setExplanation] = useState('');
  const [insufficient, setInsufficient] = useState(false);
  const [question, setQuestion] = useState('');
  const [extra, setExtra] = useState('');
  const [note, setNote] = useState('');
  const [target, setTarget] = useState('');
  const [serviceId, setServiceId] = useState(appointment.serviceId || '');
  const [startAt, setStartAt] = useState('');
  const [receiverQuery, setReceiverQuery] = useState('');
  const [receivers, setReceivers] = useState(/** @type {Array<{ id: string, name: string, city?: string }>} */ ([]));
  const [receiver, setReceiver] = useState('');
  const [transferReasons, setTransferReasons] = useState(/** @type {string[]} */ ([]));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [key] = useState(newKey);
  const labels = useMemo(() => socialReferralLabels(t), [t]);
  const explanations = reason ? Object.keys(REFUSAL_CATALOGUE[/** @type {keyof typeof REFUSAL_CATALOGUE} */ (reason)] || {}) : [];
  const extraRequired = (kind === 'REFUSE' && (reason === 'OTHER' || insufficient)) || (kind === 'REQUEST_CLARIFICATION' && question === 'OTHER');

  const searchReceivers = async () => {
    setProblem('');
    try { const out = await proRdvRequest('/api/pro/social-referrals', { query: { receivers: receiverQuery || '*' } }); setReceivers(Array.isArray(out?.receivers) ? out.receivers : []); }
    catch (/** @type {any} */ e) { setProblem(e?.payload?.message || t('pro:request_actions.transfer_unavailable', 'L’orientation vers une autre structure n’est pas disponible pour le moment.')); }
  };

  const submit = async () => {
    setProblem('');
    /** @type {Record<string, unknown>} */
    const body = { id: appointment.id, kind, idempotencyKey: key, expectedStartAt: appointment.startAt || appointment.start_at, ...(note.trim() ? { internalNote: note } : {}) };
    if (kind === 'REFUSE') Object.assign(body, { reasonCode: reason, citizenExplanationCode: explanation, standardInsufficient: insufficient, ...(extra.trim() ? { citizenExtra: extra } : {}) });
    if (kind === 'REQUEST_CLARIFICATION') Object.assign(body, { questionCode: question, ...(extra.trim() ? { citizenExtra: extra } : {}) });
    if (kind === 'REASSIGN_INTERNAL') Object.assign(body, { targetProUserId: target, ...(serviceId && serviceId !== appointment.serviceId ? { serviceId } : {}) });
    if (kind === 'PROPOSE_SLOT') Object.assign(body, { startAt: startAt ? new Date(startAt).toISOString() : '' });
    if (kind === 'PROPOSE_TRANSFER') Object.assign(body, { toStructureId: receiver, transferReasonCodes: transferReasons });
    // client-side help only: the same rules are enforced by the server
    if (kind === 'REFUSE' && (!reason || !explanation)) return setProblem(t('pro:request_actions.refusal_required', 'Choisissez un motif et la phrase que la personne lira.'));
    if (extraRequired && !extra.trim()) return setProblem(t('pro:request_actions.extra_required', 'Ajoutez une courte explication pour la personne.'));
    setBusy(true);
    try {
      const out = await proRdvClient.allocation.action(body);
      onDone(out?.requiresCitizenConfirmation
        ? t('pro:request_actions.done_confirm', 'Action enregistrée : la personne doit confirmer le changement.')
        : t('pro:request_actions.done', 'Action enregistrée.'));
    } catch (/** @type {any} */ e) {
      const codes = Array.isArray(e?.payload?.codes) ? e.payload.codes.map((/** @type {any} */ c) => allocationCodeLabel(t, c)).join(', ') : '';
      setProblem(`${e?.payload?.message || t('pro:request_actions.failed', 'L’action n’a pas pu être enregistrée.')}${codes ? ` (${codes})` : ''}`);
    } finally { setBusy(false); }
  };

  return (
    <div role="group" aria-labelledby={`${id}-title`} aria-busy={busy || undefined} data-testid="pro-request-actions" className="w-full space-y-3 rounded-lg border border-ada-line-strong bg-ada-sunken p-3 text-sm text-ada-ink">
      <h3 id={`${id}-title`} ref={headingRef} tabIndex={-1} className="font-semibold focus:outline-none">{t('pro:request_actions.title', 'Traiter cette demande')}</h3>
      <fieldset className="space-y-1">
        <legend className="font-medium">{t('pro:request_actions.legend', 'Que souhaitez-vous faire ?')}</legend>
        {kinds.map((/** @type {any} */ k) => (
          <label key={k} className="flex min-h-11 items-start gap-2">
            <input type="radio" name={`${id}-kind`} value={k} checked={kind === k} onChange={() => { setKind(k); setProblem(''); }} className="mt-1 h-4 w-4" data-testid={`pro-request-kind-${k}`} />
            <span>{actionLabel(t, k)}</span>
          </label>
        ))}
      </fieldset>

      {kind === 'REFUSE' ? (
        <div className="space-y-2">
          <label className="block" htmlFor={`${id}-reason`}>{t('pro:request_actions.reason', 'Motif (obligatoire)')}</label>
          <select id={`${id}-reason`} className={field} value={reason} aria-required="true" onChange={(e) => { setReason(e.target.value); setExplanation(Object.keys(REFUSAL_CATALOGUE[/** @type {keyof typeof REFUSAL_CATALOGUE} */ (e.target.value)] || {})[0] || ''); }} data-testid="pro-request-reason">
            <option value="">{t('pro:request_actions.choose', 'Choisir…')}</option>
            {REFUSAL_REASON_CODES_V2.map((/** @type {any} */ c) => <option key={c} value={c}>{reasonLabel(t, c)}</option>)}
          </select>
          {explanations.length ? (
            <fieldset className="space-y-1">
              <legend className="font-medium">{t('pro:request_actions.explanation', 'Phrase que la personne lira')}</legend>
              {explanations.map((/** @type {any} */ c) => (
                <label key={c} className="flex min-h-11 items-start gap-2">
                  <input type="radio" name={`${id}-expl`} value={c} checked={explanation === c} onChange={() => setExplanation(c)} className="mt-1 h-4 w-4" />
                  <span>{explanationText(t, c)}</span>
                </label>
              ))}
            </fieldset>
          ) : null}
          {reason && reason !== 'OTHER' ? (
            <label className="flex min-h-11 items-start gap-2"><input type="checkbox" checked={insufficient} onChange={(e) => setInsufficient(e.target.checked)} className="mt-1 h-4 w-4" />
              <span>{t('pro:request_actions.insufficient', 'La phrase standard ne suffit pas : j’ajoute une explication')}</span></label>
          ) : null}
        </div>
      ) : null}

      {kind === 'REQUEST_CLARIFICATION' ? (
        <fieldset className="space-y-1">
          <legend className="font-medium">{t('pro:request_actions.question', 'Question posée à la personne')}</legend>
          {CLARIFICATION_CODES.map((/** @type {any} */ c) => (
            <label key={c} className="flex min-h-11 items-start gap-2">
              <input type="radio" name={`${id}-q`} value={c} checked={question === c} onChange={() => setQuestion(c)} className="mt-1 h-4 w-4" />
              <span>{questionText(t, c)}</span>
            </label>
          ))}
        </fieldset>
      ) : null}

      {kind === 'REFUSE' || kind === 'REQUEST_CLARIFICATION' ? (
        <div className="space-y-1">
          <label className="block font-medium" htmlFor={`${id}-extra`}>{extraRequired ? t('pro:request_actions.extra_label_required', 'Explication pour la personne (obligatoire)') : t('pro:request_actions.extra_label', 'Explication pour la personne (facultative)')}</label>
          <textarea id={`${id}-extra`} className={field} rows={3} maxLength={EXTRA_TEXT_MAX} value={extra} aria-required={extraRequired || undefined} aria-describedby={`${id}-extra-hint`} onChange={(e) => setExtra(e.target.value)} data-testid="pro-request-extra" />
          <p id={`${id}-extra-hint`} className="text-xs text-ada-ink-2">{t('pro:request_actions.extra_hint', 'Texte simple, sans détail de santé ni information personnelle. Il est chiffré et n’apparaît dans aucun e-mail.')}</p>
        </div>
      ) : null}

      {kind === 'REASSIGN_INTERNAL' ? (
        <div className="space-y-2">
          <label className="block" htmlFor={`${id}-target`}>{t('pro:request_actions.target', 'Personne de l’équipe')}</label>
          <select id={`${id}-target`} className={field} value={target} onChange={(e) => setTarget(e.target.value)} data-testid="pro-request-target">
            <option value="">{t('pro:request_actions.choose', 'Choisir…')}</option>
            {members.map((/** @type {any} */ m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          <label className="block" htmlFor={`${id}-service`}>{t('pro:request_actions.service', 'Service (un autre service demande l’accord de la personne)')}</label>
          <select id={`${id}-service`} className={field} value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            {services.map((/** @type {any} */ s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      ) : null}

      {kind === 'PROPOSE_SLOT' ? (
        <div className="space-y-1">
          <label className="block" htmlFor={`${id}-slot`}>{t('pro:request_actions.slot', 'Nouvel horaire (il sera réservé pour la personne)')}</label>
          <input id={`${id}-slot`} type="datetime-local" className={field} value={startAt} onChange={(e) => setStartAt(e.target.value)} data-testid="pro-request-slot" />
        </div>
      ) : null}

      {kind === 'PROPOSE_TRANSFER' ? (
        <div className="space-y-2">
          <p className="text-xs text-ada-ink-2">{t('pro:request_actions.transfer_hint', 'Une orientation est préparée : rien n’est transmis à l’autre structure tant que la personne n’a pas donné son accord dans son espace. Ce n’est pas un rendez-vous.')}</p>
          <div className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor={`${id}-rq`}>{t('pro:request_actions.receiver_search', 'Rechercher une structure')}</label>
            <input id={`${id}-rq`} className={field} value={receiverQuery} onChange={(e) => setReceiverQuery(e.target.value)} placeholder={t('pro:request_actions.receiver_search', 'Rechercher une structure')} />
            <Button size="sm" variant="outline" type="button" onClick={searchReceivers}>{t('pro:request_actions.search', 'Rechercher')}</Button>
          </div>
          {receivers.length ? (
            <select className={field} aria-label={t('pro:request_actions.receiver', 'Structure destinataire')} value={receiver} onChange={(e) => setReceiver(e.target.value)}>
              <option value="">{t('pro:request_actions.choose', 'Choisir…')}</option>
              {receivers.map((/** @type {any} */ r) => <option key={r.id} value={r.id}>{r.name}{r.city ? ` (${r.city})` : ''}</option>)}
            </select>
          ) : null}
          <fieldset className="space-y-1">
            <legend className="font-medium">{t('pro:request_actions.transfer_reasons', 'Motifs (1 à 3)')}</legend>
            {Object.entries(labels.reason).map(([code, label]) => (
              <label key={code} className="flex min-h-11 items-start gap-2">
                <input type="checkbox" className="mt-1 h-4 w-4" checked={transferReasons.includes(code)} disabled={!transferReasons.includes(code) && transferReasons.length >= 3}
                  onChange={(e) => setTransferReasons((cur) => (e.target.checked ? [...cur, code] : cur.filter((/** @type {any} */ x) => x !== code)))} />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
        </div>
      ) : null}

      {kind !== 'ACCEPT' ? (
        <div className="space-y-1">
          <label className="block font-medium" htmlFor={`${id}-note`}>{t('pro:request_actions.note', 'Note interne (jamais montrée à la personne)')}</label>
          <textarea id={`${id}-note`} className={field} rows={2} maxLength={INTERNAL_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      ) : null}

      {kind === 'REFUSE' && explanation ? (
        <div className="rounded-md border border-ada-line bg-white p-2" data-testid="pro-request-preview">
          <p className="text-xs font-medium text-ada-ink-2">{t('pro:appointments.refusal.preview', 'La personne lira :')}</p>
          <p>{explanationText(t, explanation)}</p>
          {extra.trim() ? <p className="mt-1 whitespace-pre-line">{extra.trim()}</p> : null}
        </div>
      ) : null}

      {problem ? <p role="alert" className="rounded-md border border-ada-danger/40 bg-ada-danger-soft px-2 py-1 text-ada-danger">{problem}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={kind === 'REFUSE' ? 'destructive' : 'default'} disabled={busy} onClick={submit} data-testid="pro-request-submit">{t('pro:request_actions.submit', 'Confirmer')}</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={onCancel}>{t('pro:request_actions.cancel', 'Fermer')}</Button>
      </div>
    </div>
  );
}
RequestActionsPanel.propTypes = {
  appointment: PropTypes.object.isRequired, members: PropTypes.array.isRequired, services: PropTypes.array.isRequired, onDone: PropTypes.func.isRequired, onCancel: PropTypes.func.isRequired,
};
