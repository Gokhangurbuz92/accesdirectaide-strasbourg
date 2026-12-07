// @ts-nocheck
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { citizenApi } from '@/lib/citizenApi';
import { formatDate, useT } from '@/i18n';
import { LIFE_EVENTS } from '@/lib/startProfiles';
import { SITUATION_BY_ID } from '@/lib/lifeSituations';
import { useJourneyLabels } from '@/lib/journeyLabels';
import { documentReuse, portablePlan, recheckAfter } from '@/lib/lifeEventPortability';
import { parisDay } from '@/lib/parcoursFollowup';

const FR = { lang: 'fr', dir: 'ltr' };
const day = (d) => (d ? formatDate(`${d}T12:00:00Z`) : '');

/**
 * R11-E (directive 03 §3.8; CC:OPP-14, OPP-15/22, GPT:O012/O015) — « Ma situation a changé » inside Mon plan d'action. The person picks a life event; THIS
 * BROWSER compares it with their own steps (nothing is sent, stored or matched on the server): the sourced checklist of that event (the reviewed step
 * types and official fiches of data/reference/life-situations.v1.json, with their dates), which steps are already in the plan, and a reminder that
 * every open step should be checked again — the rules and the competent body may change with the situation (new territory: new local conditions are
 * never assumed). Nothing changes automatically: a step is added only on the person's click, and no right is re-evaluated.
 * The optional prompt in Mon Espace (« me proposer de revérifier ») is an opt-in choice, offered only while citizen.action_plan is open.
 * @param {{ items: any[], onAdded?: () => void }} props
 */
