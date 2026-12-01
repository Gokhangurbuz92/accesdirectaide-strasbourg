// R11 phase D (addendum 02 §2–3, §5) — the v2 allocation settings of a structure: opt-in to the v2 engine (explainable, capacity-relative, continuity,
// waiting list), the PUBLIC choice decoupled from it (named professionals and « same person as last time », both off unless the structure opts in),
// each member's authorised services (an empty list is NOT « every service » without the explicit confirmation), modalities and declared capacity,
// the shared resources a service needs (rooms, interpreters…) and the resources themselves. Nothing changes until the administrator saves; the
// server refuses the opt-in while a member's services are unconfirmed and says who.
import { useCallback, useEffect, useId, useState } from 'react';
import PropTypes from 'prop-types';
import { proRdvClient } from '@/api/pro-rdv-client';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';

const RESOURCE_KINDS = ['ROOM', 'INTERPRETER', 'EQUIPMENT', 'VEHICLE', 'OTHER'];

/** @param {{ view: any, canEdit: boolean, onSaved: (booking: any) => void }} props */
export default function AllocationSettingsPanel({ view, canEdit, onSaved }) {
  const { t } = useT('pro');
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const [resources, setResources] = useState(/** @type {any[]} */ ([]));
  const [draft, setDraft] = useState({ kind: 'ROOM', label: '', capacity: 1 });
  const a = view.allocation || { engine: 'LEGACY', continuity: false, waitlist: false, offerHours: 48, available: false };
  const pc = view.publicChoice || { nominative: null, previous: null };
  const kindLabel = (/** @type {string} */ k) => ({ ROOM: t('pro:allocation_settings.kind.ROOM', 'Salle'), INTERPRETER: t('pro:allocation_settings.kind.INTERPRETER', 'Interprète'),
    EQUIPMENT: t('pro:allocation_settings.kind.EQUIPMENT', 'Équipement'), VEHICLE: t('pro:allocation_settings.kind.VEHICLE', 'Véhicule'), OTHER: t('pro:allocation_settings.kind.OTHER', 'Autre ressource') }[k] || k);

  const loadResources = useCallback(async () => {
    try { const out = await proRdvClient.allocation.view('resources'); setResources(Array.isArray(out?.resources) ? out.resources : []); } catch { setResources([]); }
  }, []);
  useEffect(() => { if (a.available) loadResources(); }, [a.available, loadResources]);

  /** @param {Record<string, unknown>} patch */
  const save = async (patch) => {
    setBusy(true); setMessage(''); setProblem('');
    try { const out = await proRdvClient.settings.updateBooking(/** @type {any} */ (patch)); onSaved(out?.booking); setMessage(t('pro:booking_config.saved', 'Règles enregistrées.')); }
    catch (/** @type {any} */ e) {
      const who = Array.isArray(e?.payload?.members) ? e.payload.members.map((/** @type {any} */ m) => view.members.find((/** @type {any} */ x) => x.id === m)?.displayName || view.members.find((/** @type {any} */ x) => x.id === m)?.email || m).join(', ') : '';
      setProblem(`${e?.payload?.error || t('pro:booking_config.error', 'Les règles de prise de rendez-vous n’ont pas pu être chargées ou enregistrées.')}${who ? ` (${who})` : ''}`);
    } finally { setBusy(false); }
  };
  const addResource = async () => {
    setProblem('');
    try { await proRdvClient.allocation.saveResource({ kind: draft.kind, label: draft.label, capacity: Number(draft.capacity) }); setDraft({ kind: 'ROOM', label: '', capacity: 1 }); await loadResources(); }
    catch { setProblem(t('pro:allocation_settings.resource_error', 'La ressource n’a pas pu être enregistrée (nom déjà utilisé ou invalide).')); }
  };
  const disabled = !canEdit || busy;
  const v2 = a.engine === 'V2';

  return (
    <section aria-labelledby={`${id}-h`} className="space-y-3 rounded-lg border border-ada-line bg-ada-sunken p-3 text-sm text-ada-ink" data-testid="pro-allocation-settings">
      <h4 id={`${id}-h`} className="font-semibold">{t('pro:allocation_settings.title', 'Attribution automatique (version 2)')}</h4>
      {!a.available ? <p>{t('pro:allocation_settings.unavailable', 'L’attribution version 2 n’est pas encore ouverte sur ce service. Les règles actuelles continuent de s’appliquer sans changement.')}</p> : (
        <>
          <label className="flex min-h-11 items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4" disabled={disabled} checked={v2} onChange={(e) => save({ allocation: { engine: e.target.checked ? 'V2' : 'LEGACY' } })} data-testid="pro-allocation-v2" />
            <span>{t('pro:allocation_settings.engine', 'Attribuer chaque demande à un professionnel éligible, selon sa capacité déclarée, avec une explication enregistrée (la personne n’a pas besoin de connaître un nom)')}</span></label>
          {view.scopeToConfirm?.length && !v2 ? <p className="rounded-md border border-ada-warning/40 bg-ada-warning-soft p-2 text-ada-warning">{t('pro:allocation_settings.scope_hint', 'Avant d’activer : pour chaque membre sans service coché, choisissez ses services ou confirmez « tous les services ».')}</p> : null}
          <fieldset className="space-y-1">
            <legend className="font-medium">{t('pro:allocation_settings.public_choice', 'Ce que la personne peut choisir')}</legend>
            <label className="flex min-h-11 items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4" disabled={disabled} checked={pc.nominative === true} onChange={(e) => save({ publicChoice: { nominative: e.target.checked } })} />
              <span>{t('pro:allocation_settings.nominative', 'Choisir un professionnel nommé (désactivé par défaut : les noms restent cachés)')}</span></label>
            <label className="flex min-h-11 items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4" disabled={disabled} checked={pc.previous === true} onChange={(e) => save({ publicChoice: { previous: e.target.checked } })} />
              <span>{t('pro:allocation_settings.previous', 'Demander « la même personne que la dernière fois »')}</span></label>
          </fieldset>
          <fieldset className="space-y-1">
            <legend className="font-medium">{t('pro:allocation_settings.rules', 'Règles d’attribution')}</legend>
            <label className="flex min-h-11 items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4" disabled={disabled} checked={a.continuity === true} onChange={(e) => save({ allocation: { continuity: e.target.checked } })} />
              <span>{t('pro:allocation_settings.continuity', 'Continuité : privilégier le professionnel déjà rencontré pour ce service (ou son remplaçant)')}</span></label>
            <label className="flex min-h-11 items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4" disabled={disabled} checked={a.waitlist === true} onChange={(e) => save({ allocation: { waitlist: e.target.checked } })} />
              <span>{t('pro:allocation_settings.waitlist', 'Proposer une liste d’attente quand aucun créneau n’est libre')}</span></label>
            <label className="flex flex-wrap items-center gap-2" htmlFor={`${id}-hours`}>{t('pro:allocation_settings.offer_hours', 'Délai de réponse à une proposition (heures)')}
              <input id={`${id}-hours`} type="number" min={1} max={336} className="w-24 rounded-md border border-ada-line-strong px-2 py-1" disabled={disabled} defaultValue={a.offerHours}
                onBlur={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n !== a.offerHours) save({ allocation: { offerHours: n } }); }} /></label>
          </fieldset>
          <table className="w-full text-xs">
            <caption className="text-start font-medium">{t('pro:allocation_settings.members', 'Services, modalités et capacité de chaque membre')}</caption>
            <thead><tr><th scope="col" className="text-start">{t('pro:booking_config.member', 'Membre')}</th><th scope="col" className="text-start">{t('pro:allocation_settings.services', 'Services assurés')}</th><th scope="col" className="text-start">{t('pro:allocation_settings.capacity', 'Capacité')}</th></tr></thead>
            <tbody>
              {view.members.filter((/** @type {any} */ m) => view.team.members[m.id]?.bookable).map((/** @type {any} */ m) => {
                const cfg = view.team.members[m.id];
                const who = m.displayName || m.email;
                return (
                  <tr key={m.id} className="border-t border-ada-line align-top">
                    <td className="py-1" dir="auto">{who}{view.scopeToConfirm?.includes(m.id) ? <span className="block text-ada-warning">{t('pro:allocation_settings.unconfirmed', 'Services à confirmer')}</span> : null}</td>
                    <td className="py-1">
                      <label className="flex min-h-6 items-center gap-2"><input type="checkbox" disabled={disabled} checked={cfg.allServices === true} onChange={(e) => save({ team: { members: { [m.id]: { allServices: e.target.checked } } } })}
                        aria-label={t('pro:allocation_settings.all_for', 'Tous les services : {{who}}', { who })} />{t('pro:allocation_settings.all', 'Tous les services (confirmé)')}</label>
                      {cfg.allServices ? null : view.services.map((/** @type {any} */ s) => (
                        <label key={s.id} className="flex min-h-6 items-center gap-2"><input type="checkbox" disabled={disabled} checked={cfg.serviceIds.includes(s.id)}
                          onChange={(e) => save({ team: { members: { [m.id]: { serviceIds: e.target.checked ? [...cfg.serviceIds, s.id] : cfg.serviceIds.filter((/** @type {any} */ x) => x !== s.id) } } } })} />
                          <span lang="fr" dir="auto">{s.name}</span></label>
                      ))}
                    </td>
                    <td className="py-1">
                      <label className="block">{t('pro:allocation_settings.minutes_week', 'Minutes par semaine')}
                        <input type="number" min={0} className="w-24 min-h-6 rounded-md border border-ada-line-strong px-1" disabled={disabled} defaultValue={cfg.capacity?.minutesPerWeek || ''}
                          onBlur={(e) => { const n = Number(e.target.value); save({ team: { members: { [m.id]: { capacity: n > 0 ? { ...(cfg.capacity || {}), minutesPerWeek: n } : null } } } }); }} /></label>
                      <label className="block">{t('pro:allocation_settings.per_day', 'Rendez-vous par jour')}
                        <input type="number" min={0} className="w-20 min-h-6 rounded-md border border-ada-line-strong px-1" disabled={disabled} defaultValue={cfg.capacity?.appointmentsPerDay || ''}
                          onBlur={(e) => { const n = Number(e.target.value); const next = { ...(cfg.capacity || {}) }; if (n > 0) next.appointmentsPerDay = n; else delete next.appointmentsPerDay; save({ team: { members: { [m.id]: { capacity: Object.keys(next).length ? next : null } } } }); }} /></label>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <fieldset className="space-y-1">
            <legend className="font-medium">{t('pro:allocation_settings.service_needs', 'Ressource nécessaire par service')}</legend>
            {view.services.map((/** @type {any} */ s) => {
              const need = view.serviceAllocation?.[s.id]?.resources?.[0]?.kind || '';
              return (
                <label key={s.id} className="flex flex-wrap items-center gap-2"><span lang="fr" dir="auto" className="min-w-40">{s.name}</span>
                  <select className="rounded-md border border-ada-line-strong px-2 py-1" disabled={disabled} value={need}
                    onChange={(e) => save({ serviceAllocation: { [s.id]: { ...(view.serviceAllocation?.[s.id] || {}), resources: e.target.value ? [{ kind: e.target.value, units: 1 }] : [] } } })}>
                    <option value="">{t('pro:allocation_settings.no_resource', 'Aucune')}</option>
                    {RESOURCE_KINDS.map((/** @type {any} */ k) => <option key={k} value={k}>{kindLabel(k)}</option>)}
                  </select></label>
              );
            })}
          </fieldset>
          <fieldset className="space-y-1">
            <legend className="font-medium">{t('pro:allocation_settings.resources', 'Ressources partagées')}</legend>
            <ul className="list-disc ps-5">{resources.map((/** @type {any} */ r) => <li key={r.id}>{kindLabel(r.kind)} — <span lang="fr" dir="auto">{r.label}</span> ({t('pro:allocation_settings.capacity_n', 'capacité {{n}}', { n: r.capacity })}){r.isActive ? '' : ` · ${t('pro:allocation_settings.inactive', 'inactive')}`}</li>)}</ul>
            <div className="flex flex-wrap items-end gap-2">
              <label className="block">{t('pro:allocation_settings.kind_label', 'Type')}<select className="block rounded-md border border-ada-line-strong px-2 py-1" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>{RESOURCE_KINDS.map((/** @type {any} */ k) => <option key={k} value={k}>{kindLabel(k)}</option>)}</select></label>
              <label className="block">{t('pro:allocation_settings.label', 'Nom (ex. Bureau 2)')}<input className="block rounded-md border border-ada-line-strong px-2 py-1" maxLength={120} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} /></label>
              <label className="block">{t('pro:allocation_settings.capacity_label', 'Capacité')}<input type="number" min={1} max={1000} className="block w-20 rounded-md border border-ada-line-strong px-2 py-1" value={draft.capacity} onChange={(e) => setDraft({ ...draft, capacity: Number(e.target.value) })} /></label>
              <Button size="sm" variant="outline" disabled={disabled || !draft.label.trim()} onClick={addResource}>{t('pro:allocation_settings.add', 'Ajouter')}</Button>
            </div>
          </fieldset>
        </>
      )}
      <div aria-live="polite">{message ? <p className="text-ada-success">{message}</p> : null}</div>
      {problem ? <p role="alert" className="text-ada-danger">{problem}</p> : null}
    </section>
  );
}
AllocationSettingsPanel.propTypes = { view: PropTypes.object.isRequired, canEdit: PropTypes.bool.isRequired, onSaved: PropTypes.func.isRequired };
