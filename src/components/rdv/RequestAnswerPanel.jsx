// R11 phase D (addendum 02 §4) — what the PERSON reads about the structure's answer to their request, in « Mes rendez-vous »: the state, the standard
// explanation (and the structure's short additional text, when there is one), the question asked, the proposed time, the transfer proposal (which is
// not an appointment and is decided in « Mes orientations sociales »), the next step, and the buttons to accept or decline a proposal.
import { useState } from 'react';
import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { formatDate, useT } from '@/i18n';
import { citizenApi } from '@/lib/citizenApi';
import { explanationText, nextStepText, questionText, stateLabel } from '@/lib/rdvRequestText';

/** @param {{ appointment: any, onChanged: (message: string) => void, onProblem: (message: string) => void }} props */
export default function RequestAnswerPanel({ appointment, onChanged, onProblem }) {
  const { t } = useT('booking');
  const [busy, setBusy] = useState(false);
  const r = appointment.request;
  const next = nextStepText(t, appointment.state);
  if (!r && !next) return null;
  const answer = async (/** @type {'ACCEPT' | 'DECLINE'} */ response) => {
    setBusy(true);
    try {
      await citizenApi.respondToProposal(appointment.id, response);
      onChanged(response === 'ACCEPT' ? t('booking:request.answer_accepted', 'Votre réponse est enregistrée : la proposition est acceptée.') : t('booking:request.answer_declined', 'Votre réponse est enregistrée : la proposition est refusée.'));
    } catch (/** @type {any} */ err) { onProblem(err?.message || t('booking:request.answer_failed', 'Votre réponse n’a pas pu être enregistrée. Réessayez.')); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-1 rounded-md border border-ada-info/40 bg-ada-info-soft p-2 text-ada-ink" data-testid="rdv-request-answer">
      {stateLabel(t, appointment.state) ? <p className="font-medium">{stateLabel(t, appointment.state)}</p> : null}
      {r?.kind === 'REFUSE' ? <p data-testid="rdv-request-explanation">{explanationText(t, r.explanationCode)}</p> : null}
      {r?.kind === 'REQUEST_CLARIFICATION' ? <p data-testid="rdv-request-question">{questionText(t, r.questionCode)}</p> : null}
      {r?.extra ? <p className="whitespace-pre-line" lang="fr" dir="auto" data-testid="rdv-request-extra">{t('booking:request.structure_says', 'Précision de la structure :')} {r.extra}</p> : null}
      {r?.kind === 'PROPOSE_SLOT' && r.proposedStartAt ? <p>{t('booking:request.proposed_time', 'Horaire proposé : {{when}}', { when: formatDate(new Date(r.proposedStartAt), { dateStyle: 'full', timeStyle: 'short', timeZone: 'Europe/Paris' }) })}</p> : null}
      {next ? <p>{next}</p> : null}
      {r?.transfer ? <p><Link className="underline" to="/compte/orientations-sociales">{t('booking:request.see_orientation', 'Voir et décider dans Mes orientations sociales')}</Link></p> : null}
      {r?.canRespond ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={busy} onClick={() => answer('ACCEPT')} data-testid="rdv-request-accept">{appointment.state === 'CLARIFICATION_REQUESTED' ? t('booking:request.continue', 'C’est fait / je confirme ma demande') : t('booking:request.accept', 'Accepter la proposition')}</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => answer('DECLINE')} data-testid="rdv-request-decline">{appointment.state === 'CLARIFICATION_REQUESTED' ? t('booking:request.withdraw', 'Retirer ma demande') : t('booking:request.decline', 'Refuser la proposition')}</Button>
        </div>
      ) : null}
    </div>
  );
}
RequestAnswerPanel.propTypes = { appointment: PropTypes.object.isRequired, onChanged: PropTypes.func.isRequired, onProblem: PropTypes.func.isRequired };
