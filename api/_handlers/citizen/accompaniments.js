// @ts-nocheck
import { citizenHandler } from '../../_utils/citizen-handler.js';
import { citizenAccompaniments, citizenConfirm, citizenDecide, citizenGoalAnswer, citizenRequestOtherProfessional, citizenShareChange, citizenSharedChanges, citizenTask, citizenWithdraw, citizenWithdrawChange } from '../../_services/casework-citizen.js';
import { capabilityOpen, capabilityRefusal } from '../../_utils/capabilities.js';

/**
 * R11 phase B — « Mes accompagnements » (the person's side of the case work; api/_services/casework-citizen.js).
 *   GET → { accompaniments, narrative }
 *   POST { action: 'decide', episodeId, decision: 'accept' | 'refuse' } | { action: 'withdraw', episodeId } | { action: 'goal', caseId, goalKey, agreement, comment? }
 *        | { action: 'task', taskId, done } | { action: 'confirm', caseId, dimension, valueCode, goalKey?, episodeId? } | { action: 'other_professional', caseId }
 *        | R12.1 D1-§11B-13 (citizen.change_sharing, LAB prototype): { action: 'share_change', caseId, changes: [codes], confirm: true } | { action: 'withdraw_change', taskId }
 *          (GET then also carries { changeSharing: true, sharedChanges: { <caseId>: [...] } })
 * Refusing or withdrawing has no effect on any other service (said on the page and enforced: nothing else is touched).
 */
export default citizenHandler('accompaniments', ['GET', 'POST'], async (citizen, req) => {
  const changes = capabilityOpen('citizen.change_sharing');
  if (req.method === 'GET') {
    const out = await citizenAccompaniments(citizen.id);
    return changes && out.ok ? { ...out, changeSharing: true, sharedChanges: await citizenSharedChanges(citizen.id) } : out;
  }
  const b = req.body || {};
  if ((b.action === 'share_change' || b.action === 'withdraw_change') && !changes) return { ok: false, status: 503, ...capabilityRefusal('citizen.change_sharing') };
  switch (b.action) {
    case 'share_change': return citizenShareChange(citizen.id, b.caseId, b);
    case 'withdraw_change': return citizenWithdrawChange(citizen.id, b.taskId);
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
