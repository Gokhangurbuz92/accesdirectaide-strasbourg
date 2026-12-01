// @ts-nocheck
import { citizenHandler } from '../../_utils/citizen-handler.js';
import { citizenAccompaniments, citizenConfirm, citizenDecide, citizenGoalAnswer, citizenRequestOtherProfessional, citizenTask, citizenWithdraw } from '../../_services/casework-citizen.js';

/**
 * R11 phase B — « Mes accompagnements » (the person's side of the case work; api/_services/casework-citizen.js).
 *   GET → { accompaniments, narrative }
 *   POST { action: 'decide', episodeId, decision: 'accept' | 'refuse' } | { action: 'withdraw', episodeId } | { action: 'goal', caseId, goalKey, agreement, comment? }
 *        | { action: 'task', taskId, done } | { action: 'confirm', caseId, dimension, valueCode, goalKey?, episodeId? } | { action: 'other_professional', caseId }
 * Refusing or withdrawing has no effect on any other service (said on the page and enforced: nothing else is touched).
 */
export default citizenHandler('accompaniments', ['GET', 'POST'], async (citizen, req) => {
  if (req.method === 'GET') return citizenAccompaniments(citizen.id);
  const b = req.body || {};
  switch (b.action) {
    case 'decide': {
      const d = String(b.decision || '');
      if (!['accept', 'refuse'].includes(d)) return { ok: false, status: 400, code: 'INVALID_DECISION', message: 'Répondez par accepter ou refuser.' };
      return citizenDecide(citizen.id, b.episodeId, d === 'accept');
    }
    case 'withdraw': return citizenWithdraw(citizen.id, b.episodeId);
    case 'goal': return citizenGoalAnswer(citizen.id, b.caseId, b);
    case 'task': return citizenTask(citizen.id, b.taskId, b.done === true);
    case 'confirm': return citizenConfirm(citizen.id, b.caseId, b);
    case 'other_professional': return citizenRequestOtherProfessional(citizen.id, b.caseId);
    default: return { ok: false, status: 400, code: 'INVALID_ACTION', message: 'Action inconnue.' };
  }
});
