// @ts-nocheck
/**
 * R11-X — directive 03 §7.5 « Réunions de synthèse » and §7.6 « Supervision » (api/_handlers/pro/case-review.js, api/_services/case-review.js).
 * A meeting shares a PREPARATION PACK: items of the case chosen one by one, previewed exactly as they will be shared — never the whole dossier, never a
 * note. Participants read the pack only; they get no access to the case. Actions go to people who may already open the case. The approved summary is a
 * document of the case's existing report editor. Supervision: a minimised excerpt and a question to an authorised colleague; only the two of them read it.
 * Every failure is said truthfully (DegradedNotice); nothing is kept in the browser.
 */
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { useT } from '@/i18n';
import { isNotOpenRefusal } from '@/lib/proModules';
import { NotYetOpenNotice } from '@/components/pro/NotYetOpen';
import DegradedNotice from '@/components/DegradedNotice';
import { classifyFailure, retryRead } from '@/lib/degradedState';

const API = '/api/pro/case-review';
const api = (method, body, query) => proRdvRequest(API, { method, body, query });
// nosemgrep: node_insecure_random_generator -- idempotency key scoped server-side to the caller, uniqueness only
const newKey = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
const fieldCls = 'min-h-11 w-full rounded-lg border border-ada-line bg-ada-surface px-3 py-2 text-ada-ink';
const fmt = (d) => (d ? new Date(d).toLocaleString() : '—');

function useLabels(t) {
  return useMemo(() => ({
    purpose: {
      CASE_REVIEW: t('casereview:purpose.CASE_REVIEW', 'Revue de dossier'), SYNTHESIS: t('casereview:purpose.SYNTHESIS', 'Réunion de synthèse'),
      PLAN_REVIEW: t('casereview:purpose.PLAN_REVIEW', 'Révision du plan d’accompagnement'), COORDINATION: t('casereview:purpose.COORDINATION', 'Coordination d’équipe'),
      DIFFICULTY_REVIEW: t('casereview:purpose.DIFFICULTY_REVIEW', 'Analyse d’une difficulté'),
    },
    kind: {
      goal: t('casereview:item.goal', 'Objectif'), task: t('casereview:item.task', 'Tâche'), contact: t('casereview:item.contact', 'Entretien ou contact (sans résumé)'),
      contact_summary: t('casereview:item.contact_summary', 'Résumé d’un entretien (texte interne)'), demarche: t('casereview:item.demarche', 'Démarche'),
      episode: t('casereview:item.episode', 'Période d’accompagnement'), document: t('casereview:item.document', 'Document finalisé (référence seulement)'),
    },
    status: {
      OPEN: t('casereview:status.OPEN', 'Prévue'), IN_PROGRESS: t('casereview:status.IN_PROGRESS', 'En cours'), WAITING: t('casereview:status.WAITING', 'En attente'),
      DONE: t('casereview:status.DONE', 'Terminée'), CANCELLED: t('casereview:status.CANCELLED', 'Annulée'),
    },
    reason: {
      CASE_ACCESS: t('casereview:reason.CASE_ACCESS', 'suit déjà le dossier'),
      TEAM_MEMBER: t('casereview:reason.TEAM_MEMBER', 'membre de l’équipe'), NO_LEGITIMATE_ROLE: t('casereview:reason.NO_LEGITIMATE_ROLE', 'ni accès au dossier ni membre de l’équipe : ne peut pas participer'),
      NOT_A_MEMBER: t('casereview:reason.NOT_A_MEMBER', 'pas membre actif de la structure'),
    },
    summary: {
      DRAFT: t('casereview:summary.DRAFT', 'Brouillon'), IN_REVIEW: t('casereview:summary.IN_REVIEW', 'En relecture'), APPROVED: t('casereview:summary.APPROVED', 'Approuvé, à finaliser'),
      FINALISED: t('casereview:summary.FINALISED', 'Finalisé'), SHARED: t('casereview:summary.SHARED', 'Finalisé et partagé'), SUPERSEDED: t('casereview:summary.SUPERSEDED', 'Remplacé par une nouvelle version'),
    },
  }), [t]);
}

