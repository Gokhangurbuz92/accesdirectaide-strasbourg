// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import SEO from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { useT, formatDate } from '@/i18n';
import { labelOf, useCaseworkLabels } from '@/lib/caseworkLabels';
import { useCaseLabels } from '@/lib/caseLabelsI18n';
import { refusalReasonText } from '@/lib/refusalReasons';
import { usePilotageLabels } from '@/lib/pilotageLabels';
import { isNotOpenRefusal } from '@/lib/proModules';
import LegalBasisDeclaration from '@/components/pro/LegalBasisDeclaration';
import { isLegalBasisRefusal } from '@/config/legalBasis';

/**
 * R11-M — « Pilotage » (/pro/pilotage; directive 03 §13, directive 01 §9 PRO-07, addendum 02 §6). The member's own counts (every member) and, for the
 * administrators and unit managers, the organisation dashboard of real recorded facts: each figure with its definition inline, its denominator and its
 * unknown share; the person's answers with eligible / respondents apart and only from 5 respondents; no ranking, no per-professional figure, no causal
 * claim. The aggregate « Impact » report (/pro/reports) stays as it is. Server: api/_handlers/pro/pilotage.js (capability pro.outcome_measurement).
 */
const PERIOD_KINDS = ['month', 'quarter', 'year', 'month_to_date'];
const SECTIONS = ['operations', 'requests', 'attendance', 'referrals', 'outcomes', 'quality'];

function useCodeLabel() {
  const { t } = useT('pilotage');
  const P = usePilotageLabels(); const W = useCaseworkLabels(); const C = useCaseLabels();
  return (code) => {
    const c = String(code);
    if (c.includes('·')) { const [v, src] = c.split('·'); return `${P.codes[v] || W.achievement?.[v] || v} (${P.codes[src] || src})`; }
    return P.codes[c] || W.closureReasons?.[c] || W.achievement?.[c] || W.applicationStatuses?.[c] || W.officialResponses?.[c] || W.channels?.[c] || C.response?.[c]
      || (['NOT_SUITABLE', 'NO_CAPACITY', 'OTHER'].includes(c) ? refusalReasonText(t, c) : '') || c;
  };
}

function Value({ r, k }) {
  const { t } = useT('pilotage');
  if (r.value && typeof r.value === 'object' && 'n' in r.value) {
    const v = r.value;
    return <span>{v.median === null ? t('pilotage:value.too_few_median', 'Trop peu de réponses pour une médiane ({{n}})', { n: v.n })
      : t('pilotage:value.distribution', 'Médiane {{median}} h · 90e centile {{p90}} · {{n}} réponses', { median: v.median, p90: v.p90 === null ? t('pilotage:value.too_few', 'trop peu') : `${v.p90} h`, n: v.n })}</span>;
  }
  if (r.value === null || r.value === undefined) {
    if (r.respondents) return null;
    // owner decision 02/12/2026: a closed source, a figure outside the unit's scope or a read that hit its cap is « non mesuré », never a zero
    const why = r.status === 'NOT_MEASURED_IN_SCOPE' ? t('pilotage:value.not_in_scope', 'Non mesuré à l’échelle de vos unités')
      : r.status === 'TRUNCATED' ? t('pilotage:value.truncated', 'Non mesuré : trop de données à lire en une fois')
        : t('pilotage:value.not_measured_unavailable', 'Non mesuré ici — fonction indisponible');
    return <span className="text-ada-ink-2" data-testid={`pilotage-nm-${r.id}`}>{r.withheldBelow ? t('pilotage:value.too_few_k', 'Trop peu pour afficher (moins de {{k}})', { k: r.withheldBelow || k }) : why}</span>;
  }
  return <span className="text-2xl font-semibold text-ada-ink" data-testid={`pilotage-value-${r.id}`}>{r.value}</span>;
}

