// @ts-nocheck
/**
 * R11-P — the unit tree of the structure (établissement › site › service › équipe; directive 03 §10) with each unit's memberships and their validity.
 * The tenant stays the structure: a unit groups people of the same structure and never opens another establishment's dossiers. A COORDINATOR or
 * MANAGER role in a unit is a permission (allocation coordination, organisation reading), granted here explicitly by the administrator.
 */
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatDate, useT } from '@/i18n';
import { assignmentKindLabel, unitKindLabel, unitRoleLabel } from '@/lib/proWorkspaceLabels';
import { dayStart, memberName, orgApi, problemText } from './orgShared';

const KINDS = ['ESTABLISHMENT', 'SITE', 'SERVICE', 'TEAM'];

export default function UnitTree({ overview, onChanged }) {
  const { t } = useT('proworkspace');
  const [problem, setProblem] = useState('');
  const [status, setStatus] = useState('');
  const run = async (body, okText) => {
    setProblem(''); setStatus('');
    try { await orgApi('POST', body); setStatus(okText); onChanged?.(); return true; } catch (e) { setProblem(problemText(t, e)); return false; }
  };
  const roots = overview.units.filter((u) => !u.parentId || !overview.units.some((x) => x.id === u.parentId));
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-ada-ink">{t('proworkspace:units.title', 'Structure interne')}</h2>
      {problem && <p role="alert" className="rounded-lg border border-ada-danger bg-ada-danger-soft p-3 text-ada-ink">{problem}</p>}
      <p role="status" className="sr-only">{status}</p>
      {overview.units.length === 0 && <p className="text-ada-ink-2">{t('proworkspace:units.empty', 'Aucune unité pour l’instant. Appliquez un modèle ou créez une première unité.')}</p>}
      {roots.length > 0 && <ul className="space-y-3">{roots.map((u) => <UnitNode key={u.id} unit={u} overview={overview} run={run} depth={0} />)}</ul>}
      {overview.canEdit && <UnitForm overview={overview} parentId={null} run={run} />}
    </div>
  );
}

