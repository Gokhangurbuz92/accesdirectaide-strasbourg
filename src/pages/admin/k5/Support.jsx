// @ts-nocheck
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/api/client';
import { useK5, explain } from './helpers.js';
import { Status, Field } from './ui.jsx';
import RequestDeadlines from './RequestDeadlines.jsx';   // R12 S2: deadlines, art. 12(3) extension, absence
import { useT, formatDateTime } from '@/i18n';
import MailSuppression from './MailSuppression.jsx';

/**
 * PKG-5 / A19 — support requests (/admin/support): read (MFA), take, answer, close with a note. No dossier, case or document is reachable from here.
 * R12.2 (0072): a probable duplicate (same account, same category, similar text, still open) and the other open requests of the same account are shown.
 * R11 (0067): where the server says « tickets » (capability support.tickets open + migration 0067), each request also shows its reference, priority,
 * queue, independent routing (a complaint about the person's current professional: handled by the platform only) and its thread (internal notes and
 * replies sent through the contact the person left). Otherwise the page is the 0026 queue.
 */
export default function AdminSupport() {
  const { t } = useT('admin');
  const CAT = { ACCOUNT: t('admin:k5.support.cat.account', 'Compte'), BOOKING: t('admin:k5.support.cat.booking', 'Rendez-vous'), CONTENT: t('admin:k5.support.cat.content', 'Contenu'), PRIVACY: t('admin:k5.support.cat.privacy', 'Données personnelles'), ACCESSIBILITY: t('admin:k5.support.cat.accessibility', 'Accessibilité'), OTHER: t('admin:k5.support.cat.other', 'Autre'),
    COMPLAINT: t('admin:k5.support.cat.complaint', 'Réclamation'), CORRECTION: t('admin:k5.support.cat.correction', 'Correction d’une information'), SECURITY: t('admin:k5.support.cat.security', 'Sécurité'), TECHNICAL: t('admin:k5.support.cat.technical', 'Problème technique') };
  const ST = { OPEN: t('admin:k5.support.status.open', 'Nouvelle'), IN_PROGRESS: t('admin:k5.support.status.in_progress', 'En cours'), ANSWERED: t('admin:k5.support.status.answered', 'Répondue'), CLOSED: t('admin:k5.support.status.closed', 'Close'),
    AWAITING_REQUESTER: t('admin:k5.support.status.awaiting', 'En attente de la personne'), ESCALATED: t('admin:k5.support.status.escalated', 'Transmise (escalade)') };
  const PR = { LOW: t('admin:k5.support.priority.low', 'Basse'), NORMAL: t('admin:k5.support.priority.normal', 'Normale'), HIGH: t('admin:k5.support.priority.high', 'Haute'), URGENT: t('admin:k5.support.priority.urgent', 'Urgente') };
  const ROLE = { SUPPORT: t('admin:k5.support.role.support', 'Support'), PRIVACY: t('admin:k5.support.role.privacy', 'Protection des données'), SECURITY: t('admin:k5.support.role.security', 'Sécurité'), ACCESSIBILITY: t('admin:k5.support.role.accessibility', 'Accessibilité'), CONTENT: t('admin:k5.support.role.content', 'Contenus') };
  const k = useK5('support'); const [note, setNote] = useState({});
  const [thread, setThread] = useState({}); const [draft, setDraft] = useState({});
  const tickets = k.data?.tickets === true;
  const openThread = async (id) => {
    try { const out = await apiClient.admin.k5(`support?thread=${encodeURIComponent(id)}`); setThread((x) => ({ ...x, [id]: out.messages || [] })); }
    catch (e) { setThread((x) => ({ ...x, [id]: { error: explain(e) } })); }
  };
  const addMessage = async (id, visibility) => {
    const out = await k.act({ id, message: { visibility, body: draft[id] || '' } }, visibility === 'REPLY' ? t('admin:k5.support.reply_recorded', 'Réponse enregistrée dans le fil.') : t('admin:k5.support.note_recorded', 'Note interne ajoutée.'));
    if (out) { setDraft((x) => ({ ...x, [id]: '' })); await openThread(id); }
  };
  return (
    <div className="space-y-4 p-4" data-testid="admin-support">
      <h1 className="text-2xl font-bold">{t('admin:k5.support.title', 'Demandes d’aide')}</h1>
      <p className="text-sm text-slate-700">{t('admin:k5.support.intro', 'Les demandes « données personnelles » sont à traiter dans la console de protection des données. Aucune information de dossier n’est accessible depuis le support.')}</p>
      {tickets ? <p className="text-sm text-slate-700">{t('admin:k5.support.tickets_intro', 'Suivi détaillé actif : priorité, file, fil de messages. Aucun délai de réponse n’est promis à la personne ; une réclamation « traitement indépendant » n’est jamais transmise à la structure concernée.')}</p> : null}
      <Status msg={k.msg} problem={k.problem || k.error} id="admin-support" />
      <RequestDeadlines />
      {k.error ? <button type="button" className="rounded border px-3 py-1 text-sm underline" data-testid="admin-support-retry" onClick={k.load}>{t('admin:k5.support.retry', 'Réessayer')}</button> : null}
      <ul className="space-y-3">
        {(k.data?.requests || []).map((r) => (
          <li key={r.id} className="space-y-2 rounded border p-3 text-sm" data-testid="admin-support-request">
            <p className="font-semibold">{tickets && r.reference ? `${r.reference} — ` : ''}{CAT[r.category] || r.category} — {ST[r.status] || r.status} — {formatDateTime(r.createdAt)}{r.assignedTo ? t('admin:k5.support.assigned', ' — suivie par {{who}}', { who: r.assignedTo }) : ''}</p>
            {tickets ? <p data-testid="admin-support-ticket-meta">{t('admin:k5.support.meta', 'Priorité : {{p}} · File : {{q}}', { p: PR[r.priority] || r.priority, q: r.assigneeRole ? (ROLE[r.assigneeRole] || r.assigneeRole) : '—' })}{r.reopenedAt ? t('admin:k5.support.reopened', ' · rouverte le {{d}}', { d: formatDateTime(r.reopenedAt) }) : ''}{r.followUpAt ? t('admin:k5.support.follow_up', ' · à revoir le {{d}}', { d: formatDateTime(r.followUpAt) }) : ''}</p> : null}
            {r.routedTo === 'PRIVACY_CONSOLE' ? <p className="text-amber-800">{t('admin:k5.support.privacy_console', 'À traiter dans la console de protection des données.')}</p> : null}
            {r.routedTo === 'PLATFORM_ONLY' ? <p className="font-medium text-amber-800" data-testid="admin-support-independent">{t('admin:k5.support.independent', 'Traitement indépendant : la réclamation concerne le professionnel qui suit la personne. Ne rien transmettre à sa structure ; répondre par le contact laissé.')}</p> : null}
            {/* R12.2 D4-§24-01 (0072): the same signed-in account repeated an open request (it confirmed it is a new one) / has other open requests */}
            {r.duplicateOfReference ? <p className="font-medium text-ada-warning" data-testid="admin-support-duplicate">{t('admin:k5.support.duplicate_of', 'Doublon probable de la demande {{reference}} (même compte, même type, texte proche) : la personne a confirmé qu’il s’agit d’une autre demande.', { reference: r.duplicateOfReference })}</p> : null}
            {r.sameRequesterOpen > 0 ? <p data-testid="admin-support-same-requester">{t('admin:k5.support.same_requester', { count: r.sameRequesterOpen, defaultValue_one: 'Le même compte a {{count}} autre demande ouverte.', defaultValue_other: 'Le même compte a {{count}} autres demandes ouvertes.' })}</p> : null}
            <p className="whitespace-pre-wrap">{r.message ?? t('admin:k5.support.unreadable', '(illisible)')}</p>
            {r.contact ? <p>{t('admin:k5.support.contact', 'Contact : {{contact}}', { contact: r.contact })}</p> : null}
            {/* R12.1 D4-§24-01: fixed help pages by category (api/_services/support.js SUPPORT_HELP_PATHS) — suggestions for the agent, never sent by themselves */}
            {r.helpPaths?.length ? <p data-testid="admin-support-help-paths">{t('admin:k5.support.help_paths', 'Pages d’aide à proposer :')}{' '}
              {r.helpPaths.map((p, i) => <span key={p}>{i ? ', ' : ''}<a className="underline" href={p} target="_blank" rel="noopener noreferrer"><code>{p}</code></a></span>)}</p> : null}
            <Field id={`sup-${r.id}`} label={t('admin:k5.support.note_label', 'Réponse / traitement (note interne)')} value={note[r.id] || ''} onChange={(v) => setNote((x) => ({ ...x, [r.id]: v }))} rows={2} />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={k.busy} onClick={() => k.act({ id: r.id, status: 'IN_PROGRESS', assignToMe: true }, t('admin:k5.support.taken', 'Demande prise en charge.'))}>{t('admin:k5.support.take', 'Prendre en charge')}</Button>
              <Button size="sm" variant="outline" disabled={k.busy} onClick={() => k.act({ id: r.id, status: 'ANSWERED', resolutionNote: note[r.id] }, t('admin:k5.support.answered_ok', 'Réponse enregistrée.'))}>{t('admin:k5.support.mark_answered', 'Marquer répondue')}</Button>
              <Button size="sm" disabled={k.busy} onClick={() => k.act({ id: r.id, status: 'CLOSED', resolutionNote: note[r.id] }, t('admin:k5.support.closed_ok', 'Demande close.'))}>{t('admin:k5.support.close', 'Clore')}</Button>
            </div>
            {tickets ? (
              <div className="space-y-2 border-t pt-2" data-testid="admin-support-ticket">
                <div className="flex flex-wrap items-end gap-2">
                  <label className="space-y-1 text-xs">{t('admin:k5.support.priority_label', 'Priorité')}
                    <select className="block rounded border p-1 text-sm" value={r.priority} disabled={k.busy} onChange={(e) => k.act({ id: r.id, priority: e.target.value }, t('admin:k5.support.saved', 'Enregistré.'))}>
                      {Object.entries(PR).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-xs">{t('admin:k5.support.role_label', 'File')}
                    <select className="block rounded border p-1 text-sm" value={r.assigneeRole || ''} disabled={k.busy} onChange={(e) => k.act({ id: r.id, assigneeRole: e.target.value || null }, t('admin:k5.support.saved', 'Enregistré.'))}>
                      <option value="">—</option>
                      {Object.entries(ROLE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-xs">{t('admin:k5.support.category_label', 'Type')}
                    <select className="block rounded border p-1 text-sm" value={r.category} disabled={k.busy} onChange={(e) => k.act({ id: r.id, category: e.target.value }, t('admin:k5.support.saved', 'Enregistré.'))}>
                      {Object.entries(CAT).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  {r.category === 'COMPLAINT' ? (
                    <label className="flex items-center gap-1 text-xs">
                      <input type="checkbox" checked={r.independentRouting === true} disabled={k.busy} onChange={(e) => k.act({ id: r.id, independentRouting: e.target.checked }, t('admin:k5.support.saved', 'Enregistré.'))} />
                      {t('admin:k5.support.independent_label', 'Concerne le professionnel actuel (traitement indépendant)')}
                    </label>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={k.busy} onClick={() => k.act({ id: r.id, status: 'AWAITING_REQUESTER' }, t('admin:k5.support.saved', 'Enregistré.'))}>{t('admin:k5.support.awaiting', 'En attente de la personne')}</Button>
                  <Button size="sm" variant="outline" disabled={k.busy} onClick={() => k.act({ id: r.id, status: 'ESCALATED' }, t('admin:k5.support.saved', 'Enregistré.'))}>{t('admin:k5.support.escalate', 'Escalader')}</Button>
                  <Button size="sm" variant="outline" onClick={() => openThread(r.id)}>{t('admin:k5.support.show_thread', 'Voir le fil ({{n}})', { n: r.messageCount || 0 })}</Button>
                </div>
                {Array.isArray(thread[r.id]) ? (
                  <ol className="space-y-1" data-testid="admin-support-thread">
                    {thread[r.id].map((m) => <li key={m.id} className="rounded bg-slate-50 p-2"><span className="font-medium">{m.visibility === 'REPLY' ? t('admin:k5.support.reply', 'Réponse envoyée') : t('admin:k5.support.internal', 'Note interne')}</span> — {formatDateTime(m.createdAt)}{m.author ? ` — ${m.author}` : ''}<p className="whitespace-pre-wrap">{m.body ?? t('admin:k5.support.unreadable', '(illisible)')}</p></li>)}
                    {!thread[r.id].length ? <li>{t('admin:k5.support.thread_empty', 'Aucun message.')}</li> : null}
                  </ol>
                ) : thread[r.id]?.error ? <p role="alert" className="text-red-800">{thread[r.id].error}</p> : null}
                <Field id={`sup-msg-${r.id}`} label={t('admin:k5.support.message_label', 'Message du fil (jamais d’information de dossier)')} value={draft[r.id] || ''} onChange={(v) => setDraft((x) => ({ ...x, [r.id]: v }))} rows={2} />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={k.busy} onClick={() => addMessage(r.id, 'INTERNAL')}>{t('admin:k5.support.add_note', 'Ajouter une note interne')}</Button>
                  <Button size="sm" variant="outline" disabled={k.busy} onClick={() => addMessage(r.id, 'REPLY')}>{t('admin:k5.support.add_reply', 'Enregistrer la réponse envoyée')}</Button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
        {k.data && !k.data.requests.length ? <li>{t('admin:k5.support.none', 'Aucune demande ouverte.')}</li> : null}
      </ul>
      {/* RA-07: the lift of an e-mail suppression (platform operation: MFA + elevation, reason, audited) */}
      <MailSuppression />
    </div>
  );
}
