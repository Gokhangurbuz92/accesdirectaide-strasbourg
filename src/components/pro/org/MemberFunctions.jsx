// @ts-nocheck
/**
 * R11-P — functions and responsibilities actually exercised by each member (addendum 02 §1): several per member (hybrid roles), one optional primary,
 * a confirmation by the structure before the appointment allocation may use them, controlled exceptions (outside the structure's template, or more than
 * four functions) with a reason code, bulk assignment and bulk confirmation, and the « remove from the internal organisation » action (end of unit
 * memberships and functions; the account itself is managed on the team screen). A function is never a permission and is never read from a job title.
 */
import { useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { exceptionLabel, familyLabel, functionLabel, hybridLabel } from '@/lib/proWorkspaceLabels';
import { memberName, orgApi, problemText } from './orgShared';

export default function MemberFunctions({ overview, library, onChanged }) {
  const { t } = useT('proworkspace');
  const id = useId();
  const [selected, setSelected] = useState([]);
  const [editing, setEditing] = useState(null);
  const [problem, setProblem] = useState('');
  const [status, setStatus] = useState('');
  const byMember = useMemo(() => {
    const m = new Map();
    for (const f of overview.functions) { const l = m.get(f.proUserId) || []; l.push(f); m.set(f.proUserId, l); }
    return m;
  }, [overview.functions]);
  const pending = overview.functions.filter((f) => !f.confirmed);
  const fr = (code) => library.functions.find((f) => f.code === code)?.fr || library.responsibilities.find((r) => r.code === code)?.fr;
  const run = async (body, okText) => {
    setProblem(''); setStatus('');
    try { await orgApi('POST', body); setStatus(okText); onChanged?.(); return { ok: true }; } catch (e) { setProblem(problemText(t, e)); return { ok: false, code: e?.payload?.code }; }
  };
  const toggleSel = (mid) => setSelected((s) => (s.includes(mid) ? s.filter((x) => x !== mid) : [...s, mid]));

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-ada-ink">{t('proworkspace:members.title', 'Membres et fonctions')}</h2>
      <p className="max-w-3xl text-sm text-ada-ink-2">{t('proworkspace:members.intro', 'Indiquez ce que chaque personne fait réellement. Plusieurs fonctions sont possibles. Une fonction compose l’espace de travail et, une fois confirmée, sert à l’attribution des rendez-vous ; elle ne donne aucun droit d’accès.')}</p>
      {problem && <p role="alert" className="rounded-lg border border-ada-danger bg-ada-danger-soft p-3 text-ada-ink">{problem}</p>}
      <p role="status" className="sr-only">{status}</p>
      {overview.canEdit && pending.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-ada-line bg-ada-sunken p-3">
          <span>{t('proworkspace:members.pending', '{{count}} fonction(s) à confirmer.', { count: pending.length })}</span>
          <Button className="min-h-11" onClick={() => run({ op: 'functions.confirm', all: true }, t('proworkspace:members.confirmed_all', 'Fonctions confirmées.'))}>{t('proworkspace:members.confirm_all', 'Tout confirmer')}</Button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-start text-sm">
          <caption className="sr-only">{t('proworkspace:members.table', 'Fonctions par membre')}</caption>
          <thead>
            <tr className="border-b border-ada-line text-ada-ink-2">
              {overview.canEdit && <th scope="col" className="p-2"><span className="sr-only">{t('proworkspace:members.select', 'Sélectionner')}</span></th>}
              <th scope="col" className="p-2 text-start">{t('proworkspace:members.member', 'Membre')}</th>
              <th scope="col" className="p-2 text-start">{t('proworkspace:members.functions', 'Fonctions et responsabilités')}</th>
              {overview.canEdit && <th scope="col" className="p-2 text-start">{t('proworkspace:members.actions', 'Actions')}</th>}
            </tr>
          </thead>
          <tbody>
            {overview.members.map((m) => {
              const list = byMember.get(m.id) || [];
              return (
                <tr key={m.id} className="border-b border-ada-line align-top">
                  {overview.canEdit && (
                    <td className="p-2"><input type="checkbox" className="h-4 w-4" checked={selected.includes(m.id)} onChange={() => toggleSel(m.id)} aria-label={t('proworkspace:members.select_one', 'Sélectionner {{name}}', { name: m.label })} /></td>
                  )}
                  <th scope="row" className="p-2 text-start font-medium">{m.label}</th>
                  <td className="p-2">
                    {list.length === 0 ? <span className="text-ada-ink-2">{t('proworkspace:members.none', 'Aucune fonction')}</span> : (
                      <ul className="flex flex-wrap gap-1">
                        {list.map((f) => (
                          <li key={f.id} className={`rounded-full border px-2 py-0.5 ${f.confirmed ? 'border-ada-line' : 'border-dashed border-ada-line-strong'}`}>
                            {functionLabel(t, f.code, fr(f.code))}{f.isPrimary ? ` · ${t('proworkspace:members.primary', 'principale')}` : ''}{f.confirmed ? '' : ` · ${t('proworkspace:members.to_confirm', 'à confirmer')}`}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  {overview.canEdit && (
                    <td className="p-2">
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" className="min-h-11" onClick={() => setEditing(editing === m.id ? null : m.id)} aria-expanded={editing === m.id}>{t('proworkspace:members.edit', 'Modifier')}</Button>
                        <Button variant="outline" className="min-h-11" onClick={() => { if (window.confirm(t('proworkspace:members.confirm_revoke', 'Retirer {{name}} de l’organisation interne ? Ses affectations et fonctions prennent fin aujourd’hui ; son compte et ses dossiers ne changent pas.', { name: m.label }))) run({ op: 'member.revoke', proUserId: m.id }, t('proworkspace:members.revoked', 'Membre retiré de l’organisation interne.')); }}>{t('proworkspace:members.revoke', 'Retirer de l’organisation')}</Button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {overview.canEdit && editing && (
        <FunctionEditor key={editing} title={t('proworkspace:members.edit_for', 'Fonctions de {{name}}', { name: memberName(overview, editing) })} memberIds={[editing]}
          current={(byMember.get(editing) || []).map((f) => f.code)} library={library} overview={overview} run={run} onDone={() => setEditing(null)} />
      )}
      {overview.canEdit && (
        <section aria-labelledby={`${id}-bulk`} className="rounded-lg border border-ada-line p-3">
          <h3 id={`${id}-bulk`} className="font-semibold text-ada-ink">{t('proworkspace:members.bulk', 'Configuration groupée')}</h3>
          {selected.length === 0
            ? <p className="text-sm text-ada-ink-2">{t('proworkspace:members.bulk_hint', 'Cochez des membres dans le tableau pour leur attribuer les mêmes fonctions en une fois.')}</p>
            : <FunctionEditor title={t('proworkspace:members.bulk_for', '{{count}} membre(s) sélectionné(s)', { count: selected.length })} memberIds={selected} current={[]} library={library} overview={overview} run={run} onDone={() => setSelected([])} />}
        </section>
      )}
    </div>
  );
}

function FunctionEditor({ title, memberIds, current, library, overview, run, onDone }) {
  const { t } = useT('proworkspace');
  const id = useId();
  const [add, setAdd] = useState([]);
  const [remove, setRemove] = useState([]);
  const [primary, setPrimary] = useState('');
  const [confirm, setConfirm] = useState(true);
  const [exceptionCode, setException] = useState('');
  const [needException, setNeedException] = useState(false);
  const templateFunctions = library.templates.find((x) => x.key === overview.orgTemplate?.key)?.functions || null;
  const outside = templateFunctions ? add.filter((c) => !c.startsWith('resp.') && !templateFunctions.includes(c)) : [];
  const showException = needException || outside.length > 0;
  const flip = (list, set, code) => set(list.includes(code) ? list.filter((x) => x !== code) : [...list, code]);
  const submit = async (e) => {
    e.preventDefault();
    const out = await run({ op: 'functions', proUserIds: memberIds, add, remove, primary: primary || undefined, confirm, exceptionCode: exceptionCode || undefined }, t('proworkspace:members.saved', 'Fonctions enregistrées.'));
    if (out.ok) onDone?.();
    else if (out.code === 'EXCEPTION_REQUIRED') setNeedException(true);
  };
  const families = library.families;
  return (
    <form onSubmit={submit} className="mt-2 space-y-3 rounded-lg border border-ada-line bg-ada-surface p-3" aria-labelledby={`${id}-title`}>
      <h4 id={`${id}-title`} className="font-semibold text-ada-ink">{title}</h4>
      {library.hybrids?.length > 0 && (
        <div>
          <label htmlFor={`${id}-hybrid`} className="block text-sm">{t('proworkspace:members.hybrid', 'Rôle combiné courant (préremplit les cases)')}</label>
          <select id={`${id}-hybrid`} className="min-h-11 rounded-md border border-ada-line bg-ada-surface px-2" defaultValue="" onChange={(e) => { const h = library.hybrids.find((x) => x.key === e.target.value); if (h) setAdd([...new Set([...add, ...h.functions.filter((c) => !current.includes(c))])]); }}>
            <option value="">{t('proworkspace:common.choose', 'Choisir…')}</option>
            {library.hybrids.map((h) => <option key={h.key} value={h.key}>{hybridLabel(t, h.key, h.fr)}</option>)}
          </select>
        </div>
      )}
      {families.map((fam) => {
        const fns = library.functions.filter((f) => f.family === fam.code);
        if (!fns.length) return null;
        return (
          <fieldset key={fam.code} className="space-y-1">
            <legend className="text-sm font-medium text-ada-ink">{familyLabel(t, fam.code, fam.fr)}</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {fns.map((f) => {
                const has = current.includes(f.code);
                const authorityMissing = f.authorityRequired && !overview.authorities.includes(f.authorityRequired);
                return (
                  <label key={f.code} className="flex min-h-11 items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1 h-4 w-4" disabled={Boolean(authorityMissing) && !has}
                      checked={has ? !remove.includes(f.code) : add.includes(f.code)}
                      onChange={() => (has ? flip(remove, setRemove, f.code) : flip(add, setAdd, f.code))} />
                    <span>{functionLabel(t, f.code, f.fr)}{f.coordinationOnly ? ` — ${t('proworkspace:members.coordination_only', 'coordination, sans outil de soin')}` : ''}{authorityMissing ? ` — ${t('proworkspace:members.authority_missing', 'autorité vérifiée requise')}` : ''}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        );
      })}
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium text-ada-ink">{t('proworkspace:members.responsibilities', 'Responsabilités supplémentaires')}</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {library.responsibilities.map((r) => {
            const has = current.includes(r.code);
            return (
              <label key={r.code} className="flex min-h-11 items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1 h-4 w-4" checked={has ? !remove.includes(r.code) : add.includes(r.code)} onChange={() => (has ? flip(remove, setRemove, r.code) : flip(add, setAdd, r.code))} />
                <span>{functionLabel(t, r.code, r.fr)}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="grid gap-2 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-primary`} className="block text-sm">{t('proworkspace:members.primary_label', 'Fonction principale (facultatif)')}</label>
          <select id={`${id}-primary`} value={primary} onChange={(e) => setPrimary(e.target.value)} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2">
            <option value="">{t('proworkspace:members.no_primary', 'Aucune')}</option>
            {[...new Set([...current.filter((c) => !remove.includes(c)), ...add])].filter((c) => !c.startsWith('resp.')).map((c) => <option key={c} value={c}>{functionLabel(t, c, library.functions.find((f) => f.code === c)?.fr)}</option>)}
          </select>
        </div>
        {showException && (
          <div>
            <label htmlFor={`${id}-exc`} className="block text-sm">{t('proworkspace:members.exception', 'Raison de l’exception (obligatoire)')}</label>
            <select id={`${id}-exc`} required value={exceptionCode} onChange={(e) => setException(e.target.value)} aria-describedby={`${id}-exc-hint`} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2">
              <option value="">{t('proworkspace:common.choose', 'Choisir…')}</option>
              {library.exceptionCodes.map((c) => <option key={c} value={c}>{exceptionLabel(t, c)}</option>)}
            </select>
            <p id={`${id}-exc-hint`} className="text-xs text-ada-ink-3">{t('proworkspace:members.exception_hint', 'Cette affectation sort du modèle de la structure ou dépasse quatre fonctions. La raison est gardée dans le journal.')}</p>
          </div>
        )}
      </div>
      <label className="flex min-h-11 items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 h-4 w-4" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
        <span>{t('proworkspace:members.confirm_label', 'Je confirme que ces fonctions sont réellement exercées (l’attribution des rendez-vous peut les utiliser).')}</span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="min-h-11" disabled={!add.length && !remove.length && !primary}>{t('proworkspace:common.save', 'Enregistrer')}</Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={onDone}>{t('proworkspace:common.cancel', 'Annuler')}</Button>
      </div>
    </form>
  );
}
