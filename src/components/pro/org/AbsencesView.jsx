// @ts-nocheck
/**
 * R11-P — absences and replacements (directive 03 §9, addendum 02 §5): the members' absences and the structure's closures over the next weeks (dates
 * only: the reason of an absence is never shown here), the temporary and replacement assignments, and whether each absence is covered by a replacement
 * over its whole period. A replacement is added from here in one form. It concerns availability and allocation only: no dossier is transferred.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatDate, useT } from '@/i18n';
import { assignmentKindLabel } from '@/lib/proWorkspaceLabels';
import { dayStart, memberName, orgApi, problemText } from './orgShared';

export default function AbsencesView({ overview, onChanged }) {
  const { t } = useT('proworkspace');
  const id = useId();
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState('');
  const [form, setForm] = useState({ unitId: '', proUserId: '', replaces: '', from: '', to: '' });
  const load = useCallback(async () => {
    try { setData(await orgApi('GET', undefined, { view: 'absences', days: 60 })); } catch (e) { setProblem(problemText(t, e)); }
  }, [t]);
  useEffect(() => { load(); }, [load]);
  const when = (a, b) => t('proworkspace:units.window', 'du {{from}} au {{to}}', { from: formatDate(a), to: formatDate(b) });
  const submit = async (e) => {
    e.preventDefault(); setProblem('');
    try {
      await orgApi('POST', { op: 'membership', unitId: form.unitId, proUserId: form.proUserId, assignmentKind: 'REPLACEMENT', replacesProUserId: form.replaces, validFrom: dayStart(form.from), validTo: dayStart(form.to) });
      setForm({ unitId: '', proUserId: '', replaces: '', from: '', to: '' }); await load(); onChanged?.();
    } catch (err) { setProblem(problemText(t, err)); }
  };
  const field = (k) => ({ value: form[k], onChange: (e) => setForm((f) => ({ ...f, [k]: e.target.value })) });
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-ada-ink">{t('proworkspace:absences.title', 'Absences et remplacements (60 prochains jours)')}</h2>
      {problem && <p role="alert" className="rounded-lg border border-ada-danger bg-ada-danger-soft p-3 text-ada-ink">{problem}</p>}
      {!data ? <p role="status">{t('proworkspace:common.loading', 'Chargement…')}</p> : (
        <>
          <section aria-labelledby={`${id}-abs`}>
            <h3 id={`${id}-abs`} className="font-semibold text-ada-ink">{t('proworkspace:absences.absences', 'Absences et fermetures')}</h3>
            {data.absences.length === 0 ? <p className="text-sm text-ada-ink-2">{t('proworkspace:absences.none', 'Aucune absence prévue.')}</p> : (
              <ul className="mt-1 space-y-1 text-sm">
                {data.absences.map((a) => (
                  <li key={a.id} className="flex flex-wrap gap-2">
                    <span className="font-medium">{a.closure ? t('proworkspace:absences.closure', 'Fermeture de la structure') : memberName(overview, a.proUserId)}</span>
                    <span>{when(a.startAt, a.endAt)}</span>
                    {!a.closure && <span className={a.covered ? 'text-ada-ink' : 'font-semibold text-ada-ink'}>{a.covered ? t('proworkspace:absences.covered', '· remplacement prévu') : t('proworkspace:absences.not_covered', '· pas de remplacement')}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby={`${id}-rep`}>
            <h3 id={`${id}-rep`} className="font-semibold text-ada-ink">{t('proworkspace:absences.assignments', 'Affectations temporaires et remplacements')}</h3>
            {data.assignments.length === 0 ? <p className="text-sm text-ada-ink-2">{t('proworkspace:absences.no_assignments', 'Aucune affectation temporaire.')}</p> : (
              <ul className="mt-1 space-y-1 text-sm">
                {data.assignments.map((a) => (
                  <li key={a.id}>
                    <span className="font-medium">{memberName(overview, a.proUserId)}</span> · {assignmentKindLabel(t, a.assignmentKind)}
                    {a.replacesProUserId ? ` · ${t('proworkspace:units.replaces', 'remplace {{name}}', { name: memberName(overview, a.replacesProUserId) })}` : ''} · {when(a.validFrom, a.validTo)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      {overview.canEdit && (
        <form onSubmit={submit} className="grid gap-2 rounded-lg border border-ada-line p-3 sm:grid-cols-2" aria-labelledby={`${id}-new`}>
          <h3 id={`${id}-new`} className="font-semibold text-ada-ink sm:col-span-2">{t('proworkspace:absences.add', 'Prévoir un remplacement')}</h3>
          <div>
            <label htmlFor={`${id}-replaced`} className="block text-sm">{t('proworkspace:absences.replaced', 'Personne absente')}</label>
            <select id={`${id}-replaced`} required {...field('replaces')} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2">
              <option value="">{t('proworkspace:common.choose', 'Choisir…')}</option>
              {overview.members.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-by`} className="block text-sm">{t('proworkspace:absences.by', 'Remplacée par')}</label>
            <select id={`${id}-by`} required {...field('proUserId')} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2">
              <option value="">{t('proworkspace:common.choose', 'Choisir…')}</option>
              {overview.members.filter((m) => m.id !== form.replaces).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-unit`} className="block text-sm">{t('proworkspace:absences.unit', 'Unité')}</label>
            <select id={`${id}-unit`} required {...field('unitId')} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2">
              <option value="">{t('proworkspace:common.choose', 'Choisir…')}</option>
              {overview.units.filter((u) => u.isActive).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={`${id}-from`} className="block text-sm">{t('proworkspace:absences.from', 'Du')}</label>
              <input id={`${id}-from`} type="date" required {...field('from')} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2" />
            </div>
            <div>
              <label htmlFor={`${id}-to`} className="block text-sm">{t('proworkspace:absences.to', 'Au (exclu)')}</label>
              <input id={`${id}-to`} type="date" required {...field('to')} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2" />
            </div>
          </div>
          <p className="text-xs text-ada-ink-3 sm:col-span-2">{t('proworkspace:units.replacement_hint', 'Un remplacement couvre les rendez-vous du ou de la collègue pendant la période. Il ne transfère aucun dossier.')}</p>
          <Button type="submit" className="min-h-11 sm:col-span-2 sm:w-fit">{t('proworkspace:absences.save', 'Enregistrer le remplacement')}</Button>
        </form>
      )}
    </div>
  );
}