function Respondents({ v, k }) {
  const { t } = useT('pilotage'); const code = useCodeLabel();
  return (
    <div className="space-y-1 text-sm">
      <p>{t('pilotage:resp.counts', 'Personnes concernées : {{eligible}} · ont répondu : {{respondents}} · sans réponse : {{none}}', { eligible: v.eligible, respondents: v.respondents, none: v.nonRespondents })}</p>
      {v.withheld ? <p className="text-ada-ink-2">{t('pilotage:resp.withheld', 'Moins de {{k}} réponses : la répartition n’est pas affichée.', { k })}</p>
        : <ul className="space-y-0.5">{Object.entries(v.cells).map(([c, n]) => (
          <li key={c}>{code(c)} : {n === null ? t('pilotage:value.masked', 'moins de {{k}}', { k }) : t('pilotage:resp.cell', '{{n}} ({{ofR}} % des répondants, {{ofE}} % des personnes concernées)', { n, ofR: v.shareOfRespondents[c], ofE: v.shareOfEligible[c] })}</li>))}</ul>}
    </div>
  );
}

function MetricCard({ r, k }) {
  const { t } = useT('pilotage'); const P = usePilotageLabels(); const code = useCodeLabel();
  const [label, def] = P.metrics[r.id] || [r.id, ''];
  const maskedCodes = new Set(r.breakdownMasked || []);
  const bd = r.breakdown && typeof r.breakdown === 'object' ? Object.entries(r.breakdown).filter(([c, n]) => (n !== null && n !== undefined) || maskedCodes.has(c)) : [];
  return (
    <li className="space-y-1 rounded-md border border-ada-line bg-ada-surface p-3" data-testid={`pilotage-metric-${r.id}`}>
      <p className="text-sm font-medium text-ada-ink">{label}</p>
      <Value r={r} k={k} />
      {r.denominator !== undefined && r.denominator !== null && typeof r.value === 'number' ? <p className="text-xs text-ada-ink-2">{t('pilotage:value.of', 'sur {{n}}', { n: r.denominator })}</p> : null}
      {r.respondents ? <Respondents v={r.respondents} k={k} /> : null}
      {bd.length ? <ul className="text-xs text-ada-ink-2">{bd.map(([c, n]) => <li key={c}>{code(c)} : {n === null || n === undefined ? t('pilotage:value.masked_people', 'masqué (moins de {{k}} personnes, ou pour protéger une autre case)', { k }) : n}</li>)}</ul> : null}
      {r.note?.unanswered !== undefined ? <p className="text-xs text-ada-ink-2">{t('pilotage:note.unanswered', 'Sans réponse à ce jour : {{n}} (aucune durée ne leur est donnée)', { n: r.note.unanswered })}</p> : null}
      {r.note?.casesWithoutAccount ? <p className="text-xs text-ada-ink-2">{t('pilotage:note.without_account', 'Et {{n}} dossier(s) sans compte, comptés à part.', { n: r.note.casesWithoutAccount })}</p> : null}
      {r.note?.membersWithoutDeclaredCapacity ? <p className="text-xs text-ada-ink-2">{t('pilotage:note.no_capacity', '{{n}} membre(s) sans capacité déclarée.', { n: r.note.membersWithoutDeclaredCapacity })}</p> : null}
      {def ? <p className="text-xs text-ada-ink-2">{def}</p> : null}
    </li>
  );
}

