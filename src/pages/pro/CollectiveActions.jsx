// @ts-nocheck
/**
 * R11-X M03 — « Actions collectives » of the structure (route /pro/actions-collectives; GET/POST /api/pro/collective, api/_services/collective-actions.js).
 * Sessions of a programme (budget, language, employment, rights…) with schedule, place, capacity, accessibility, responsible staff; online registration
 * through the ADA events after the ADA editorial approval, or on-site only; attendance as COUNTS; an aggregate report with denominators (CSV: small cells
 * masked). The structure never sees who registered. Failures are said as they are (DegradedNotice, M13); nothing is kept in the browser.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import DegradedNotice from '@/components/DegradedNotice';
import { NotYetOpenNotice } from '@/components/pro/NotYetOpen';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { formatDateTime, useT } from '@/i18n';
import { classifyFailure, retryRead } from '@/lib/degradedState';

const API = '/api/pro/collective';
const field = 'mt-1 block w-full min-h-11 rounded-md border border-ada-line bg-ada-surface px-3 py-2 text-ada-ink';
const label = 'block text-sm font-medium text-ada-ink';
const EMPTY = { programmeCode: 'BUDGET', registrationMode: 'ONLINE', seriesLabel: '', title: '', summary: '', body: '', startsAt: '', endsAt: '', registrationClosesAt: '',
  venueName: '', venueAddress: '', venueCommune: 'Strasbourg', capacity: 12, accessibilityFeatures: [], accessibilityNote: '', responsibleProUserIds: [] };
const toLocal = (v) => (v ? new Date(v).toISOString().slice(0, 16) : '');
const toIso = (v) => (v ? new Date(v).toISOString() : null);

function useCollectiveLabels(t) {
  return {
    programme: (c) => ({
      BUDGET: t('collective:programme.BUDGET', 'Budget'), LANGUAGE: t('collective:programme.LANGUAGE', 'Langue française'), EMPLOYMENT: t('collective:programme.EMPLOYMENT', 'Emploi'),
      RIGHTS: t('collective:programme.RIGHTS', 'Accès aux droits'), DIGITAL_INCLUSION: t('collective:programme.DIGITAL_INCLUSION', 'Inclusion numérique'),
      ADMIN_SUPPORT_GROUP: t('collective:programme.ADMIN_SUPPORT_GROUP', 'Démarches administratives en groupe'), INCLUSION: t('collective:programme.INCLUSION', 'Inclusion sociale'),
      OTHER: t('collective:programme.OTHER', 'Autre'),
    }[c] || c),
    mode: (m) => (m === 'ON_SITE_ONLY' ? t('collective:mode.ON_SITE_ONLY', 'Sur place uniquement (non publiée)') : t('collective:mode.ONLINE', 'Inscription en ligne (après validation ADA)')),
    state: (s) => ({
      draft: t('collective:state.draft', 'Brouillon'), review: t('collective:state.review', 'En relecture ADA'), published: t('collective:state.published', 'Publiée'),
      cancelled: t('collective:state.cancelled', 'Annulée'), withdrawn: t('collective:state.withdrawn', 'Retirée'),
    }[s] || s),
    feature: (f) => ({
      STEP_FREE_ACCESS: t('collective:feature.STEP_FREE_ACCESS', 'Accès de plain-pied'), ACCESSIBLE_TOILETS: t('collective:feature.ACCESSIBLE_TOILETS', 'Toilettes accessibles'),
      LSF_INTERPRETATION: t('collective:feature.LSF_INTERPRETATION', 'Interprétation LSF'), LIVE_CAPTIONS: t('collective:feature.LIVE_CAPTIONS', 'Sous-titrage en direct'),
      HEARING_LOOP: t('collective:feature.HEARING_LOOP', 'Boucle magnétique'), FALC_MATERIALS: t('collective:feature.FALC_MATERIALS', 'Supports en FALC'),
      LARGE_PRINT_MATERIALS: t('collective:feature.LARGE_PRINT_MATERIALS', 'Supports en gros caractères'), QUIET_SPACE: t('collective:feature.QUIET_SPACE', 'Espace calme'),
      ASSISTANCE_ANIMALS_WELCOME: t('collective:feature.ASSISTANCE_ANIMALS_WELCOME', 'Chiens d’assistance bienvenus'), ACCOMPANYING_PERSON: t('collective:feature.ACCOMPANYING_PERSON', 'Personne accompagnante'),
    }[f] || f),
  };
}

export default function CollectiveActions() {
  const { t } = useT('collective');
  const L = useCollectiveLabels(t);
  const uid = useId();
  const [data, setData] = useState(null);
  const [state, setState] = useState('loading');
  const [failure, setFailure] = useState(null);
  const [form, setForm] = useState(null);   // { id?, ...EMPTY }
  const [notice, setNotice] = useState('');
  const [report, setReport] = useState(null);
  const [period, setPeriod] = useState({ from: '', to: '' });

  const load = useCallback(async () => {
    setFailure(null);
    try {
      setData(await retryRead(() => proRdvRequest(API, { query: { view: 'list' } })));
      setState('ready');
    } catch (e) {
      const f = classifyFailure(e);
      setState(f.kind === 'NOT_OPEN' ? 'closed' : 'error'); setFailure(f);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const write = async (body, done, what) => {
    setFailure(null); setNotice('');
    try {
      const out = await proRdvRequest(API, { method: 'POST', body });
      setNotice(done); await load(); return out;
    } catch (e) {
      const f = classifyFailure(e, { write: true });
      setFailure({ ...f, what, problems: e?.payload?.problems || [] });
      return null;
    }
  };
  const save = async (ev) => {
    ev.preventDefault();
    const body = { ...form, action: form.id ? 'update' : 'create', capacity: Number(form.capacity), startsAt: toIso(form.startsAt), endsAt: toIso(form.endsAt), registrationClosesAt: toIso(form.registrationClosesAt) };
    const out = await write(body, t('collective:saved', 'Séance enregistrée.'), t('collective:what.session', 'la séance'));
    if (out) setForm(null);
  };
  const loadReport = async (format) => {
    setFailure(null);
    try {
      const out = await retryRead(() => proRdvRequest(API, { query: { view: 'report', from: period.from, to: period.to, format } }));
      if (format === 'csv') {
        const url = URL.createObjectURL(new Blob([typeof out === 'string' ? out : ''], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a'); a.href = url; a.download = 'actions-collectives.csv'; a.click(); URL.revokeObjectURL(url);
      } else setReport(out);
    } catch (e) { setFailure(classifyFailure(e)); }
  };

  if (state === 'loading') return <p role="status">{t('collective:loading', 'Chargement…')}</p>;
  if (state === 'closed') return <NotYetOpenNotice />;
  if (state === 'error') return <DegradedNotice failure={failure} onRetry={load} what={t('collective:what.list', 'la liste des actions collectives')} />;

  const edit = (a) => setForm(a ? { ...EMPTY, ...a, startsAt: toLocal(a.startsAt), endsAt: toLocal(a.endsAt), registrationClosesAt: toLocal(a.registrationClosesAt),
    responsibleProUserIds: a.responsible.map((r) => r.id), seriesLabel: a.seriesLabel || '', accessibilityNote: a.accessibilityNote || '' } : { ...EMPTY });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const toggle = (k, v) => setForm({ ...form, [k]: form[k].includes(v) ? form[k].filter((x) => x !== v) : [...form[k], v] });

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-ada-ink">{t('collective:title', 'Actions collectives')}</h1>
        <p className="max-w-3xl text-ada-ink-2">{t('collective:intro', 'Ateliers et séances de groupe de votre structure. La publication en ligne passe par la relecture d’AccesDirectAide. Vous voyez des nombres (inscrits, places, besoins d’accessibilité, présences), jamais l’identité des participants.')}</p>
        <p className="max-w-3xl text-sm text-ada-ink-3" data-testid="collective-waitlist-note">{data.waitlist?.available
          ? t('collective:waitlist.note_available', 'Liste d’attente : quand une séance publiée est complète, les personnes peuvent rejoindre sa liste d’attente. Une place libérée est proposée automatiquement à la première personne en attente, qui a 24 heures au plus pour l’accepter (jamais après la fin des inscriptions). Vous voyez la liste dans l’ordre, sans aucune identité.')
          : t('collective:waitlist_note', 'Liste d’attente : pas encore disponible pour les actions collectives. Quand une séance est complète, proposez une autre date.')}</p>
      </header>
      <p role="status" aria-live="polite" className="text-ada-ink">{notice}</p>
      {failure && <DegradedNotice failure={failure} onRetry={failure.writeLost ? undefined : load} what={failure.what} />}
      {failure?.problems?.length > 0 && (
        <ul className="list-disc ps-5 text-sm text-ada-ink" aria-label={t('collective:problems', 'À compléter avant l’envoi')}>
          {failure.problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}

      {!form && <Button type="button" className="min-h-11" onClick={() => edit(null)}>{t('collective:new', 'Nouvelle séance')}</Button>}

      {form && (
        <form onSubmit={save} className="space-y-4 rounded-xl border border-ada-line bg-ada-surface p-4" aria-labelledby={`${uid}-f`}>
          <h2 id={`${uid}-f`} className="text-lg font-semibold text-ada-ink">{form.id ? t('collective:edit', 'Modifier la séance') : t('collective:new', 'Nouvelle séance')}</h2>
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-semibold text-ada-ink">{t('collective:legend.programme', 'Programme')}</legend>
            <label className={label}>{t('collective:field.programme', 'Thème')}
              <select className={field} value={form.programmeCode} onChange={set('programmeCode')}>{data.programmes.map((c) => <option key={c} value={c}>{L.programme(c)}</option>)}</select>
            </label>
            <label className={label}>{t('collective:field.mode', 'Inscription')}
              <select className={field} value={form.registrationMode} onChange={set('registrationMode')} disabled={Boolean(form.id) && form.status !== 'draft'}>
                {data.registrationModes.map((m) => <option key={m} value={m}>{L.mode(m)}</option>)}
              </select>
            </label>
            <label className={label}>{t('collective:field.series', 'Cycle (facultatif)')}<input className={field} value={form.seriesLabel} onChange={set('seriesLabel')} maxLength={120} /></label>
            <label className={label}>{t('collective:field.title', 'Titre')}<input className={field} value={form.title} onChange={set('title')} required maxLength={200} /></label>
            <label className={`${label} sm:col-span-2`}>{t('collective:field.summary', 'Résumé')}<input className={field} value={form.summary} onChange={set('summary')} maxLength={400} /></label>
            <label className={`${label} sm:col-span-2`}>{t('collective:field.body', 'Programme de la séance')}<textarea className={field} rows={4} value={form.body} onChange={set('body')} maxLength={20000} /></label>
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold text-ada-ink">{t('collective:legend.schedule', 'Date et lieu')}</legend>
            <label className={label}>{t('collective:field.starts', 'Début')}<input type="datetime-local" className={field} value={form.startsAt} onChange={set('startsAt')} required /></label>
            <label className={label}>{t('collective:field.ends', 'Fin')}<input type="datetime-local" className={field} value={form.endsAt} onChange={set('endsAt')} required /></label>
            <label className={label}>{t('collective:field.closes', 'Fin des inscriptions (facultatif)')}<input type="datetime-local" className={field} value={form.registrationClosesAt} onChange={set('registrationClosesAt')} /></label>
            <label className={label}>{t('collective:field.venue', 'Lieu')}<input className={field} value={form.venueName} onChange={set('venueName')} maxLength={160} /></label>
            <label className={label}>{t('collective:field.address', 'Adresse')}<input className={field} value={form.venueAddress} onChange={set('venueAddress')} maxLength={300} /></label>
            <label className={label}>{t('collective:field.commune', 'Commune')}<input className={field} value={form.venueCommune} onChange={set('venueCommune')} maxLength={120} /></label>
            <label className={label}>{t('collective:field.capacity', 'Nombre de places')}<input type="number" min={1} max={5000} className={field} value={form.capacity} onChange={set('capacity')} required /></label>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ada-ink">{t('collective:legend.accessibility', 'Accessibilité (obligatoire : ce qui est proposé, ou une note « non accessible »)')}</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {data.accessibilityFeatures.map((f) => (
                <label key={f} className="flex min-h-11 items-center gap-2 text-sm text-ada-ink">
                  <input type="checkbox" className="h-5 w-5" checked={form.accessibilityFeatures.includes(f)} onChange={() => toggle('accessibilityFeatures', f)} />{L.feature(f)}
                </label>
              ))}
            </div>
            <label className={`${label} mt-2`}>{t('collective:field.access_note', 'Note d’accessibilité')}<input className={field} value={form.accessibilityNote} onChange={set('accessibilityNote')} maxLength={1000} /></label>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ada-ink">{t('collective:legend.staff', 'Personnes responsables (membres de la structure)')}</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {data.staff.map((s) => (
                <label key={s.id} className="flex min-h-11 items-center gap-2 text-sm text-ada-ink">
                  <input type="checkbox" className="h-5 w-5" checked={form.responsibleProUserIds.includes(s.id)} onChange={() => toggle('responsibleProUserIds', s.id)} />{s.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" className="min-h-11">{t('collective:save', 'Enregistrer')}</Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setForm(null)}>{t('collective:cancel_edit', 'Annuler')}</Button>
          </div>
        </form>
      )}

      <section aria-labelledby={`${uid}-l`} className="space-y-3">
        <h2 id={`${uid}-l`} className="text-lg font-semibold text-ada-ink">{t('collective:sessions', 'Séances')}</h2>
        {data.activities.length === 0 && <p className="text-ada-ink-2">{t('collective:empty', 'Aucune séance pour le moment.')}</p>}
        <ul className="space-y-3">
          {data.activities.map((a) => <Session key={a.id} a={a} L={L} t={t} edit={edit} write={write} waitlist={Boolean(data.waitlist?.available)} />)}
        </ul>
      </section>

      <section aria-labelledby={`${uid}-r`} className="space-y-3 rounded-xl border border-ada-line bg-ada-surface p-4">
        <h2 id={`${uid}-r`} className="text-lg font-semibold text-ada-ink">{t('collective:report.title', 'Bilan de la période')}</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className={label}>{t('collective:report.from', 'Du')}<input type="date" className={field} value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} /></label>
          <label className={label}>{t('collective:report.to', 'Au')}<input type="date" className={field} value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} /></label>
          <Button type="button" className="min-h-11" onClick={() => loadReport('json')}>{t('collective:report.show', 'Afficher')}</Button>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => loadReport('csv')}>{t('collective:report.csv', 'Exporter (CSV, petits nombres masqués)')}</Button>
        </div>
        {report && <Report r={report.report} period={report.period} t={t} L={L} />}
      </section>
    </div>
  );
}

function Session({ a, L, t, edit, write, waitlist }) {
  const [att, setAtt] = useState({ registeredAttended: a.attendance?.registeredAttended ?? 0, noShow: a.attendance?.noShow ?? 0, walkIn: a.attendance?.walkIn ?? 0 });
  const [note, setNote] = useState('');
  const started = a.startsAt && new Date(a.startsAt) <= new Date();
  const fmt = (d) => (d ? new Date(d).toLocaleString() : '—');
  const num = (k) => (e) => setAtt({ ...att, [k]: Number(e.target.value) });
  const what = t('collective:what.session', 'la séance');
  return (
    <li className="rounded-xl border border-ada-line bg-ada-surface p-4 text-ada-ink">
      <h3 className="font-semibold">{a.title} <span className="text-sm font-normal text-ada-ink-3">— {L.programme(a.programmeCode)} · {L.state(a.status)}</span></h3>
      <p className="text-sm">{fmt(a.startsAt)} · {a.venueName || '—'} · {L.mode(a.registrationMode)}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 text-sm sm:grid-cols-4">
        <dt>{t('collective:count.capacity', 'Places')}</dt><dd>{a.counts.capacity ?? '—'}</dd>
        <dt>{t('collective:count.registered', 'Inscrits')}</dt><dd>{a.counts.registered}</dd>
        <dt>{t('collective:count.remaining', 'Places restantes')}</dt><dd>{a.counts.remaining}</dd>
        <dt>{t('collective:count.responsible', 'Responsables')}</dt><dd>{a.responsible.map((r) => r.label).join(', ') || '—'}</dd>
        {waitlist && a.registrationMode === 'ONLINE' && <>
          <dt>{t('collective:count.offered', 'Places proposées (réponse attendue)')}</dt><dd data-testid="collective-count-offered">{a.counts.offered ?? 0}</dd>
          <dt>{t('collective:count.waitlisted', 'En liste d’attente')}</dt><dd data-testid="collective-count-waitlisted">{a.counts.waitlisted ?? 0}</dd>
        </>}
      </dl>
      {Object.keys(a.counts.needs).length > 0 && (
        <p className="mt-1 text-sm">{t('collective:count.needs', 'Besoins d’accessibilité indiqués :')} {Object.entries(a.counts.needs).map(([k, n]) => `${L.feature(k)} (${n})`).join(', ')}</p>
      )}
      {a.reviewNote && a.status === 'draft' && <p className="mt-1 text-sm">{t('collective:review_note', 'Retour de la relecture ADA :')} {a.reviewNote}</p>}
      {a.problems.length > 0 && a.status === 'draft' && <p className="mt-1 text-sm">{t('collective:incomplete', 'À compléter :')} {a.problems.join(', ')}</p>}
      {a.canEdit && (
        <div className="mt-3 flex flex-wrap gap-2">
          {['draft', 'review'].includes(a.status) && <Button type="button" variant="outline" className="min-h-11" onClick={() => edit(a)}>{t('collective:edit', 'Modifier la séance')}</Button>}
          {a.status === 'draft' && a.registrationMode === 'ONLINE' && <Button type="button" className="min-h-11" onClick={() => write({ action: 'submit', id: a.id }, t('collective:submitted', 'Séance envoyée à la relecture ADA.'), what)}>{t('collective:submit', 'Envoyer à la relecture ADA')}</Button>}
          {['draft', 'review'].includes(a.status) && <Button type="button" variant="outline" className="min-h-11" onClick={() => write({ action: 'delete', id: a.id }, t('collective:deleted', 'Séance supprimée.'), what)}>{t('collective:delete', 'Supprimer le brouillon')}</Button>}
        </div>
      )}
      {waitlist && a.registrationMode === 'ONLINE' && ['published', 'cancelled'].includes(a.status) && <WaitlistPanel a={a} t={t} write={write} />}
      {a.canEdit && a.status === 'published' && !started && (
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); write({ action: 'cancel', id: a.id, note }, t('collective:cancelled', 'Séance annulée : les personnes inscrites sont prévenues dans leur espace.'), what); }}>
          <label className="block text-sm font-medium text-ada-ink">{t('collective:cancel_note', 'Motif de l’annulation (10 caractères au moins)')}
            <input className="mt-1 block min-h-11 rounded-md border border-ada-line bg-ada-surface px-3" value={note} onChange={(e) => setNote(e.target.value)} minLength={10} required />
          </label>
          <Button type="submit" variant="outline" className="min-h-11">{t('collective:cancel_session', 'Annuler la séance')}</Button>
        </form>
      )}
      {a.canEdit && started && a.status !== 'cancelled' && (a.status === 'published' || a.registrationMode === 'ON_SITE_ONLY') && (
        <form className="mt-3" onSubmit={(e) => { e.preventDefault(); write({ action: 'attendance', id: a.id, ...att }, t('collective:attendance_saved', 'Présences enregistrées (nombres uniquement).'), t('collective:what.attendance', 'les présences')); }}>
          <fieldset className="flex flex-wrap items-end gap-3">
            <legend className="text-sm font-semibold">{t('collective:attendance', 'Présences (nombres, jamais de noms)')}</legend>
            {a.registrationMode === 'ONLINE' && <>
              <label className="block text-sm">{t('collective:att.came', 'Inscrits venus')}<input type="number" min={0} className="mt-1 block min-h-11 w-24 rounded-md border border-ada-line px-2" value={att.registeredAttended} onChange={num('registeredAttended')} /></label>
              <label className="block text-sm">{t('collective:att.no_show', 'Inscrits absents')}<input type="number" min={0} className="mt-1 block min-h-11 w-24 rounded-md border border-ada-line px-2" value={att.noShow} onChange={num('noShow')} /></label>
            </>}
            <label className="block text-sm">{t('collective:att.walk_in', 'Venus sans inscription')}<input type="number" min={0} className="mt-1 block min-h-11 w-24 rounded-md border border-ada-line px-2" value={att.walkIn} onChange={num('walkIn')} /></label>
            <Button type="submit" className="min-h-11">{t('collective:att.save', 'Enregistrer les présences')}</Button>
          </fieldset>
        </form>
      )}
    </li>
  );
}

/**
 * R12 — the waiting list of one session (GET ?view=waitlist): the entries IN ORDER, without any person (rank, state, joining time, deadline of an offer);
 * the administrator or a responsible member may settle it now (POST settle_waitlist: lapsed offers expire, freed places are offered in order — the
 * same rule every change of the event applies; nobody is chosen by hand). Loading and results are announced (role=status).
 */