/** one shared item, exactly as it will be (or was) shared */
function ItemView({ item, L, t }) {
  const parts = [];
  if (item.kind === 'goal') parts.push(item.label || t('casereview:item.label_at_hds', '(libellé conservé chez l’hébergeur certifié)'), L.status[item.status] || item.status, item.dueAt ? t('casereview:item.due', 'échéance {{date}}', { date: fmt(item.dueAt) }) : null);
  if (item.kind === 'task') parts.push(item.taskTypeCode, item.status, item.dueAt ? t('casereview:item.due', 'échéance {{date}}', { date: fmt(item.dueAt) }) : null);
  if (item.kind === 'contact' || item.kind === 'contact_summary') parts.push(fmt(item.occurredAt), item.channel, item.purposeCode, item.kind === 'contact_summary' ? (item.summary || t('casereview:item.no_summary', '(pas de résumé lisible ici)')) : null);
  if (item.kind === 'demarche') parts.push(item.reference, item.dimension, item.valueCode, fmt(item.observedAt));
  if (item.kind === 'episode') parts.push(item.episodeKind, item.status, fmt(item.openedAt));
  if (item.kind === 'document') parts.push(item.documentType, `v${item.versionNumber}`, fmt(item.finalisedAt));
  return (
    <span>
      <strong>{L.kind[item.kind] || item.kind}</strong> : {parts.filter(Boolean).join(' · ')}
      <span className="block text-xs text-ada-ink-3">{t('casereview:item.source', 'Source : {{ref}}, {{date}}', { ref: item.source?.ref || '', date: fmt(item.source?.at) })}</span>
    </span>
  );
}