function UnitNode({ unit, overview, run, depth }) {
  const { t } = useT('proworkspace');
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(unit.name);
  const children = overview.units.filter((u) => u.parentId === unit.id);
  const members = overview.memberships.filter((m) => m.orgUnitId === unit.id);
  const id = useId();
  return (
    <li className={`rounded-lg border border-ada-line bg-ada-surface p-3 ${unit.isActive ? '' : 'opacity-75'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-ada-ink">{unit.name}</h3>
        <span className="rounded-full border border-ada-line px-2 text-xs text-ada-ink-2">{unitKindLabel(t, unit.kind)}</span>
        {!unit.isActive && <span className="rounded-full border border-ada-line px-2 text-xs text-ada-ink-2">{t('proworkspace:units.inactive', 'désactivée')}</span>}
        {overview.canEdit && (
          <span className="ms-auto flex flex-wrap gap-2">
            <Button variant="outline" className="min-h-11" aria-expanded={edit} onClick={() => setEdit((v) => !v)}>{t('proworkspace:units.edit', 'Modifier')}</Button>
            {unit.isActive
              ? <Button variant="outline" className="min-h-11" onClick={() => { if (window.confirm(t('proworkspace:units.confirm_deactivate', 'Désactiver cette unité ? Les affectations en cours prendront fin aujourd’hui.'))) run({ op: 'unit', id: unit.id, isActive: false, endMemberships: true }, t('proworkspace:units.deactivated', 'Unité désactivée.')); }}>{t('proworkspace:units.deactivate', 'Désactiver')}</Button>
              : <Button variant="outline" className="min-h-11" onClick={() => run({ op: 'unit', id: unit.id, isActive: true }, t('proworkspace:units.reactivated', 'Unité réactivée.'))}>{t('proworkspace:units.reactivate', 'Réactiver')}</Button>}
          </span>
        )}
      </div>
      {edit && (
        <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run({ op: 'unit', id: unit.id, name }, t('proworkspace:units.renamed', 'Unité renommée.'))) setEdit(false); }}>
          <label htmlFor={`${id}-name`} className="text-sm">{t('proworkspace:units.name', 'Nom')}</label>
          <input id={`${id}-name`} value={name} maxLength={160} onChange={(e) => setName(e.target.value)} className="min-h-11 rounded-md border border-ada-line bg-ada-surface px-2" required />
          <Button type="submit" className="min-h-11">{t('proworkspace:common.save', 'Enregistrer')}</Button>
        </form>
      )}
      <h4 className="mt-3 text-sm font-medium text-ada-ink">{t('proworkspace:units.members', 'Membres')}</h4>
      {members.length === 0 ? <p className="text-sm text-ada-ink-2">{t('proworkspace:units.no_members', 'Aucun membre.')}</p> : (
        <ul className="mt-1 space-y-1 text-sm">
          {members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{memberName(overview, m.proUserId)}</span>
              <span>· {unitRoleLabel(t, m.roleInUnit)} · {assignmentKindLabel(t, m.assignmentKind)}</span>
              {m.replacesProUserId && <span>· {t('proworkspace:units.replaces', 'remplace {{name}}', { name: memberName(overview, m.replacesProUserId) })}</span>}
              <span className="text-ada-ink-2">· {m.validTo ? t('proworkspace:units.window', 'du {{from}} au {{to}}', { from: formatDate(m.validFrom), to: formatDate(m.validTo) }) : t('proworkspace:units.since', 'depuis le {{from}}', { from: formatDate(m.validFrom) })}</span>
              {!m.current && <span className="text-ada-ink-2">({m.validTo && new Date(m.validTo) <= new Date() ? t('proworkspace:units.ended', 'terminée') : t('proworkspace:units.upcoming', 'à venir')})</span>}
              {overview.canEdit && (m.current || !m.validTo || new Date(m.validTo) > new Date()) && (
                <Button variant="outline" className="min-h-11" onClick={() => run({ op: 'membership.end', membershipId: m.id }, t('proworkspace:units.membership_ended', 'Affectation terminée.'))}>{t('proworkspace:units.end', 'Terminer l’affectation')}</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {overview.canEdit && unit.isActive && <MembershipForm unit={unit} overview={overview} run={run} />}
      {children.length > 0 && <ul className="mt-3 space-y-3 border-s-2 border-ada-line ps-3">{children.map((c) => <UnitNode key={c.id} unit={c} overview={overview} run={run} depth={depth + 1} />)}</ul>}
      {overview.canEdit && unit.isActive && <UnitForm overview={overview} parentId={unit.id} run={run} />}
    </li>
  );
}

function UnitForm({ parentId, run }) {
  const { t } = useT('proworkspace');
  const id = useId();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(parentId ? 'TEAM' : 'ESTABLISHMENT');
  const [name, setName] = useState('');
  if (!open) return <Button variant="outline" className="mt-2 min-h-11" onClick={() => setOpen(true)}>{parentId ? t('proworkspace:units.add_child', 'Ajouter une sous-unité') : t('proworkspace:units.add_root', 'Ajouter une unité')}</Button>;
  return (
    <form className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-ada-line p-2" onSubmit={async (e) => { e.preventDefault(); if (await run({ op: 'unit', kind, name, parentId: parentId || undefined }, t('proworkspace:units.created', 'Unité créée.'))) { setOpen(false); setName(''); } }}>
      <div>
        <label htmlFor={`${id}-kind`} className="block text-sm">{t('proworkspace:units.kind', 'Type')}</label>
        <select id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value)} className="min-h-11 rounded-md border border-ada-line bg-ada-surface px-2">
          {KINDS.map((k) => <option key={k} value={k}>{unitKindLabel(t, k)}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-name`} className="block text-sm">{t('proworkspace:units.name', 'Nom')}</label>
        <input id={`${id}-name`} value={name} maxLength={160} required onChange={(e) => setName(e.target.value)} className="min-h-11 rounded-md border border-ada-line bg-ada-surface px-2" />
      </div>
      <Button type="submit" className="min-h-11">{t('proworkspace:common.create', 'Créer')}</Button>
      <Button type="button" variant="outline" className="min-h-11" onClick={() => setOpen(false)}>{t('proworkspace:common.cancel', 'Annuler')}</Button>
    </form>
  );
}