function WaitlistPanel({ a, t, write }) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(null);
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState(null);
  const what = t('collective:what.waitlist', 'la liste d’attente');
  const fetchList = useCallback(async () => {
    setFailure(null); setStatus(t('collective:waitlist.loading', 'Chargement de la liste d’attente…'));
    try {
      const out = await retryRead(() => proRdvRequest(API, { query: { view: 'waitlist', id: a.id } }));
      setList(out);
      setStatus(out.entries.length === 0 ? t('collective:waitlist.empty', 'Personne n’est en liste d’attente.') : t('collective:waitlist.loaded', 'Liste d’attente : {{n}} entrée(s), dans l’ordre.', { n: out.entries.length }));
    } catch (e) { setStatus(''); setFailure(classifyFailure(e)); }
  }, [a.id, t]);
  const toggle = () => { const next = !open; setOpen(next); if (next) fetchList(); };
  const settle = async () => {
    const out = await write({ action: 'settle_waitlist', id: a.id }, t('collective:waitlist.settled_short', 'Liste d’attente mise à jour.'), what);
    if (out) {
      await fetchList();
      setStatus(t('collective:waitlist.settled', 'Liste d’attente mise à jour : {{offered}} place(s) proposée(s), {{expired}} proposition(s) expirée(s).', { offered: out.offered, expired: out.expired }));
    }
  };
  const line = (e) => (e.state === 'OFFERED' ? t('collective:waitlist.offered', 'Place proposée — réponse attendue avant le {{date}}', { date: formatDateTime(e.offerExpiresAt) })
    : e.state === 'LAPSED' ? t('collective:waitlist.lapsed', 'Proposition expirée le {{date}} — la place revient à la personne suivante', { date: formatDateTime(e.offerExpiresAt) })
      : t('collective:waitlist.waiting', 'En attente depuis le {{date}}', { date: formatDateTime(e.joinedAt) }));
  const tone = (state) => (state === 'OFFERED' ? 'border-ada-info/40 bg-ada-info-soft' : state === 'LAPSED' ? 'border-ada-warning/40 bg-ada-warning-soft' : 'border-ada-line bg-ada-surface');
  return (
    <section className="mt-3 rounded-lg border border-ada-line p-3" aria-labelledby={`${uid}-h`} data-testid="collective-waitlist">
      <div className="flex flex-wrap items-center gap-2">
        <h4 id={`${uid}-h`} className="font-semibold">{t('collective:waitlist.title', 'Liste d’attente')}</h4>
        <Button type="button" variant="outline" className="min-h-11" aria-expanded={open} aria-controls={`${uid}-p`} onClick={toggle}>
          {open ? t('collective:waitlist.hide', 'Masquer la liste d’attente') : t('collective:waitlist.show', 'Voir la liste d’attente')}
        </Button>
      </div>
      <p role="status" aria-live="polite" className="mt-1 text-sm text-ada-ink-2">{status}</p>
      {failure && <DegradedNotice failure={failure} onRetry={fetchList} what={what} />}
      {open && list && (
        <div id={`${uid}-p`} className="mt-2 space-y-2">
          <p className="text-sm text-ada-ink-3">{t('collective:waitlist.privacy', 'Ni nom ni besoin d’accessibilité : seulement l’ordre, l’état et les dates.')}</p>
          {list.entries.length > 0 && (
            <ol className="space-y-1" aria-label={t('collective:waitlist.title', 'Liste d’attente')} data-testid="collective-waitlist-entries">
              {list.entries.map((e) => (
                <li key={e.rank} className={`rounded-md border px-3 py-2 text-sm ${tone(e.state)}`}>
                  <span className="font-semibold">{t('collective:waitlist.rank', 'N° {{rank}}', { rank: e.rank })}</span> — {line(e)}
                </li>
              ))}
            </ol>
          )}
          {list.canEdit && a.status === 'published' && (
            <div className="space-y-1">
              <p className="text-sm text-ada-ink-3" id={`${uid}-s`}>{t('collective:waitlist.settle_help', 'Les places libérées sont proposées automatiquement, dans l’ordre d’arrivée. Ce bouton traite tout de suite les propositions arrivées à échéance. Personne n’est choisi à la main.')}</p>
              <Button type="button" className="min-h-11" aria-describedby={`${uid}-s`} onClick={settle}>{t('collective:waitlist.settle', 'Proposer maintenant les places libérées')}</Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Report({ r, period, t, L }) {
  const pct = (x) => (x.value === null ? t('collective:report.na', 'non calculable') : `${x.value} % (${x.numerator} / ${x.denominator})`);
  return (
    <div className="space-y-2 text-sm text-ada-ink">
      <p>{t('collective:report.period', 'Séances commençant du {{from}} au {{to}}.', { from: period.from, to: period.to })}</p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
        <dt>{t('collective:report.planned', 'Séances prévues (hors annulées)')}</dt><dd>{r.sessions.planned}</dd>
        <dt>{t('collective:report.held', 'Séances passées')}</dt><dd>{r.sessions.held}</dd>
        <dt>{t('collective:report.cancelled', 'Séances annulées')}</dt><dd>{r.sessions.cancelled}</dd>
        <dt>{t('collective:report.places', 'Places offertes en ligne')}</dt><dd>{r.places.offeredOnline}</dd>
        <dt>{t('collective:report.fill', 'Taux de remplissage')}</dt><dd>{pct(r.registrations.fillRate)}</dd>
        <dt>{t('collective:report.recorded', 'Séances avec présences renseignées')}</dt><dd>{r.attendance.sessionsRecorded}</dd>
        <dt>{t('collective:report.not_recorded', 'Séances sans présences renseignées (non comptées)')}</dt><dd>{r.attendance.sessionsNotRecorded}</dd>
        <dt>{t('collective:report.attended', 'Participants présents (inscrits + sans inscription)')}</dt><dd>{r.attendance.total}</dd>
        <dt>{t('collective:report.rate', 'Taux de présence des inscrits')}</dt><dd>{pct(r.attendance.attendanceRate)}</dd>
        <dt>{t('collective:report.matched', 'Besoins d’accessibilité avec aménagement annoncé')}</dt><dd>{pct(r.accessibility.matchedByAnnouncedArrangement)}</dd>
      </dl>
      <ul className="list-disc ps-5">
        {Object.entries(r.byProgramme).map(([code, b]) => <li key={code}>{t('collective:report.programme_line', '{{programme}} : {{sessions}} séance(s), {{attended}} présent(s)', { programme: L.programme(code), sessions: b.sessions, attended: b.attended })}</li>)}
      </ul>
      <p className="text-ada-ink-3">{t('collective:report.method', 'Le taux de présence ne compte que les séances dont les présences ont été renseignées. « Aménagement annoncé » ne prouve pas que le besoin a été satisfait.')}</p>
    </div>
  );
}
