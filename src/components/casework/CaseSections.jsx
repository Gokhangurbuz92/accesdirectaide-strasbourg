// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { useT, formatDate, formatDateTime } from '@/i18n';
import { labelOf, useCaseworkLabels } from '@/lib/caseworkLabels';
import { listNarratives, postWithNarrative } from '@/lib/caseworkNarrative';
import CaseDocuments from './CaseDocuments';
import CaseRelationsPanel from './CaseRelationsPanel';
import DegradedNotice from '@/components/DegradedNotice';
import { classifyFailure } from '@/lib/degradedState';
import IntelligencePanel from './IntelligencePanel';
import CaseOutcomeActions from './CaseOutcomeActions';

/**
 * R11 phase B — the sections of a case (directive 01 §4): Synthèse, Évaluation & plan, Rendez-vous & interventions, Démarches / droits, Coordination,
 * Documents, Tâches, Bilan / fin, Historique & accès. One read (GET /api/pro/casework?view=sections) gives codes and dates; in « hds » mode the texts are
 * read at the HDS service with a ticket bound to this case. Every action is a real server action; a refusal is said with the server's reason.
 */
const ctl = 'w-full rounded-md border border-ada-line bg-ada-surface px-2 py-1.5 text-sm text-ada-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ada-action';
const TABS = ['summary', 'plan', 'contacts', 'demarches', 'coordination', 'documents', 'tasks', 'closure', 'history', 'intelligence'];
const key = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-casework-key`;

export default function CaseSections({ caseId, onChanged }) {
  const { t } = useT('casework');
  const L = useCaseworkLabels();
  const [tab, setTab] = useState('summary');
  const [s, setS] = useState(null); const [error, setError] = useState(''); const [failure, setFailure] = useState(null); const [texts, setTexts] = useState({});
  const [msg, setMsg] = useState(''); const [problem, setProblem] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const out = await proRdvRequest('/api/pro/casework', { query: { view: 'sections', id: caseId } });
      setS(out.sections); setError(''); setFailure(null);
      if (out.sections.narrative === 'hds') setTexts(await listNarratives({ side: 'pro', caseId }).catch(() => ({})));
    } catch (e) { setFailure(e?.status === 404 ? null : classifyFailure(e)); setError(e?.status === 404 ? t('casework:sections.not_found', 'Ce dossier ne vous est pas ouvert.') : e?.payload?.message || t('casework:sections.failed', 'Les sections du dossier n’ont pas pu être chargées.')); }
  }, [caseId]);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time
  useEffect(() => { load(); }, [load]);
  const post = (b) => proRdvRequest('/api/pro/casework', { method: 'POST', body: { caseId, ...b } });
  const run = async (body, ok, narrative) => {
    setBusy(true); setMsg(''); setProblem('');
    try { await (narrative ? postWithNarrative(post, body, { mode: s.narrative, side: 'pro', caseId, ...narrative }) : post(body)); setMsg(ok); await load(); onChanged?.(); return true; }
    catch (e) { setProblem(e?.payload?.message || e?.serverMessage || t('casework:common.failed', 'Action impossible.')); return false; }
    finally { setBusy(false); }
  };
  const text = (value, ref) => value ?? texts[ref]?.body ?? null;
  // R11-X M13: an outage is said as such (retry, alternatives), never as « not open to you »
  if (failure && failure.kind !== 'INVALID') return <DegradedNotice failure={failure} onRetry={load} what={t('casework:sections.title', 'Suivi')} />;
  if (error) return <p role="alert" className="rounded-md border border-ada-danger bg-ada-danger-soft p-3 text-sm text-ada-ink">{error}</p>;
  if (!s) return <p role="status" className="text-sm text-ada-ink-2">{t('casework:common.loading', 'Chargement…')}</p>;
  const live = s.episodes.filter((e) => ['PROPOSED', 'ACTIVE', 'PAUSED'].includes(e.status));
  const tabLabel = { summary: t('casework:tab.summary', 'Synthèse'), plan: t('casework:tab.plan', 'Évaluation & plan'), contacts: t('casework:tab.contacts', 'Rendez-vous & interventions'),
    demarches: t('casework:tab.demarches', 'Démarches & droits'), coordination: t('casework:tab.coordination', 'Coordination'), documents: t('casework:tab.documents', 'Rapports & documents'),
    tasks: t('casework:tab.tasks', 'Tâches'), closure: t('casework:tab.closure', 'Bilan & fin'), history: t('casework:tab.history', 'Historique & accès'),
    intelligence: t('casework:tab.intelligence', 'Aide à la préparation (IA)') };
  return (
    <section aria-labelledby="case-sections-title" className="space-y-3" data-testid="case-sections">
      <h2 id="case-sections-title" className="text-lg font-semibold text-ada-ink">{t('casework:sections.title', 'Suivi')}</h2>
      <p className="text-sm text-ada-ink-2" data-testid="case-kind">{t('casework:sections.header', '{{kind}} — {{status}}', { kind: labelOf(L.kinds, s.kind.kind), status: labelOf(L.episodeStatus, s.kind.status) || t('casework:sections.no_episode', 'aucun accompagnement ouvert') })}
        {s.displayName ? ` · ${s.displayName}` : ''}{s.anchor ? ` · ${t('casework:sections.anchor', 'dossier ouvert à la suite d’un rendez-vous')}` : ''}</p>
      <div role="tablist" aria-label={t('casework:sections.tabs', 'Sections du dossier')} className="flex flex-wrap gap-1">
        {TABS.map((k) => <Button key={k} type="button" role="tab" size="sm" aria-selected={tab === k} aria-controls={`case-panel-${k}`} id={`case-tab-${k}`} variant={tab === k ? 'default' : 'outline'} onClick={() => setTab(k)} data-testid={`case-tab-${k}`}>{tabLabel[k]}</Button>)}
      </div>
      <div aria-live="polite">{msg ? <p role="status" className="text-sm text-ada-ink">{msg}</p> : null}{problem ? <p role="alert" className="text-sm text-ada-danger">{problem}</p> : null}</div>
      <div role="tabpanel" id={`case-panel-${tab}`} aria-labelledby={`case-tab-${tab}`} className="space-y-3 rounded-md border border-ada-line bg-ada-surface p-3">
        {tab === 'summary' ? <><Summary s={s} L={L} t={t} /><CaseRelationsPanel caseId={caseId} /></> : null}
        {tab === 'plan' ? <Plan s={s} L={L} t={t} busy={busy} run={run} text={text} /> : null}
        {tab === 'contacts' ? <Contacts s={s} L={L} t={t} busy={busy} run={run} text={text} /> : null}
        {tab === 'demarches' ? <Demarches s={s} L={L} t={t} busy={busy} run={run} /> : null}
        {tab === 'coordination' ? <Coordination s={s} t={t} /> : null}
        {tab === 'documents' ? <Documents caseId={caseId} t={t} /> : null}
        {tab === 'tasks' ? <Tasks s={s} L={L} t={t} busy={busy} run={run} text={text} /> : null}
        {tab === 'closure' ? <><Closure s={s} live={live} L={L} t={t} busy={busy} run={run} /><CaseOutcomeActions s={s} L={L} t={t} busy={busy} run={run} /></> : null}
        {tab === 'history' ? <History s={s} L={L} t={t} /> : null}
        {tab === 'intelligence' ? <IntelligencePanel caseId={caseId} /> : null}
      </div>
    </section>
  );
}

function Summary({ s, L, t }) {
  return (
    <div className="space-y-2 text-sm">
      <h3 className="font-semibold text-ada-ink">{t('casework:summary.episodes', 'Accompagnements')}</h3>
      <ul className="space-y-1">{s.episodes.map((e) => <li key={e.id}>{t('casework:summary.episode_line', 'n° {{n}} · {{kind}} · {{status}} · ouvert le {{date}}', { n: e.sequence, kind: labelOf(L.kinds, e.kind), status: labelOf(L.episodeStatus, e.status), date: formatDate(e.openedAt) })}
        {e.citizenDecision !== 'NOT_ASKED' ? ` · ${labelOf(L.decisions, e.citizenDecision)}` : ''}{e.closureReasonCode ? ` · ${labelOf(L.closureReasons, e.closureReasonCode)}` : ''}</li>)}</ul>
      {!s.episodes.length ? <p className="text-ada-ink-2">{t('casework:summary.triage', 'Demande à examiner : aucun accompagnement n’a été proposé ni accepté pour l’instant.')}</p> : null}
      <p className="text-ada-ink-2">{t('casework:summary.counts', 'Rendez-vous liés : {{bookings}} · entretiens tenus : {{held}} · absences : {{noShow}}', { bookings: s.counts.bookings, held: s.counts.byAttendance.HELD, noShow: s.counts.byAttendance.NO_SHOW })}</p>
      {s.quality.length ? (
        <div className="rounded-md border border-ada-line bg-ada-sunken p-2" data-testid="case-quality">
          <h3 className="font-semibold text-ada-ink">{t('casework:quality.title', 'Suggestions (rien n’est obligatoire)')}</h3>
          <ul className="list-disc ps-5">{s.quality.map((q) => <li key={q.code}>{labelOf(L.quality, q.code)}</li>)}</ul>
        </div>) : null}
    </div>
  );
}

function Plan({ s, L, t, busy, run, text }) {
  const [g, setG] = useState({ label: '', status: 'ACTIVE', dueAt: '', citizenAgreement: 'NOT_ASKED' });
  const add = async (e) => { e.preventDefault(); if (await run({ action: 'goal', label: g.label, status: g.status, citizenAgreement: g.citizenAgreement, dueAt: g.dueAt ? new Date(g.dueAt).toISOString() : undefined }, t('casework:plan.added', 'Objectif ajouté.'), { textField: 'label', visibility: 'CITIZEN' })) setG({ label: '', status: 'ACTIVE', dueAt: '', citizenAgreement: 'NOT_ASKED' }); };
  const P = s.plan.progress;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-ada-ink-2" data-testid="plan-progress">{t('casework:plan.progress', 'Objectifs : {{total}} · atteints {{met}} · en partie {{partly}} · en cours {{active}} · inconnus {{unknown}}', { total: s.plan.total, met: P.MET, partly: P.PARTIALLY_MET, active: P.ACTIVE, unknown: P.UNKNOWN })}</p>
      <ul className="space-y-2">
        {s.plan.goals.map((x) => (
          <li key={x.goalKey} className="rounded-md border border-ada-line p-2" data-testid="plan-goal">
            <p className="font-medium text-ada-ink">{text(x.label, x.ref) || t('casework:plan.no_label', '(intitulé non disponible ici)')}</p>
            <p className="text-ada-ink-2">{labelOf(L.goalStatuses, x.status)} · {labelOf(L.agreement, x.citizenAgreement)}{x.dueAt ? ` · ${t('casework:plan.due', 'échéance {{date}}', { date: formatDate(x.dueAt) })}` : ''} · v{x.version}</p>
            {x.citizenComment ? <p className="text-ada-ink-2">{t('casework:plan.comment', 'Commentaire de la personne : {{c}}', { c: x.citizenComment })}</p> : null}
            <label className="mt-1 block text-xs"><span className="sr-only">{t('casework:plan.change_status', 'Changer le statut')}</span>
              <select className={ctl} disabled={busy} value="" onChange={(e) => e.target.value && run({ action: 'goal', goalKey: x.goalKey, expectedVersion: x.version, status: e.target.value, statusReasonCode: ['PAUSED', 'NOT_MET', 'ABANDONED'].includes(e.target.value) ? 'DECIDED_WITH_PERSON' : undefined }, t('casework:plan.updated', 'Objectif mis à jour (nouvelle version).'))}>
                <option value="">{t('casework:plan.change_status', 'Changer le statut')}</option>{Object.entries(L.goalStatuses).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select></label>
          </li>))}
      </ul>
      <form onSubmit={add} className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1 sm:col-span-2"><span className="block font-medium text-ada-ink">{t('casework:plan.label', 'Nouvel objectif, défini avec la personne')}</span><input className={ctl} maxLength={500} value={g.label} onChange={(e) => setG({ ...g, label: e.target.value })} required /></label>
        <label className="space-y-1"><span className="block font-medium text-ada-ink">{t('casework:plan.agreement', 'Avis de la personne')}</span><select className={ctl} value={g.citizenAgreement} onChange={(e) => setG({ ...g, citizenAgreement: e.target.value })}>{Object.entries(L.agreement).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="space-y-1"><span className="block font-medium text-ada-ink">{t('casework:plan.due_label', 'Échéance (facultatif)')}</span><input type="date" className={ctl} value={g.dueAt} onChange={(e) => setG({ ...g, dueAt: e.target.value })} /></label>
        <Button type="submit" size="sm" disabled={busy || !g.label.trim()}>{t('casework:plan.add', 'Ajouter l’objectif')}</Button>
      </form>
    </div>
  );
}

function Contacts({ s, L, t, busy, run, text }) {
  const [c, setC] = useState({ channel: 'PHONE', attendance: 'HELD', purposeCode: 'OTHER', occurredAt: '', durationMinutes: '', visibility: 'INTERNAL', summary: '', correctionOfContactId: '', correctionReasonCode: 'OTHER' });
  const add = async (e) => {
    e.preventDefault();
    const body = { action: 'contact', channel: c.channel, attendance: c.attendance, purposeCode: c.purposeCode, visibility: c.visibility, summary: c.summary, occurredAt: c.occurredAt ? new Date(c.occurredAt).toISOString() : undefined,
      durationMinutes: c.durationMinutes === '' ? undefined : Number(c.durationMinutes), ...(c.correctionOfContactId ? { correctionOfContactId: c.correctionOfContactId, correctionReasonCode: c.correctionReasonCode } : {}) };
    if (await run(body, t('casework:contacts.added', 'Intervention enregistrée.'), { textField: 'summary', visibility: c.visibility })) setC({ ...c, summary: '', correctionOfContactId: '' });
  };
  return (
    <div className="space-y-3 text-sm">
      <p className="text-ada-ink-2">{t('casework:contacts.counts', 'Rendez-vous réservés : {{b}} (dont à venir : {{u}}) · contacts tenus : {{h}}', { b: s.counts.bookings, u: s.counts.upcoming, h: s.counts.byAttendance.HELD })}</p>
      <ul className="space-y-1">{s.bookings.map((b) => <li key={b.id}><Link className="underline underline-offset-2" to={`/pro/appointments/${encodeURIComponent(b.id)}`}>{formatDateTime(b.startAt)}</Link> · {b.status}</li>)}</ul>
      <ul className="space-y-2">
        {s.contacts.map((x) => (
          <li key={x.id} className="rounded-md border border-ada-line p-2" data-testid="case-contact">
            <p className="text-ada-ink">{formatDateTime(x.occurredAt)} · {labelOf(L.channels, x.channel)} · {labelOf(L.attendance, x.attendance)} · {labelOf(L.purposes, x.purposeCode)}{x.durationMinutes !== null && x.durationMinutes !== undefined ? ` · ${x.durationMinutes} min` : ''}
              {x.visibility === 'CITIZEN' ? ` · ${t('casework:contacts.visible', 'visible par la personne')}` : ` · ${t('casework:contacts.internal', 'interne')}`}</p>
            {x.correctionOf ? <p className="text-xs text-ada-ink-3">{t('casework:contacts.addendum', 'Complément / correction : {{why}}', { why: labelOf(L.corrections, x.correctionReasonCode) })}</p> : null}
            {text(x.summary, x.ref) ? <p className="whitespace-pre-line text-ada-ink-2">{text(x.summary, x.ref)}</p> : null}
          </li>))}
      </ul>
      <form onSubmit={add} className="grid gap-2 sm:grid-cols-3">
        <label className="space-y-1"><span className="block font-medium">{t('casework:intake.channel', 'Canal')}</span><select className={ctl} value={c.channel} onChange={(e) => setC({ ...c, channel: e.target.value })}>{Object.entries(L.channels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="space-y-1"><span className="block font-medium">{t('casework:intake.attendance', 'Présence')}</span><select className={ctl} value={c.attendance} onChange={(e) => setC({ ...c, attendance: e.target.value })}>{Object.entries(L.attendance).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="space-y-1"><span className="block font-medium">{t('casework:intake.purpose', 'Objet')}</span><select className={ctl} value={c.purposeCode} onChange={(e) => setC({ ...c, purposeCode: e.target.value })}>{Object.entries(L.purposes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="space-y-1"><span className="block font-medium">{t('casework:contacts.when', 'Date et heure')}</span><input type="datetime-local" className={ctl} value={c.occurredAt} onChange={(e) => setC({ ...c, occurredAt: e.target.value })} /></label>
        <label className="space-y-1"><span className="block font-medium">{t('casework:intake.duration', 'Durée en minutes (facultatif)')}</span><input type="number" min="0" max="1440" className={ctl} value={c.durationMinutes} onChange={(e) => setC({ ...c, durationMinutes: e.target.value })} /></label>
        <label className="space-y-1"><span className="block font-medium">{t('casework:contacts.visibility', 'Qui peut lire')}</span><select className={ctl} value={c.visibility} onChange={(e) => setC({ ...c, visibility: e.target.value })}>
          <option value="INTERNAL">{t('casework:contacts.vis_internal', 'L’équipe autorisée seulement')}</option><option value="CITIZEN">{t('casework:contacts.vis_citizen', 'Aussi la personne')}</option></select></label>
        {s.narrative !== 'refused' ? <label className="space-y-1 sm:col-span-3"><span className="block font-medium">{t('casework:contacts.summary', 'Note factuelle de l’entretien (facultative, interne)')}</span><textarea rows={3} maxLength={4000} className={ctl} value={c.summary} onChange={(e) => setC({ ...c, summary: e.target.value })} /></label> : null}
        <label className="space-y-1"><span className="block font-medium">{t('casework:contacts.correct', 'Complète ou corrige (facultatif)')}</span><select className={ctl} value={c.correctionOfContactId} onChange={(e) => setC({ ...c, correctionOfContactId: e.target.value })}>
          <option value="">{t('casework:contacts.new', 'Nouvelle intervention')}</option>{s.contacts.map((x) => <option key={x.id} value={x.id}>{formatDateTime(x.occurredAt)} · {labelOf(L.channels, x.channel)}</option>)}</select></label>
        {c.correctionOfContactId ? <label className="space-y-1"><span className="block font-medium">{t('casework:contacts.why', 'Ce qui est corrigé')}</span><select className={ctl} value={c.correctionReasonCode} onChange={(e) => setC({ ...c, correctionReasonCode: e.target.value })}>{Object.entries(L.corrections).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label> : null}
        <Button type="submit" size="sm" disabled={busy}>{t('casework:contacts.add', 'Enregistrer l’intervention')}</Button>
      </form>
    </div>
  );
}

function Demarches({ s, L, t, busy, run }) {
  const [f, setF] = useState({ catalogue: 'demarche', refId: '', dimension: 'APPLICATION', valueCode: 'TO_PREPARE' });
  const values = f.dimension === 'APPLICATION' ? L.applicationStatuses : L.officialResponses;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-ada-ink-2">{t('casework:dem.intro', 'Statut suivi à la main, d’après ce que vous constatez ou ce que la personne vous montre : ADA ne dépose aucune demande et ne consulte aucun espace personnel. Une décision officielle est notée à part de vos remarques.')}</p>
      <ul className="space-y-2">{s.demarches.map((d) => (
        <li key={d.ref} className="rounded-md border border-ada-line p-2"><p className="font-medium text-ada-ink">{d.title || d.ref}</p>
          <ul className="text-ada-ink-2">{d.history.map((h) => <li key={h.id}>{formatDate(h.at)} · {labelOf(h.dimension === 'APPLICATION' ? L.applicationStatuses : L.officialResponses, h.value)}{h.correctionOf ? ` (${t('casework:dem.corrected', 'correction')})` : ''}</li>)}</ul></li>))}</ul>
      <form className="grid gap-2 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run({ action: 'demarche', ...f }, t('casework:dem.saved', 'Statut enregistré.')); }}>
        <label className="space-y-1"><span className="block font-medium">{t('casework:dem.catalogue', 'Fiche du catalogue')}</span><select className={ctl} value={f.catalogue} onChange={(e) => setF({ ...f, catalogue: e.target.value })}><option value="demarche">{t('casework:dem.demarche', 'Démarche')}</option><option value="aide">{t('casework:dem.aide', 'Aide')}</option></select></label>
        <label className="space-y-1"><span className="block font-medium">{t('casework:dem.ref', 'Identifiant de la fiche')}</span><input className={ctl} value={f.refId} onChange={(e) => setF({ ...f, refId: e.target.value.trim() })} required /></label>
        <label className="space-y-1"><span className="block font-medium">{t('casework:dem.kind', 'Type de statut')}</span><select className={ctl} value={f.dimension} onChange={(e) => setF({ ...f, dimension: e.target.value, valueCode: e.target.value === 'APPLICATION' ? 'TO_PREPARE' : 'NO_DECISION_YET' })}>
          <option value="APPLICATION">{t('casework:dem.application', 'Avancement de la demande')}</option><option value="OFFICIAL_RESPONSE">{t('casework:dem.official', 'Décision officielle')}</option></select></label>
        <label className="space-y-1"><span className="block font-medium">{t('casework:dem.status', 'Statut')}</span><select className={ctl} value={f.valueCode} onChange={(e) => setF({ ...f, valueCode: e.target.value })}>{Object.entries(values).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <Button type="submit" size="sm" disabled={busy || !f.refId}>{t('casework:dem.save', 'Enregistrer le statut')}</Button>
      </form>
    </div>
  );
}

function Coordination({ s, t }) {
  return (
    <div className="space-y-2 text-sm">
      <p className="text-ada-ink-2">{t('casework:coord.intro', 'Les orientations passent par les deux circuits existants, avec l’accord de la personne. Rien n’est transmis automatiquement.')}</p>
      {s.referrals.length ? <ul className="space-y-1">{s.referrals.map((r) => <li key={r.id}><Link className="underline underline-offset-2" to={`/pro/orientations/${encodeURIComponent(r.id)}`}>{r.toName}</Link> · {r.status} · {formatDate(r.createdAt)}</li>)}</ul>
        : <p className="text-ada-ink-2">{t('casework:coord.none', 'Aucune orientation envoyée depuis ce dossier.')}</p>}
    </div>
  );
}

// R11 phase C: « Rapports & documents » — the individual documents of the case (CaseDocuments: list, editor, sharing, acknowledgement)
function Documents({ caseId, t }) {
  return (
    <div className="space-y-2 text-sm">
      <p className="text-ada-ink-2">{t('casework:docs.intro', 'Les pièces restent dans le coffre ou le dossier partagé de la personne ; seuls les documents d’accompagnement de la structure sont listés ici.')}</p>
      <CaseDocuments caseId={caseId} />
    </div>
  );
}

function Tasks({ s, L, t, busy, run, text }) {
  const [f, setF] = useState({ taskTypeCode: 'FOLLOW_UP', assigneeKind: 'PROFESSIONAL', dueAt: '', priority: 'NORMAL', detail: '' });
  const add = async (e) => { e.preventDefault(); if (await run({ action: 'task_create', ...f, dueAt: f.dueAt ? new Date(f.dueAt).toISOString() : undefined, idempotencyKey: key() }, t('casework:tasks.added', 'Tâche ajoutée.'), { textField: 'detail', visibility: f.assigneeKind === 'CITIZEN' ? 'CITIZEN' : 'INTERNAL' })) setF({ ...f, detail: '' }); };
  return (
    <div className="space-y-3 text-sm">
      <ul className="space-y-2">{s.tasks.map((x) => (
        <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-ada-line p-2" data-testid="case-task">
          <span>{labelOf(L.taskTypes, x.taskTypeCode)} · {labelOf(L.assignees, x.assigneeKind)} · {labelOf(L.taskStatuses, x.status)}{x.dueAt ? ` · ${formatDate(x.dueAt)}` : ''}{text(x.detail, x.ref) ? ` — ${text(x.detail, x.ref)}` : ''}</span>
          {!['DONE', 'CANCELLED'].includes(x.status) ? <Button size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'task_update', taskId: x.id, status: 'DONE', expectedUpdatedAt: x.updatedAt }, t('casework:tasks.done', 'Tâche terminée.'))}>{t('casework:tasks.mark_done', 'Marquer comme faite')}</Button> : null}
        </li>))}</ul>
      <form onSubmit={add} className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1"><span className="block font-medium">{t('casework:tasks.type', 'Type')}</span><select className={ctl} value={f.taskTypeCode} onChange={(e) => setF({ ...f, taskTypeCode: e.target.value })}>
          {Object.entries(L.taskTypes).filter(([k]) => !['CASE_HANDOVER', 'CASE_REVIEW_ESCALATION', 'CHANGE_OF_PROFESSIONAL_REQUESTED'].includes(k) && !k.startsWith('CITIZEN_CHANGE_')).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="space-y-1"><span className="block font-medium">{t('casework:tasks.who', 'Pour qui')}</span><select className={ctl} value={f.assigneeKind} onChange={(e) => setF({ ...f, assigneeKind: e.target.value })}>
          {['PROFESSIONAL', 'CITIZEN'].map((k) => <option key={k} value={k}>{L.assignees[k]}</option>)}</select></label>
        <label className="space-y-1"><span className="block font-medium">{t('casework:tasks.due', 'Échéance')}</span><input type="date" className={ctl} value={f.dueAt} onChange={(e) => setF({ ...f, dueAt: e.target.value })} /></label>
        <label className="space-y-1"><span className="block font-medium">{t('casework:tasks.priority', 'Priorité (choisie par vous)')}</span><select className={ctl} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{Object.entries(L.priorities).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        {s.narrative !== 'refused' ? <label className="space-y-1 sm:col-span-2"><span className="block font-medium">{t('casework:tasks.detail', 'Détail (facultatif)')}</span><input className={ctl} maxLength={1000} value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} /></label> : null}
        <Button type="submit" size="sm" disabled={busy}>{t('casework:tasks.add', 'Ajouter la tâche')}</Button>
      </form>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => run({ action: 'escalate' }, t('casework:tasks.escalated', 'Revue demandée aux responsables.'))}>{t('casework:tasks.escalate', 'Demander une revue aux responsables')}</Button>
    </div>
  );
}

function Closure({ s, live, L, t, busy, run }) {
  const [reason, setReason] = useState(''); const [goals, setGoals] = useState({}); const [kind, setKind] = useState('FOLLOW_UP');
  const ep = live[live.length - 1];
  const closed = s.episodes.filter((e) => e.status === 'CLOSED');
  return (
    <div className="space-y-3 text-sm">
      {ep ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); run({ action: 'episode_close', episodeId: ep.id, reasonCode: reason, goals: Object.entries(goals).map(([goalKey, value]) => ({ goalKey, value })) }, t('casework:closure.done', 'Accompagnement terminé. Les objectifs sans réponse sont notés « inconnu ».')); }}>
          <p className="text-ada-ink-2">{t('casework:closure.intro', 'Faites le bilan avec la personne. Terminer n’efface rien et ne retire aucun autre service. Un objectif sans réponse reste « inconnu », jamais « atteint ».')}</p>
          <label className="block space-y-1"><span className="block font-medium">{t('casework:closure.reason', 'Motif de fin')}</span><select className={ctl} value={reason} onChange={(e) => setReason(e.target.value)} required>
            <option value="">{t('casework:intake.choose', 'Choisir…')}</option>{Object.entries(L.closureReasons).filter(([k]) => k !== 'ORGANISATION_CLOSED').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          {s.plan.goals.filter((g) => g.status !== 'ABANDONED').map((g) => (
            <label key={g.goalKey} className="block space-y-1"><span className="block">{t('casework:closure.goal', 'Objectif v{{v}} : résultat', { v: g.version })}</span>
              <select className={ctl} value={goals[g.goalKey] || 'UNKNOWN'} onChange={(e) => setGoals({ ...goals, [g.goalKey]: e.target.value })}>{['ACHIEVED', 'PARTLY_ACHIEVED', 'NOT_ACHIEVED', 'UNKNOWN'].map((k) => <option key={k} value={k}>{L.achievement[k]}</option>)}</select></label>))}
          <Button type="submit" size="sm" disabled={busy || !reason}>{t('casework:closure.submit', 'Terminer l’accompagnement')}</Button>
          {ep.status === 'ACTIVE' ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'episode_status', episodeId: ep.id, status: 'PAUSED' }, t('casework:closure.paused', 'Accompagnement suspendu.'))}>{t('casework:closure.pause', 'Suspendre')}</Button> : null}
          {ep.status === 'PAUSED' ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'episode_status', episodeId: ep.id, status: 'ACTIVE' }, t('casework:closure.resumed', 'Accompagnement repris.'))}>{t('casework:closure.resume', 'Reprendre')}</Button> : null}
        </form>) : (
        <div className="space-y-2">
          <p className="text-ada-ink-2">{t('casework:closure.none_live', 'Aucun accompagnement en cours. Vous pouvez proposer un suivi : la personne l’accepte ou le refuse dans son espace.')}</p>
          <label className="block space-y-1"><span className="block font-medium">{t('casework:closure.propose_kind', 'Proposer')}</span><select className={ctl} value={kind} onChange={(e) => setKind(e.target.value)}>{['FOLLOW_UP', 'ONGOING', 'TRIAGE'].map((k) => <option key={k} value={k}>{L.kinds[k]}</option>)}</select></label>
          <Button size="sm" disabled={busy} onClick={() => run({ action: 'episode_open', kind, idempotencyKey: key() }, t('casework:closure.proposed', 'Proposition enregistrée.'))}>{t('casework:closure.propose', 'Proposer')}</Button>
          {closed.length ? <Button size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'episode_reopen', episodeId: closed[closed.length - 1].id, idempotencyKey: key() }, t('casework:closure.reopened', 'Nouvel accompagnement ouvert à la suite du précédent (l’historique est conservé).'))}>{t('casework:closure.reopen', 'Rouvrir (nouvel accompagnement lié)')}</Button> : null}
        </div>)}
    </div>
  );
}

function History({ s, L, t }) {
  return (
    <div className="space-y-2 text-sm">
      {s.grants.length ? <p className="text-ada-ink-2">{s.grants.map((g) => t('casework:history.grant', 'Accès donné par la personne ({{via}}) le {{date}}{{revoked}}', { via: g.grantedVia, date: formatDate(g.createdAt), revoked: g.revokedAt ? ` — ${formatDate(g.revokedAt)}` : '' })).join(' · ')}</p>
        : <p className="text-ada-ink-2">{t('casework:history.anchor', 'Dossier de la structure ouvert à la suite d’un rendez-vous : aucun document de la personne n’y est partagé.')}</p>}
      <ol className="space-y-1" data-testid="case-timeline">{s.timeline.map((e, i) => (
        <li key={`${e.at}-${i}`}><time dateTime={String(e.at)}>{formatDateTime(e.at)}</time> · {e.type === 'contact' ? `${labelOf(L.channels, e.kind)} (${labelOf(L.attendance, e.to)})` : e.type === 'outcome' ? `${e.kind}: ${e.to}` : `${e.kind}${e.to ? ` → ${e.to}` : ''}`}</li>))}</ol>
    </div>
  );
}