function ItemPicker({ caseId, selected, setSelected, t, L, idp }) {
  const [state, setState] = useState({ loading: false, items: [], failure: null, packStore: null });
  const load = useCallback(async () => {
    if (!caseId) { setState({ loading: false, items: [], failure: null, packStore: null }); return; }
    setState((s) => ({ ...s, loading: true, failure: null }));
    try {
      const out = await retryRead(() => api('GET', undefined, { view: 'items', caseId }));
      setState({ loading: false, items: out.items || [], failure: null, packStore: out.packStore });
    } catch (e) { setState({ loading: false, items: [], failure: classifyFailure(e), packStore: null }); }
  }, [caseId]);
  useEffect(() => { load(); }, [load]);
  if (!caseId) return null;
  if (state.loading) return <p role="status">{t('casereview:common.loading', 'Chargement…')}</p>;
  if (state.failure) return <DegradedNotice failure={state.failure} onRetry={load} what={t('casereview:what.items', 'la liste des éléments')} />;
  return (
    <fieldset className="space-y-2">
      <legend className="font-semibold text-ada-ink">{t('casereview:items.legend', 'Éléments partagés (choisis un par un)')}</legend>
      <p className="text-sm text-ada-ink-2">{t('casereview:items.help', 'Seuls les éléments cochés sont partagés, tels qu’affichés ici. Les notes internes, les fichiers et le contenu des documents ne le sont jamais.')}</p>
      {state.packStore && state.packStore !== 'sealed-row' && <p role="status" className="text-sm">{t('casereview:items.no_store', 'Le dossier de préparation ne peut pas être conservé sur ce service : la réunion peut être organisée sans éléments partagés.')}</p>}
      {state.items.length === 0 && <p>{t('casereview:items.none', 'Ce dossier n’a pas encore d’élément partageable.')}</p>}
      <ul className="space-y-2">
        {state.items.map((it) => (
          <li key={it.ref} className="flex items-start gap-2">
            <input id={`${idp}-${it.ref}`} type="checkbox" className="mt-1 h-5 w-5" checked={selected.includes(it.ref)}
              onChange={(e) => setSelected(e.target.checked ? [...selected, it.ref] : selected.filter((x) => x !== it.ref))} />
            <label htmlFor={`${idp}-${it.ref}`} className="text-sm"><ItemView item={it} L={L} t={t} /></label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

function MeetingForm({ t, L, onCreated, initialCaseId }) {
  const idp = useId();
  const [scope, setScope] = useState('case');
  const [caseId, setCaseId] = useState(initialCaseId || '');
  const [caseConfirmed, setCaseConfirmed] = useState(initialCaseId || '');
  const [orgUnitId, setOrgUnitId] = useState('');
  const [purposeCode, setPurpose] = useState('SYNTHESIS');
  const [at, setAt] = useState('');
  const [participants, setParticipants] = useState([]);
  const [items, setItems] = useState([]);
  const [question, setQuestion] = useState('');
  const [cand, setCand] = useState(null);
  const [failure, setFailure] = useState(null);
  const [status, setStatus] = useState('');
  const [key, setKey] = useState(newKey);
  const loadCand = useCallback(async () => {
    try { setCand(await retryRead(() => api('GET', undefined, { view: 'candidates', caseId: scope === 'case' ? caseConfirmed : undefined, orgUnitId: scope === 'team' ? orgUnitId : undefined }))); setFailure(null); }
    catch (e) { setCand(null); setFailure(classifyFailure(e)); }
  }, [scope, caseConfirmed, orgUnitId]);
  useEffect(() => { if (scope === 'team' || caseConfirmed) loadCand(); }, [loadCand, scope, caseConfirmed]);
  const submit = async (e) => {
    e.preventDefault(); setFailure(null); setStatus('');
    try {
      const out = await api('POST', { action: 'meeting_create', caseId: scope === 'case' ? caseConfirmed : undefined, orgUnitId: scope === 'team' ? orgUnitId : undefined, purposeCode,
        at: at ? new Date(at).toISOString() : '', participantIds: participants, items: scope === 'case' ? items : [], question, idempotencyKey: key });
      setStatus(t('casereview:meeting.created', 'Réunion enregistrée.')); setKey(newKey()); setItems([]); setQuestion(''); setParticipants([]);
      onCreated(out.meetingId);
    } catch (err) { setFailure(classifyFailure(err, { write: true })); }
  };
  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border border-ada-line bg-ada-surface p-4" aria-labelledby={`${idp}-h`}>
      <h2 id={`${idp}-h`} className="text-lg font-semibold text-ada-ink">{t('casereview:meeting.new', 'Préparer une réunion')}</h2>
      <fieldset className="space-y-1">
        <legend className="font-semibold text-ada-ink">{t('casereview:meeting.scope', 'La réunion porte sur')}</legend>
        <label className="flex min-h-11 items-center gap-2"><input type="radio" name={`${idp}-scope`} checked={scope === 'case'} onChange={() => setScope('case')} />{t('casereview:meeting.scope_case', 'un dossier')}</label>
        <label className="flex min-h-11 items-center gap-2"><input type="radio" name={`${idp}-scope`} checked={scope === 'team'} onChange={() => { setScope('team'); loadCand(); }} />{t('casereview:meeting.scope_team', 'le fonctionnement d’une équipe (sans dossier)')}</label>
      </fieldset>
      {scope === 'case' ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="grow">
            <label htmlFor={`${idp}-case`} className="block font-medium">{t('casereview:meeting.case_id', 'Référence du dossier')}</label>
            <input id={`${idp}-case`} className={fieldCls} value={caseId} onChange={(e) => setCaseId(e.target.value.trim())} autoComplete="off" />
          </div>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setCaseConfirmed(caseId)}>{t('casereview:meeting.case_load', 'Afficher les éléments')}</Button>
        </div>
      ) : (
        <div>
          <label htmlFor={`${idp}-unit`} className="block font-medium">{t('casereview:meeting.team', 'Équipe')}</label>
          <select id={`${idp}-unit`} className={fieldCls} value={orgUnitId} onChange={(e) => setOrgUnitId(e.target.value)}>
            <option value="">{t('casereview:common.choose', 'Choisir…')}</option>
            {(cand?.units || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${idp}-purpose`} className="block font-medium">{t('casereview:meeting.purpose', 'Objet')}</label>
          <select id={`${idp}-purpose`} className={fieldCls} value={purposeCode} onChange={(e) => setPurpose(e.target.value)}>
            {Object.entries(L.purpose).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${idp}-at`} className="block font-medium">{t('casereview:meeting.at', 'Date et heure')}</label>
          <input id={`${idp}-at`} type="datetime-local" required className={fieldCls} value={at} onChange={(e) => setAt(e.target.value)} />
        </div>
      </div>
      {cand && (
        <fieldset className="space-y-1">
          <legend className="font-semibold text-ada-ink">{t('casereview:meeting.participants', 'Participants (membres de votre structure)')}</legend>
          <p className="text-sm text-ada-ink-2">{t('casereview:meeting.participants_help', 'Participer donne accès au dossier de préparation seulement, jamais au dossier de la personne.')}</p>
          {cand.members.map((m) => (
            <label key={m.id} className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="h-5 w-5" disabled={!m.participant} checked={participants.includes(m.id)}
                onChange={(e) => setParticipants(e.target.checked ? [...participants, m.id] : participants.filter((x) => x !== m.id))} />
              <span>{m.label} <span className="text-sm text-ada-ink-3">({L.reason[m.participantReason] || m.participantReason})</span></span>
            </label>
          ))}
        </fieldset>
      )}
      {scope === 'case' && <ItemPicker caseId={caseConfirmed} selected={items} setSelected={setItems} t={t} L={L} idp={`${idp}-it`} />}
      <div>
        <label htmlFor={`${idp}-q`} className="block font-medium">{t('casereview:meeting.question', 'Question posée à la réunion (facultatif)')}</label>
        <textarea id={`${idp}-q`} className={fieldCls} maxLength={1000} rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} />
      </div>
      {failure && <DegradedNotice failure={failure} what={t('casereview:what.meeting', 'la réunion')} />}
      {status && <p role="status">{status}</p>}
      <Button type="submit" className="min-h-11">{t('casereview:meeting.create', 'Enregistrer la réunion')}</Button>
    </form>
  );
}

function MeetingDetail({ id, t, L, onChanged }) {
  const idp = useId();
  const [data, setData] = useState(null);
  const [failure, setFailure] = useState(null);
  const [actFailure, setActFailure] = useState(null);
  const [decisions, setDecisions] = useState('');
  const [actions, setActions] = useState([]);
  const [cand, setCand] = useState(null);
  const [status, setStatus] = useState('');
  const load = useCallback(async () => {
    try {
      const out = await retryRead(() => api('GET', undefined, { view: 'meeting', id }));
      setData(out); setFailure(null);
      if (out.role === 'organiser' && out.meeting.status === 'OPEN') setCand(await api('GET', undefined, { view: 'candidates', caseId: out.meeting.caseId || undefined, orgUnitId: out.meeting.orgUnitId || undefined }).catch(() => null));
    } catch (e) { setFailure(classifyFailure(e)); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  const write = async (body, done) => {
    setActFailure(null); setStatus('');
    try { await api('POST', body); setStatus(done); await load(); onChanged(); } catch (e) { setActFailure(classifyFailure(e, { write: true })); }
  };
  if (failure) return <DegradedNotice failure={failure} onRetry={load} what={t('casereview:what.meeting', 'la réunion')} />;
  if (!data) return <p role="status">{t('casereview:common.loading', 'Chargement…')}</p>;
  const m = data.meeting;
  const assignable = (cand?.members || []).filter((x) => (m.caseId ? x.canOpenCase : x.participant));
  return (
    <section className="space-y-4 rounded-xl border border-ada-line bg-ada-surface p-4" aria-labelledby={`${idp}-h`}>
      <h2 id={`${idp}-h`} className="text-lg font-semibold text-ada-ink">{L.purpose[m.purpose] || m.purpose} — {fmt(m.at)}</h2>
      <dl className="grid gap-1 text-sm sm:grid-cols-2">
        <dt className="font-medium">{t('casereview:meeting.status', 'État')}</dt><dd>{L.status[m.status] || m.status}</dd>
        <dt className="font-medium">{t('casereview:meeting.your_role', 'Votre rôle')}</dt><dd>{data.role === 'organiser' ? t('casereview:role.organiser', 'organisation de la réunion') : t('casereview:role.participant', 'participation')}</dd>
        <dt className="font-medium">{t('casereview:meeting.participants_short', 'Participants')}</dt><dd>{data.participants.map((p) => p.label).join(', ')}</dd>
      </dl>
      <div>
        <h3 className="font-semibold text-ada-ink">{t('casereview:pack.title', 'Dossier de préparation')}</h3>
        {data.packState === 'none' && <p>{t('casereview:pack.none', 'Aucun élément n’a été partagé pour cette réunion.')}</p>}
        {data.packState === 'unavailable' && <DegradedNotice failure={{ kind: 'PROTECTED_STORE', retryable: true, writeLost: false }} onRetry={load} />}
        {data.packState === 'unreadable' && <p role="alert">{t('casereview:pack.unreadable', 'Le dossier de préparation ne peut pas être lu sur ce service.')}</p>}
        {data.packState === 'withdrawn' && <p role="status">{t('casereview:pack.withdrawn', 'Ce dossier de préparation n’est plus consultable : l’accès au dossier a pris fin.')}</p>}
        {data.pack && (
          <div className="space-y-2">
            {data.pack.question && <p><strong>{t('casereview:pack.question', 'Question :')}</strong> {data.pack.question}</p>}
            <ul className="list-disc space-y-1 ps-5 text-sm">{(data.pack.items || []).map((it) => <li key={it.ref}><ItemView item={it} L={L} t={t} /></li>)}</ul>
            {(data.pack.decisions || []).length > 0 && (
              <>
                <h4 className="font-semibold">{t('casereview:pack.decisions', 'Décisions')}</h4>
                <ul className="list-disc ps-5 text-sm">{data.pack.decisions.map((d) => <li key={`${d.at}-${d.text}`}>{d.text}</li>)}</ul>
              </>
            )}
            <p className="text-xs text-ada-ink-3">{t('casereview:pack.logged', 'Chaque consultation de ce dossier de préparation est enregistrée dans le journal de la structure.')}</p>
          </div>
        )}
      </div>
      {data.actions.length > 0 && (
        <div>
          <h3 className="font-semibold text-ada-ink">{t('casereview:actions.title', 'Actions décidées')}</h3>
          <ul className="list-disc ps-5 text-sm">{data.actions.map((a) => <li key={a.id}>{a.taskTypeCode} — {L.status[a.status] || a.status} — {fmt(a.dueAt)}</li>)}</ul>
        </div>
      )}
      {data.role === 'organiser' && m.status === 'OPEN' && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); write({ action: 'meeting_close', id, expectedUpdatedAt: m.updatedAt, decisions: decisions.split('\n').map((x) => x.trim()).filter(Boolean),
          actions: actions.filter((a) => a.assigneeProUserId).map((a) => ({ ...a, dueAt: a.dueAt ? new Date(a.dueAt).toISOString() : undefined })) }, t('casereview:meeting.closed', 'Réunion clôturée.')); }}>
          <h3 className="font-semibold text-ada-ink">{t('casereview:close.title', 'Après la réunion')}</h3>
          <div>
            <label htmlFor={`${idp}-dec`} className="block font-medium">{t('casereview:close.decisions', 'Décisions (une par ligne)')}</label>
            <textarea id={`${idp}-dec`} rows={3} className={fieldCls} value={decisions} onChange={(e) => setDecisions(e.target.value)} />
          </div>
          <fieldset className="space-y-2">
            <legend className="font-semibold">{t('casereview:close.actions', 'Actions à confier')}</legend>
            <p className="text-sm text-ada-ink-2">{t('casereview:close.actions_help', 'Une action se confie à une personne qui a déjà accès au dossier : confier une action n’ouvre aucun accès.')}</p>
            {actions.map((a, i) => (
              <div key={a.k} className="grid gap-2 sm:grid-cols-3">
                <label className="text-sm">{t('casereview:close.action_type', 'Type')}
                  <select className={fieldCls} value={a.taskTypeCode} onChange={(e) => setActions(actions.map((x, j) => (j === i ? { ...x, taskTypeCode: e.target.value } : x)))}>
                    {['FOLLOW_UP', 'CALL_BACK', 'DOCUMENT_REQUEST', 'DEMARCHE_FOLLOW_UP', 'REVIEW', 'APPOINTMENT_TO_SCHEDULE', 'PARTNER_FOLLOW_UP', 'OTHER'].map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                </label>
                <label className="text-sm">{t('casereview:close.assignee', 'Confiée à')}
                  <select className={fieldCls} value={a.assigneeProUserId} onChange={(e) => setActions(actions.map((x, j) => (j === i ? { ...x, assigneeProUserId: e.target.value } : x)))}>
                    <option value="">{t('casereview:common.choose', 'Choisir…')}</option>
                    {assignable.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                  </select>
                </label>
                <label className="text-sm">{t('casereview:close.due', 'Échéance')}
                  <input type="date" className={fieldCls} value={a.dueAt} onChange={(e) => setActions(actions.map((x, j) => (j === i ? { ...x, dueAt: e.target.value } : x)))} />
                </label>
              </div>
            ))}
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setActions([...actions, { k: newKey(), taskTypeCode: 'FOLLOW_UP', assigneeProUserId: '', dueAt: '' }])}>{t('casereview:close.add_action', 'Ajouter une action')}</Button>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="min-h-11">{t('casereview:close.submit', 'Clôturer la réunion')}</Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => write({ action: 'meeting_cancel', id }, t('casereview:meeting.cancelled', 'Réunion annulée.'))}>{t('casereview:meeting.cancel', 'Annuler la réunion')}</Button>
          </div>
        </form>
      )}
      <div>
        <h3 className="font-semibold text-ada-ink">{t('casereview:summary.title', 'Compte rendu approuvé')}</h3>
        {!data.summaryPossible && <p>{t('casereview:summary.team', 'Une réunion d’équipe n’a pas de compte rendu dans un dossier : ses décisions restent dans la réunion.')}</p>}
        {data.summaryPossible && data.summary && (
          <p>{L.summary[data.summary.state] || data.summary.state} (v{data.summary.versionNumber}) — {data.role === 'organiser'
            ? <Link className="text-ada-link underline" to={`/pro/dossiers/${m.caseId}`}>{t('casereview:summary.open', 'Ouvrir dans l’éditeur du dossier (onglet Rapports & documents)')}</Link>
            : t('casereview:summary.case_only', 'consultable par les personnes qui suivent le dossier')}</p>
        )}
        {data.summaryPossible && !data.summary && data.role === 'organiser' && (
          <Button type="button" className="min-h-11" onClick={() => write({ action: 'meeting_summary', id, templateKey: 'revue_periodique' }, t('casereview:summary.started', 'Brouillon du compte rendu créé dans le dossier.'))}>
            {t('casereview:summary.start', 'Rédiger le compte rendu (éditeur de rapports)')}
          </Button>
        )}
      </div>
      {actFailure && <DegradedNotice failure={actFailure} what={t('casereview:what.meeting', 'la réunion')} />}
      {status && <p role="status">{status}</p>}
    </section>
  );
}

function SupervisionPanel({ t, L, overview, reload }) {
  const idp = useId();
  const [caseId, setCaseId] = useState('');
  const [caseConfirmed, setCaseConfirmed] = useState('');
  const [cand, setCand] = useState(null);
  const [supervisorId, setSupervisor] = useState('');
  const [items, setItems] = useState([]);
  const [question, setQuestion] = useState('');
  const [key, setKey] = useState(newKey);
  const [failure, setFailure] = useState(null);
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState(null);
  const [detail, setDetail] = useState(null);
  const [advice, setAdvice] = useState('');
  useEffect(() => { api('GET', undefined, { view: 'candidates' }).then(setCand).catch((e) => setFailure(classifyFailure(e))); }, []);
  const show = async (id) => {
    setOpen(id); setDetail(null); setFailure(null);
    try { setDetail(await retryRead(() => api('GET', undefined, { view: 'supervision', id }))); } catch (e) { setFailure(classifyFailure(e)); }
  };
  const write = async (body, done) => {
    setFailure(null); setStatus('');
    try { await api('POST', body); setStatus(done); reload(); return true; } catch (e) { setFailure(classifyFailure(e, { write: true })); return false; }
  };
  return (
    <div className="space-y-4">
      <form className="space-y-3 rounded-xl border border-ada-line bg-ada-surface p-4" aria-labelledby={`${idp}-h`}
        onSubmit={async (e) => { e.preventDefault(); if (await write({ action: 'supervision_request', caseId: caseConfirmed, supervisorId, items, question, idempotencyKey: key }, t('casereview:sup.sent', 'Demande envoyée.'))) { setKey(newKey()); setItems([]); setQuestion(''); } }}>
        <h2 id={`${idp}-h`} className="text-lg font-semibold text-ada-ink">{t('casereview:sup.new', 'Demander un avis ou une supervision')}</h2>
        <p className="text-sm text-ada-ink-2">{t('casereview:sup.help', 'Seuls vous et la personne sollicitée lirez l’extrait et la réponse. Être responsable ne donne pas accès au dossier.')}</p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="grow">
            <label htmlFor={`${idp}-case`} className="block font-medium">{t('casereview:meeting.case_id', 'Référence du dossier')}</label>
            <input id={`${idp}-case`} className={fieldCls} value={caseId} onChange={(e) => setCaseId(e.target.value.trim())} autoComplete="off" />
          </div>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setCaseConfirmed(caseId)}>{t('casereview:meeting.case_load', 'Afficher les éléments')}</Button>
        </div>
        <div>
          <label htmlFor={`${idp}-sup`} className="block font-medium">{t('casereview:sup.supervisor', 'Collègue sollicité(e)')}</label>
          <select id={`${idp}-sup`} className={fieldCls} value={supervisorId} onChange={(e) => setSupervisor(e.target.value)} required>
            <option value="">{t('casereview:common.choose', 'Choisir…')}</option>
            {(cand?.members || []).filter((m) => m.supervisor).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          <p className="text-sm text-ada-ink-2">{t('casereview:sup.eligible_hint', 'Peut être sollicitée : l’administratrice ou l’administrateur de la structure, ou une personne désignée responsable ou coordinatrice d’une équipe. Une fonction seule ne suffit pas.')}</p>
        </div>
        <ItemPicker caseId={caseConfirmed} selected={items} setSelected={setItems} t={t} L={L} idp={`${idp}-it`} />
        <div>
          <label htmlFor={`${idp}-q`} className="block font-medium">{t('casereview:sup.question', 'Votre question')}</label>
          <textarea id={`${idp}-q`} required minLength={5} maxLength={1000} rows={3} className={fieldCls} value={question} onChange={(e) => setQuestion(e.target.value)} />
        </div>
        <Button type="submit" className="min-h-11">{t('casereview:sup.submit', 'Envoyer la demande')}</Button>
      </form>
      <section aria-labelledby={`${idp}-list`}>
        <h2 id={`${idp}-list`} className="text-lg font-semibold text-ada-ink">{t('casereview:sup.list', 'Mes demandes et sollicitations')}</h2>
        {overview.supervision.length === 0 && <p>{t('casereview:sup.empty', 'Aucune demande pour le moment.')}</p>}
        <ul className="space-y-2">
          {overview.supervision.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2">
              <span>{s.asSupervisor ? t('casereview:sup.from', 'De {{name}}', { name: s.requesterLabel }) : t('casereview:sup.to', 'À {{name}}', { name: s.supervisorLabel })} — {L.status[s.status] || s.status} — {fmt(s.createdAt)}</span>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => show(s.id)} aria-expanded={open === s.id}>{t('casereview:common.open', 'Ouvrir')}</Button>
            </li>
          ))}
        </ul>
      </section>
      {detail && (
        <section className="space-y-2 rounded-xl border border-ada-line bg-ada-surface p-4" aria-label={t('casereview:sup.detail', 'Demande de supervision')}>
          <p><strong>{t('casereview:pack.question', 'Question :')}</strong> {detail.pack.question}</p>
          <ul className="list-disc space-y-1 ps-5 text-sm">{(detail.pack.items || []).map((it) => <li key={it.ref}><ItemView item={it} L={L} t={t} /></li>)}</ul>
          {(detail.pack.advice || []).map((a) => <p key={a.at}><strong>{t('casereview:sup.advice', 'Avis :')}</strong> {a.text}</p>)}
          {detail.role === 'supervisor' && ['OPEN', 'IN_PROGRESS', 'WAITING'].includes(detail.request.status) && (
            <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await write({ action: 'supervision_answer', id: detail.request.id, advice }, t('casereview:sup.answered', 'Avis envoyé.'))) { setAdvice(''); show(detail.request.id); } }}>
              <label htmlFor={`${idp}-adv`} className="block font-medium">{t('casereview:sup.your_advice', 'Votre avis')}</label>
              <textarea id={`${idp}-adv`} required rows={4} maxLength={2000} className={fieldCls} value={advice} onChange={(e) => setAdvice(e.target.value)} />
              <Button type="submit" className="min-h-11">{t('casereview:sup.answer', 'Répondre et clore')}</Button>
            </form>
          )}
          {detail.role === 'requester' && ['OPEN', 'IN_PROGRESS', 'WAITING'].includes(detail.request.status) && (
            <Button type="button" variant="outline" className="min-h-11" onClick={() => write({ action: 'supervision_withdraw', id: detail.request.id }, t('casereview:sup.withdrawn', 'Demande retirée.'))}>{t('casereview:sup.withdraw', 'Retirer la demande')}</Button>
          )}
        </section>
      )}
      {failure && <DegradedNotice failure={failure} what={t('casereview:what.supervision', 'la demande')} />}
      {status && <p role="status">{status}</p>}
    </div>
  );
}