function MembershipForm({ unit, overview, run }) {
  const { t } = useT('proworkspace');
  const id = useId();
  const [open, setOpen] = useState(false);
  const [proUserId, setProUserId] = useState('');
  const [roleInUnit, setRole] = useState('MEMBER');
  const [assignmentKind, setKind] = useState('PERMANENT');
  const [replaces, setReplaces] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  if (!open) return <Button variant="outline" className="mt-2 min-h-11" onClick={() => setOpen(true)}>{t('proworkspace:units.add_member', 'Ajouter un membre')}</Button>;
  const submit = async (e) => {
    e.preventDefault();
    const ok = await run({ op: 'membership', unitId: unit.id, proUserId, roleInUnit, assignmentKind, replacesProUserId: replaces || undefined, validFrom: dayStart(from) || undefined, validTo: dayStart(to) || undefined },
      t('proworkspace:units.member_added', 'Membre ajouté.'));
    if (ok) setOpen(false);
  };
  return (
    <form className="mt-2 grid gap-2 rounded-lg border border-ada-line p-2 sm:grid-cols-2" onSubmit={submit}>
      <div>
        <label htmlFor={`${id}-m`} className="block text-sm">{t('proworkspace:units.member', 'Membre')}</label>
        <select id={`${id}-m`} required value={proUserId} onChange={(e) => setProUserId(e.target.value)} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2">
          <option value="">{t('proworkspace:common.choose', 'Choisir…')}</option>
          {overview.members.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-r`} className="block text-sm">{t('proworkspace:units.role', 'Rôle dans l’unité')}</label>
        <select id={`${id}-r`} value={roleInUnit} onChange={(e) => setRole(e.target.value)} aria-describedby={`${id}-r-hint`} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2">
          {['MEMBER', 'COORDINATOR', 'MANAGER'].map((r) => <option key={r} value={r}>{unitRoleLabel(t, r)}</option>)}
        </select>
        <p id={`${id}-r-hint`} className="text-xs text-ada-ink-3">{t('proworkspace:units.role_hint', 'Coordinateur(trice) et responsable sont des droits : traiter les demandes à attribuer, voir la charge de l’équipe. Ils ne donnent accès à aucun dossier.')}</p>
      </div>
      <div>
        <label htmlFor={`${id}-k`} className="block text-sm">{t('proworkspace:units.assignment', 'Affectation')}</label>
        <select id={`${id}-k`} value={assignmentKind} onChange={(e) => setKind(e.target.value)} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2">
          {['PERMANENT', 'TEMPORARY', 'REPLACEMENT'].map((k) => <option key={k} value={k}>{assignmentKindLabel(t, k)}</option>)}
        </select>
      </div>
      {assignmentKind !== 'PERMANENT' && (
        <div>
          <label htmlFor={`${id}-rep`} className="block text-sm">{assignmentKind === 'REPLACEMENT' ? t('proworkspace:units.replaced_required', 'Collègue remplacé(e) (obligatoire)') : t('proworkspace:units.replaced_optional', 'Collègue remplacé(e) (facultatif)')}</label>
          <select id={`${id}-rep`} value={replaces} required={assignmentKind === 'REPLACEMENT'} onChange={(e) => setReplaces(e.target.value)} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2">
            <option value="">{t('proworkspace:common.choose', 'Choisir…')}</option>
            {overview.members.filter((m) => m.id !== proUserId).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </div>
      )}
      <div>
        <label htmlFor={`${id}-from`} className="block text-sm">{t('proworkspace:units.from', 'Début (facultatif : aujourd’hui)')}</label>
        <input id={`${id}-from`} type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2" />
      </div>
      <div>
        <label htmlFor={`${id}-to`} className="block text-sm">{assignmentKind === 'PERMANENT' ? t('proworkspace:units.to_optional', 'Fin (facultatif)') : t('proworkspace:units.to_required', 'Fin (obligatoire)')}</label>
        <input id={`${id}-to`} type="date" value={to} required={assignmentKind !== 'PERMANENT'} onChange={(e) => setTo(e.target.value)} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2" />
      </div>
      <p className="text-xs text-ada-ink-3 sm:col-span-2">{t('proworkspace:units.replacement_hint', 'Un remplacement couvre les rendez-vous du ou de la collègue pendant la période. Il ne transfère aucun dossier.')}</p>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" className="min-h-11">{t('proworkspace:common.add', 'Ajouter')}</Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => setOpen(false)}>{t('proworkspace:common.cancel', 'Annuler')}</Button>
      </div>
    </form>
  );
}