export default function ProPilotage() {
  const { t } = useT('pilotage'); const P = usePilotageLabels(); const W = useCaseworkLabels();
  const [period, setPeriod] = useState('month');
  const [own, setOwn] = useState(null);
  const [state, setState] = useState({ loading: true, data: null, denied: '', error: '', legalBasis: false });
  const [windowDays, setWindowDays] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    proRdvRequest('/api/pro/pilotage', { query: { view: 'caseload' } }).then(setOwn).catch(() => setOwn(null));
    try {
      const data = await proRdvRequest('/api/pro/pilotage', { query: { view: 'structure', period } });
      setState({ loading: false, data, denied: '', error: '', legalBasis: false });
      setWindowDays(data.replyWindow?.social?.declared ? String(data.replyWindow.social.days) : '');
    } catch (e) {
      // R12 (owner decision 02/12/2026): the structure has not declared its legal basis yet — say so and show how to record it
      // D0303: declared, but the current conditions / annex 2E not accepted yet — a distinct message, the same section
      if (isLegalBasisRefusal(e)) setState({ loading: false, data: null, denied: (e?.payload?.error || e?.payload?.code) === 'LEGAL_BASIS_TERMS_NOT_ACCEPTED'
        ? t('pilotage:legal_basis_terms', 'Le pilotage reste inutilisable tant que votre structure n’a pas accepté la version en vigueur des conditions pour les structures et de l’annexe 2E (section « Base juridique de la structure » ci-dessous).')
        : t('pilotage:legal_basis_missing', 'Le pilotage reste inutilisable tant que votre structure n’a pas déclaré la base juridique de ce traitement (section « Base juridique de la structure » ci-dessous).'), error: '', legalBasis: true });
      else if (isNotOpenRefusal(e)) setState({ loading: false, data: null, denied: t('pilotage:not_open', 'Le pilotage n’est pas encore ouvert sur ce service.'), error: '' });
      else if (e?.status === 403) setState({ loading: false, data: null, denied: t('pilotage:managers_only', 'Le tableau de la structure est réservé aux responsables. Vos propres chiffres sont ci-dessus.'), error: '' });
      else setState({ loading: false, data: null, denied: '', error: t('pilotage:failed', 'Le pilotage n’a pas pu être chargé.') });
    }
  }, [period]);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time
  useEffect(() => { load(); }, [load]);

  const saveWindow = async (clear) => {
    setBusy(true); setMsg('');
    try {
      await proRdvRequest('/api/pro/structure', { method: 'POST', body: { action: 'reply_window', days: clear ? null : Number(windowDays) } });
      setMsg(clear ? t('pilotage:window.cleared', 'Délai retiré : les délais habituels s’appliquent.') : t('pilotage:window.saved', 'Délai de réponse enregistré.'));
      await load();
    } catch (e) { setMsg(e?.payload?.message || t('pilotage:window.failed', 'Le délai n’a pas pu être enregistré.')); }
    setBusy(false);
  };
  const exportAbs = async () => {
    setMsg('');
    try {
      // one time grain only (differencing protection): always the last complete calendar quarter, whatever period is on screen
      const csv = await proRdvRequest('/api/pro/pilotage', { query: { format: 'abs', period: 'quarter' } });
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = 'indicateurs-abs-trimestre.csv'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setMsg(e?.payload?.error === 'PILOTAGE_EXPORT_AUDIT_FAILED' || e?.payload?.code === 'PILOTAGE_EXPORT_AUDIT_FAILED'
        ? t('pilotage:abs.audit_failed', 'L’export n’a pas pu être journalisé : il n’est pas délivré. Réessayez plus tard.') : t('pilotage:abs.failed', 'Export impossible. Réessayez.'));
    }
  };

  const d = state.data; const k = d?.smallCell || 5;
  return (
    <div className="space-y-6">
      <SEO title={t('pilotage:title', 'Pilotage de la structure')} />
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold text-ada-ink">{t('pilotage:title', 'Pilotage de la structure')}</h1>
        <p className="text-sm text-ada-ink-2">{t('pilotage:intro', 'Des chiffres enregistrés, avec leur définition, leur dénominateur et la part d’inconnu. Aucun classement, aucun chiffre par professionnel. Une clôture, une orientation acceptée, un rendez-vous ou un silence ne disent jamais qu’un besoin est résolu.')}</p>
        <p className="rounded-md border border-ada-line bg-ada-surface p-2 text-sm font-medium text-ada-ink" data-testid="pilotage-classification">{t('pilotage:classification.internal', 'Usage interne de la structure — chiffres non anonymes')}</p>
        <p className="text-sm"><Link className="underline" to="/pro/reports">{t('pilotage:impact_link', 'Le rapport d’impact agrégé reste disponible ici.')}</Link></p>
      </header>

      <section aria-labelledby="pilotage-own" className="space-y-2">
        <h2 id="pilotage-own" className="text-lg font-semibold text-ada-ink">{P.sections.caseload}</h2>
        {!own ? <p className="text-sm text-ada-ink-2">{t('pilotage:own_unavailable', 'Non évaluable pour le moment.')}</p>
          : <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{own.rows.map((r) => <MetricCard key={r.id} r={r} k={k} />)}</ul>}
        <p className="text-sm"><Link className="underline" to="/pro/taches#stalled-title">{t('pilotage:to_stalled', 'Voir les situations sans avancée')}</Link></p>
      </section>

      {state.loading ? <p className="text-sm text-ada-ink-2" role="status">{t('pilotage:loading', 'Chargement…')}</p> : null}
      <LegalBasisDeclaration capability="pro.outcome_measurement" open={state.legalBasis} onSaved={load} />
      {state.denied ? <p className="text-sm text-ada-ink-2" data-testid="pilotage-denied">{state.denied}</p> : null}
      {state.error ? <p className="rounded-md border border-ada-danger bg-ada-danger-soft p-3 text-sm text-ada-ink" role="alert">{state.error}</p> : null}

      {d ? <>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm text-ada-ink" htmlFor="pilotage-period">{t('pilotage:period', 'Période')}
            <select id="pilotage-period" className="ms-2 rounded-md border border-ada-line bg-ada-surface p-1" value={period} onChange={(e) => setPeriod(e.target.value)}>
              {PERIOD_KINDS.map((p) => <option key={p} value={p}>{{ month: t('pilotage:p.month', 'Dernier mois complet'), quarter: t('pilotage:p.quarter', 'Dernier trimestre complet'), year: t('pilotage:p.year', 'Dernière année complète'), month_to_date: t('pilotage:p.mtd', 'Mois en cours') }[p]}</option>)}
            </select>
          </label>
          <p className="text-sm text-ada-ink-2" data-testid="pilotage-period">{t('pilotage:period_line', '{{label}} — du {{from}} au {{to}} (heure de Paris)', { label: d.period.label, from: formatDate(d.period.from), to: formatDate(new Date(new Date(d.period.to).getTime() - 1)) })}</p>
          {d.absExport ? <Button size="sm" variant="outline" onClick={exportAbs} data-testid="pilotage-abs">{t('pilotage:abs.button_quarter', 'Exporter le dernier trimestre complet pour l’analyse des besoins sociaux (CSV)')}</Button> : null}
        </div>
        {d.absExport ? <p className="text-xs text-ada-ink-2">{t('pilotage:abs.anonymous', 'L’export ne contient que des statistiques agrégées : chaque case publiée compte au moins {{k}} personnes distinctes, avec un masquage complémentaire. Ce seuil seul ne prouve pas l’anonymat.', { k })}</p> : null}
        {d.scope === 'UNITS' ? <p className="text-sm text-ada-ink-2" data-testid="pilotage-scope">{t('pilotage:scope.units', 'Chiffres des membres et des dossiers de vos unités seulement. Le tableau de toute la structure et l’export sont réservés aux administrateurs.')}</p> : null}
        {!d.period.complete ? <p className="text-xs text-ada-ink-2">{t('pilotage:running_protected', 'Mois en cours : les chiffres de moins de {{k}} personnes distinctes sont masqués.', { k })}</p> : null}
        {d.withheldCapabilities?.length ? <p className="text-sm text-ada-ink-2">{t('pilotage:withheld', 'Certaines fonctions ne sont pas ouvertes ici : leurs chiffres sont « non mesurés », jamais zéro.')}</p> : null}

        {SECTIONS.map((sec) => (
          <section key={sec} aria-labelledby={`pilotage-${sec}`} className="space-y-2">
            <h2 id={`pilotage-${sec}`} className="text-lg font-semibold text-ada-ink">{P.sections[sec]}</h2>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{d.rows.filter((r) => r.section === sec).map((r) => <MetricCard key={r.id} r={r} k={k} />)}</ul>
            {sec === 'referrals' ? <div className="space-y-2" data-testid="pilotage-stalled">
              <h3 className="text-base font-semibold text-ada-ink">{t('pilotage:stalled.title', 'Orientations à reprendre')}</h3>
              {!d.stalledReferrals.length ? <p className="text-sm text-ada-ink-2">{t('pilotage:stalled.none', 'Aucune orientation en attente d’une action.')}</p>
                : <ul className="space-y-1">{d.stalledReferrals.map((x) => (
                  <li key={`${x.family}-${x.referralId}`} className="rounded-md border border-ada-line p-2 text-sm">
                    {t('pilotage:stalled.line', '{{what}} ({{side}}) : {{why}} — à {{next}} d’agir — depuis {{days}} jours', { what: labelOf(W.stalledWhat, x.what), side: x.side === 'SENDER' ? t('pilotage:stalled.sent', 'envoyée') : t('pilotage:stalled.received', 'reçue'), why: labelOf(W.stalledWhy, x.why), next: labelOf(W.stalledNext, x.next), days: x.days })}
                    {' — '}{x.responsible.kind === 'MEMBER' ? t('pilotage:stalled.resp_member', 'responsable : {{name}}', { name: x.responsible.label }) : x.responsible.kind === 'MANAGERS' ? t('pilotage:stalled.resp_managers', 'responsable : les responsables de la structure') : x.responsible.kind === 'OTHER_ORGANISATION' ? t('pilotage:stalled.resp_other', 'l’autre structure') : t('pilotage:stalled.resp_none', 'aucun responsable actif')}
                  </li>))}</ul>}
            </div> : null}
          </section>
        ))}

        <section aria-labelledby="pilotage-window" className="space-y-2 rounded-md border border-ada-line p-3">
          <h2 id="pilotage-window" className="text-lg font-semibold text-ada-ink">{t('pilotage:window.title', 'Délai de réponse aux orientations reçues')}</h2>
          <p className="text-sm text-ada-ink-2">{t('pilotage:window.intro', 'Le nombre de jours dont votre structure a besoin, en général, pour répondre à une orientation. C’est un engagement de votre structure, pas un délai légal. Sans réponse dans ce délai, la structure qui oriente est prévenue ; rien n’est décidé automatiquement.')}</p>
          <p className="text-sm" data-testid="pilotage-window-current">{t('pilotage:window.current', 'Actuellement : {{pro}} jours (orientations de dossier), {{social}} jours (orientations sociales){{declared}}', { pro: d.replyWindow.pro.days, social: d.replyWindow.social.days, declared: d.replyWindow.social.declared ? '' : t('pilotage:window.defaults', ' — délais habituels') })}</p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm text-ada-ink" htmlFor="pilotage-window-days">{t('pilotage:window.days', 'Jours (2 à 30)')}
              <input id="pilotage-window-days" type="number" min="2" max="30" inputMode="numeric" className="ms-2 w-20 rounded-md border border-ada-line bg-ada-surface p-1" value={windowDays} onChange={(e) => setWindowDays(e.target.value)} />
            </label>
            <Button size="sm" disabled={busy || !windowDays} onClick={() => saveWindow(false)}>{t('pilotage:window.save', 'Enregistrer')}</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => saveWindow(true)}>{t('pilotage:window.clear', 'Revenir aux délais habituels')}</Button>
          </div>
        </section>
        <p className="text-sm text-ada-ink-2">{t('pilotage:not_causal', 'Ces chiffres décrivent ce qui a été enregistré. Ils ne disent pas que l’accompagnement ou une aide a causé un résultat : aucune étude comparative ne l’établit.')}</p>
      </> : null}
      {msg ? <p className="text-sm" role="status">{msg}</p> : null}
    </div>
  );
}