export default function CaseReview() {
  const { t } = useT('casereview');
  const L = useLabels(t);
  const idp = useId();
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') === 'supervision' ? 'supervision' : 'meetings');
  const [ov, setOv] = useState(null);
  const [state, setState] = useState('loading');
  const [failure, setFailure] = useState(null);
  const [openId, setOpenId] = useState(params.get('meeting') || null);
  const load = useCallback(async () => {
    try {
      const out = await retryRead(() => api('GET', undefined, { view: 'overview' }));
      setOv(out); setState(out.available === false ? 'unavailable' : 'ready'); setFailure(null);
    } catch (e) { if (isNotOpenRefusal(e)) setState('closed'); else { setFailure(classifyFailure(e)); setState('error'); } }
  }, []);
  useEffect(() => { load(); }, [load]);
  const tabs = [['meetings', t('casereview:tab.meetings', 'Réunions')], ['supervision', t('casereview:tab.supervision', 'Supervision')]];
  const onKey = (e) => {
    const i = tabs.findIndex(([k]) => k === tab);
    const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
    const next = e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') ? 1 : e.key === (rtl ? 'ArrowRight' : 'ArrowLeft') ? -1 : 0;
    if (!next) return;
    e.preventDefault();
    const k = tabs[(i + next + tabs.length) % tabs.length][0];
    setTab(k); document.getElementById(`${idp}-tab-${k}`)?.focus();
  };
  if (state === 'loading') return <p role="status">{t('casereview:common.loading', 'Chargement…')}</p>;
  if (state === 'closed') return <NotYetOpenNotice />;
  if (state === 'unavailable') return <p role="status">{t('casereview:unavailable', 'Le suivi des dossiers n’est pas encore installé sur ce service.')}</p>;
  if (state === 'error') return <DegradedNotice failure={failure} onRetry={load} what={t('casereview:what.page', 'vos réunions')} />;
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-ada-ink">{t('casereview:title', 'Réunions et supervision')}</h1>
        <p className="max-w-3xl text-ada-ink-2">{t('casereview:intro', 'Préparez une réunion de synthèse ou demandez l’avis d’un ou d’une collègue en partageant uniquement les éléments nécessaires, choisis un par un. Personne ne reçoit le dossier entier.')}</p>
      </header>
      <div role="tablist" aria-label={t('casereview:title', 'Réunions et supervision')} className="flex flex-wrap gap-2">
        {tabs.map(([k, label]) => (
          <button key={k} id={`${idp}-tab-${k}`} type="button" role="tab" aria-selected={tab === k} aria-controls={`${idp}-panel-${k}`} tabIndex={tab === k ? 0 : -1} onKeyDown={onKey}
            className={`min-h-11 rounded-lg border px-4 ${tab === k ? 'border-ada-action bg-ada-action-soft font-semibold text-ada-ink' : 'border-ada-line text-ada-ink-2'}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === 'meetings' ? (
        <div id={`${idp}-panel-meetings`} role="tabpanel" aria-labelledby={`${idp}-tab-meetings`} className="space-y-6">
          <section aria-labelledby={`${idp}-mine`}>
            <h2 id={`${idp}-mine`} className="text-lg font-semibold text-ada-ink">{t('casereview:meeting.mine', 'Mes réunions et invitations')}</h2>
            {ov.meetings.length === 0 && <p>{t('casereview:meeting.empty', 'Aucune réunion pour le moment.')}</p>}
            <ul className="space-y-2">
              {ov.meetings.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-2">
                  <span>{L.purpose[m.purpose] || m.purpose} — {fmt(m.at)} — {L.status[m.status] || m.status} — {m.mine ? t('casereview:role.organiser', 'organisation de la réunion') : t('casereview:meeting.invited_by', 'invitation de {{name}}', { name: m.organiserLabel })}</span>
                  <Button type="button" variant="outline" className="min-h-11" aria-expanded={openId === m.id} onClick={() => setOpenId(openId === m.id ? null : m.id)}>{t('casereview:common.open', 'Ouvrir')}</Button>
                </li>
              ))}
            </ul>
          </section>
          {openId && <MeetingDetail key={openId} id={openId} t={t} L={L} onChanged={load} />}
          <MeetingForm t={t} L={L} initialCaseId={params.get('caseId') || ''} onCreated={(mid) => { setOpenId(mid); load(); }} />
        </div>
      ) : (
        <div id={`${idp}-panel-supervision`} role="tabpanel" aria-labelledby={`${idp}-tab-supervision`}>
          <SupervisionPanel t={t} L={L} overview={ov} reload={load} />
        </div>
      )}
    </div>
  );
}