export default function LifeChangeCheck({ items, onAdded }) {
  const { t } = useT('journey');
  const L = useJourneyLabels();
  const uid = useId();
  const [eventId, setEventId] = useState('');
  const [state, setState] = useState({});
  const [prefs, setPrefs] = useState(null);
  const [docs, setDocs] = useState(null);
  useEffect(() => { let live = true; Promise.resolve().then(() => citizenApi.privacyPrefs()).then((p) => { if (live) setPrefs(p.privacy || null); }).catch(() => {}); return () => { live = false; }; }, []);
  const ev = LIFE_EVENTS.find((e) => e.id === eventId) || null;
  const situation = ev ? SITUATION_BY_ID.get(ev.situation) : null;
  const mine = new Set((items || []).map((i) => i.stepType).filter(Boolean));
  const open = (items || []).filter((i) => !['DECISION_POSITIVE', 'DECISION_NEGATIVE', 'CLOSED'].includes(i.status));
  const add = async (code) => {
    setState((s) => ({ ...s, [code]: 'busy' }));
    try { await citizenApi.parcours({ action: 'add', stepType: code }); setState((s) => ({ ...s, [code]: 'added' })); onAdded?.(); } catch { setState((s) => ({ ...s, [code]: 'failed' })); }
  };
  // R12.1 D1-§11A-14: portability (a file the person downloads herself) and the reuse limits of her own Mon Coffre documents — both on her click only
  const download = () => {
    const blob = new Blob([JSON.stringify(portablePlan(items, parisDay()), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `mon-plan-${parisDay()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const checkDocs = async () => {
    setDocs('busy');
    try { const out = await citizenApi.listCoffre(); setDocs(Array.isArray(out?.documents) ? out.documents : []); } catch { setDocs('failed'); }
  };
  const reuseLabel = (code) => ({
    VALID: t('journey:reuse.VALID', 'encore valide : vous pouvez le réutiliser si l’organisme le demande'),
    EXPIRES_SOON: t('journey:reuse.EXPIRES_SOON', 'expire bientôt : prévoyez de le renouveler'),
    CHECK_VALIDITY: t('journey:reuse.CHECK_VALIDITY', 'date de validité inconnue : vérifiez-la avant de le réutiliser'),
    EXPIRED: t('journey:reuse.EXPIRED', 'expiré : ne le réutilisez pas'),
    OUTDATED_BY_CHANGE: t('journey:reuse.OUTDATED_BY_CHANGE', 'ne correspond plus à votre nouvelle situation : un document récent sera demandé'),
    NOT_RELEVANT: t('journey:reuse.NOT_RELEVANT', 'pas habituellement demandé pour ce changement'),
  }[code] || t('journey:reuse.NOT_SUGGESTED', 'non proposé ici'));
  const togglePrompt = async (on) => {
    try { const out = await citizenApi.setPrivacyPref('situation_recheck', on); setPrefs(out.privacy); } catch { /* the checkbox keeps the server's value */ }
  };

  return (
    <section className="space-y-3 rounded-xl border border-ada-line bg-ada-surface p-4" aria-labelledby={`${uid}-t`} data-testid="life-change-check" id="situation">
      <h2 id={`${uid}-t`} className="text-lg font-bold text-ada-ink">{t('journey:life.title', 'Ma situation a changé')}</h2>
      <p className="text-sm text-ada-ink-2">{t('journey:life.intro', 'Choisissez ce qui a changé : vous verrez les démarches liées et celles de votre plan à revérifier. La comparaison se fait sur cet appareil ; rien n’est envoyé et rien ne change sans votre accord.')}</p>
      <div>
        <label htmlFor={`${uid}-ev`} className="block text-sm font-medium text-ada-ink">{t('journey:life.pick', 'Ce qui a changé')}</label>
        <select id={`${uid}-ev`} data-testid="life-event-select" className="mt-1 w-full rounded-md border border-ada-line p-2" value={eventId} onChange={(e) => setEventId(e.target.value)}>
          <option value="">{t('journey:life.pick_none', 'Choisissez')}</option>
          {LIFE_EVENTS.filter((e) => SITUATION_BY_ID.has(e.situation)).map((e) => <option key={e.id} value={e.id}>{L.lifeEvents[e.id]}</option>)}
        </select>
      </div>
      {situation ? (
        <div className="space-y-3" data-testid="life-event-result">
          <div>
            <h3 className="text-sm font-semibold text-ada-ink">{t('journey:life.checklist', 'Les démarches liées (sources officielles)')}</h3>
            {situation.steps.length ? (
              <ul className="mt-1 space-y-2" data-testid="life-checklist">
                {situation.steps.map((s) => (s.kind === 'stepType' ? (
                  <li key={s.code} className="text-sm">
                    <span className="font-medium text-ada-ink">{t(`compte:parcours.type.${s.code}`, s.label)}</span>{' '}
                    {mine.has(s.code) ? <span className="text-ada-ink-2" data-testid="life-step-already">{t('journey:life.already', '(déjà dans votre plan)')}</span>
                      : <Button type="button" size="sm" variant="outline" className="ms-1" disabled={state[s.code] === 'busy' || state[s.code] === 'added'} onClick={() => add(s.code)} data-testid={`life-add-${s.code}`}>
                        {state[s.code] === 'added' ? t('journey:life.added', 'Ajoutée') : t('journey:life.add', 'Ajouter à mon plan')}</Button>}
                    {state[s.code] === 'failed' ? <span role="alert" className="ms-2 text-ada-danger">{t('journey:life.add_failed', 'Non ajoutée, réessayez.')}</span> : null}
                    <span className="block text-xs text-ada-ink-2">{s.sources.map((f) => <a key={f.id} href={f.url} target="_blank" rel="noopener noreferrer" className="me-2 underline" {...FR}>{f.title || f.id}</a>)}</span>
                  </li>
                ) : (
                  <li key={s.fiche.id} className="text-sm">
                    <a href={s.fiche.url} target="_blank" rel="noopener noreferrer" className="font-medium text-ada-link underline" {...FR}>{s.fiche.title || s.fiche.id}</a>
                    <span className="block text-xs text-ada-ink-2">{t('journey:life.fiche_date', 'Fiche Service-Public mise à jour le {{date}}', { date: day(s.fiche.modifiedAt) })}</span>
                  </li>
                )))}
              </ul>
            ) : <p className="text-sm text-ada-ink-2" data-testid="life-checklist-empty">{t('journey:life.no_steps', 'Aucune démarche vérifiée n’est encore listée pour ce changement : la page de la situation indique les lieux et les personnes qui peuvent vous aider.')}</p>}
            <p className="mt-1 text-sm"><Link className="font-medium text-ada-link underline" to={`/situation/${situation.id}`}>{t('journey:life.open_situation', 'Voir toute la situation : aides à vérifier, lieux, aide humaine')}</Link></p>
          </div>
          {open.length ? (
            <div data-testid="life-recheck">
              <h3 className="text-sm font-semibold text-ada-ink">{t('journey:life.recheck', 'À revérifier dans votre plan')}</h3>
              <p className="text-sm text-ada-ink-2">{t('journey:life.recheck_body', 'Un changement de situation peut changer les documents, les conditions ou l’organisme compétent, surtout si vous changez de commune ou de département. Vérifiez chaque démarche sur sa fiche officielle ou auprès de l’organisme : rien n’a été modifié automatiquement.')}</p>
              <ul className="mt-1 list-disc ps-5 text-sm">{open.map((i) => <li key={i.id}>{i.title}</li>)}</ul>
              {recheckAfter(eventId, open).some((r) => r.authority === 'TO_CONFIRM') ? (
                <p className="mt-1 text-sm font-medium text-ada-ink" data-testid="life-authority-to-confirm">{t('journey:portability.authority', 'L’organisme compétent est à confirmer pour chaque démarche : il n’est pas supposé le même après ce changement.')}</p>
              ) : null}
            </div>
          ) : null}
          <div data-testid="life-portability">
            <h3 className="text-sm font-semibold text-ada-ink">{t('journey:portability.title', 'Emporter mon plan')}</h3>
            <p className="text-sm text-ada-ink-2">{t('journey:portability.body', 'Téléchargez vos démarches dans un fichier, pour vous ou pour une personne qui vous aide. Rien n’est envoyé à un organisme.')}</p>
            <Button type="button" size="sm" variant="outline" className="mt-1" onClick={download} data-testid="life-download-plan">{t('journey:portability.download', 'Télécharger mon plan')}</Button>
          </div>
          <div data-testid="life-documents">
            <h3 className="text-sm font-semibold text-ada-ink">{t('journey:portability.docs_title', 'Mes documents déjà enregistrés')}</h3>
            <p className="text-sm text-ada-ink-2">{t('journey:portability.docs_body', 'Vérifiez lesquels de vos documents de Mon Coffre peuvent encore servir. Rien n’est partagé : vous choisissez vous-même, document par document, ce que vous transmettez.')}</p>
            <Button type="button" size="sm" variant="outline" className="mt-1" disabled={docs === 'busy'} onClick={checkDocs} data-testid="life-check-documents">{t('journey:portability.docs_check', 'Vérifier mes documents')}</Button>
            {docs === 'failed' ? <p role="alert" className="text-sm text-ada-danger">{t('journey:portability.docs_failed', 'Vos documents ne sont pas disponibles pour le moment.')}</p> : null}
            {Array.isArray(docs) ? (docs.length ? (
              <ul className="mt-1 list-disc ps-5 text-sm" data-testid="life-documents-list">
                {docs.map((d) => <li key={d.id} data-testid="life-document">{d.name} — {reuseLabel(documentReuse({ category: d.category, expiresAt: d.expiresAt, source: 'OWN' }, eventId, parisDay()).reuse)}</li>)}
              </ul>
            ) : <p className="text-sm text-ada-ink-2">{t('journey:portability.docs_none', 'Aucun document dans Mon Coffre.')}</p>) : null}
          </div>
        </div>
      ) : null}
      {prefs && prefs.situationRecheckOffered ? (
        <label className="flex min-h-11 items-start gap-2 text-sm" data-testid="life-prompt-optin">
          <input type="checkbox" className="mt-1" checked={Boolean(prefs.situationRecheck)} onChange={(e) => togglePrompt(e.target.checked)} />
          {t('journey:life.optin', 'Me proposer, dans Mon Espace, de revérifier mon plan quand ma situation change (facultatif, vous pouvez l’arrêter à tout moment).')}
        </label>
      ) : null}
    </section>
  );
}
