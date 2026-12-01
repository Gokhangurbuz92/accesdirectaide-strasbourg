// @ts-nocheck
import { requireProStructureContext } from '../../_utils/auth.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { capabilityOpen, withCapability } from '../../_utils/capabilities.js';
import { closeEpisode, openEpisode, reopenEpisode, setEpisodeStatus } from '../../_services/casework.js';
import { intakeState, recordIntake } from '../../_services/casework-intake.js';
import { caseSections, correctObservation, linkAppointment, recordContact, recordDemarche, recordOutcome, saveGoal } from '../../_services/casework-plan.js';
import { createTask, desk, escalate, listTasks, stalledSituations, updateTask } from '../../_services/casework-tasks.js';
import { caseload, getPreferences, saveViews } from '../../_services/casework-caseload.js';

/**
 * R11 phase B — the case work of ADA Pro (api/_services/casework*.js hold every rule; pro/cases.js keeps the case itself, its notes and assignment).
 *   GET ?view=desk                                   « Mon bureau du jour » counters (null = not evaluable here)
 *   GET ?view=caseload&list=mine|to_assign|team|waiting|follow_up|in_progress|suspended|closed&kind=&q=&sort=&page=   the caseload
 *   GET ?view=tasks&list=mine|team|overdue|due_soon|waiting|citizen|partner|manager|done&page=                      « Tâches & suivi »
 *   GET ?view=stalled                                M10 stalled situations
 *   GET ?view=intake&appointment=<id>                the intake panel of an appointment
 *   GET ?view=sections&id=<caseId>                   the sections of a case (episodes, plan, interventions, démarches, documents, coordination, timeline, quality)
 *   GET ?view=prefs                                  saved views (codes only)
 *   POST { action: 'intake', appointmentId, … } | 'episode_open' | 'episode_status' | 'episode_close' | 'episode_reopen' | 'goal' | 'contact' | 'link_appointment'
 *        | 'demarche' | 'observation_correct' | 'task_create' | 'task_update' | 'escalate' | 'save_views'
 * Identifiers travel in the query or the body; no name, note or wording ever rides in an address.
 */
async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ctx = requireProStructureContext(req, res);
  if (!ctx) return undefined;
  const bodyOf = (out) => { const b = { ...out }; delete b.ok; delete b.status; return b; };
  const send = (out) => (out.ok === false ? res.status(out.status || 400).json({ error: out.code, message: out.message }) : res.status(out.status || 200).json(bodyOf(out)));
  const q = req.query || {};
  if (req.method === 'GET') {
    switch (String(q.view || '')) {
      case 'desk': return send(await desk(ctx, { agendaOpen: capabilityOpen('pro.agenda') }));
      case 'caseload': return send(await caseload(ctx, { view: q.list, kind: q.kind, q: q.q, sort: q.sort, page: q.page, pageSize: q.pageSize, assignee: q.assignee }));
      case 'tasks': return send(await listTasks(ctx, { view: q.list, page: q.page, pageSize: q.pageSize, sort: q.sort }));
      case 'stalled': return send(await stalledSituations(ctx));
      case 'intake': return send(await intakeState(q.appointment, ctx));
      case 'sections': return send(await caseSections(q.id, ctx));
      case 'prefs': return send(await getPreferences(ctx));
      default: return res.status(400).json({ error: 'INVALID_VIEW' });
    }
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const b = req.body || {};
  switch (b.action) {
    case 'intake': return send(await recordIntake(b.appointmentId, b, ctx));
    case 'episode_open': return send(await openEpisode(b.caseId, b, ctx));
    case 'episode_status': return send(await setEpisodeStatus(b.caseId, b.episodeId, String(b.status || ''), ctx));
    case 'episode_close': return send(await closeEpisode(b.caseId, b.episodeId, b, ctx));
    case 'episode_reopen': return send(await reopenEpisode(b.caseId, b.episodeId, b, ctx));
    case 'goal': return send(await saveGoal(b.caseId, b, ctx));
    case 'contact': return send(await recordContact(b.caseId, b, ctx));
    case 'link_appointment': return send(await linkAppointment(b.caseId, b.appointmentId, ctx));
    case 'demarche': return send(await recordDemarche(b.caseId, b, ctx));
    case 'observation_correct': return send(await correctObservation(b.caseId, b, ctx));
    case 'outcome': return send(await recordOutcome(b.caseId, b, ctx));   // R11-M: SERVICE_DELIVERED / GOAL_ACHIEVEMENT observed by the professional
    case 'task_create': return send(await createTask(b, ctx));
    case 'task_update': return send(await updateTask(b.taskId, b, ctx));
    case 'escalate': return send(await escalate(b.caseId, ctx));
    case 'save_views': return send(await saveViews(ctx, b.savedViews));
    default: return res.status(400).json({ error: 'INVALID_ACTION' });
  }
}

// outside the AIPD, HDS for an ESSMS — refused before authentication and any database access while pro.case_management is closed
export default withCapability('pro.case_management', withProRdvHandler('pro.casework', handler));
