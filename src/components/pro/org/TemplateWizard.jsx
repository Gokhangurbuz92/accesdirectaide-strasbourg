// @ts-nocheck
/**
 * R11-P — guided configuration from an organisation template (directive 03 §11 and §14): 1. choose a template, 2. preview what would be created and
 * what stays unchanged (untick what you do not want), 3. confirm and apply. Non-destructive: missing units and INACTIVE service drafts only; the server
 * refuses a preview that no longer matches (api/_services/pro-org.js templateApply). Then: functions of the members, readiness checks.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { functionLabel, itemLabel, serviceLabel, templateDescription, templateLabel, unitKindLabel, unitLabel } from '@/lib/proWorkspaceLabels';
import { orgApi, problemText } from './orgShared';

export default function TemplateWizard({ overview, library, onApplied, goTo }) {
  const { t } = useT('proworkspace');
  const id = useId();
  const [step, setStep] = useState(1);
  const [key, setKey] = useState(overview.orgTemplate?.key || '');
  const [plan, setPlan] = useState(null);
  const [units, setUnits] = useState(null);       // refs kept ticked (null = all)
  const [services, setServices] = useState(null); // labels kept ticked (null = all)
  const [confirm, setConfirm] = useState(false);
  const [mapFunctions, setMapFunctions] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState(null);
  const headingRef = useRef(null);
  // AUD-310 (WCAG 2.4.3 / 3.2.1): move the focus to the step heading only when the person changes step — never when the page opens (it used to
  // skip the skip link, the header and the navigation on every visit of « Organisation interne »)
  const stepShown = useRef(false);
  useEffect(() => { if (stepShown.current) headingRef.current?.focus(); stepShown.current = true; }, [step]);

  const fnFr = (code) => library.functions.find((f) => f.code === code)?.fr;
  const preview = async (u = units, s = services) => {
    setBusy(true); setProblem('');
    try {
      const out = await orgApi('GET', undefined, { view: 'preview', key, units: u ? u.join(',') || '-' : undefined, services: s ? s.join(',') || '-' : undefined });
      setPlan(out.plan); setStep(2);
    } catch (e) { setProblem(problemText(t, e)); } finally { setBusy(false); }
  };
  const toggle = (list, setList, all, value) => {
    const cur = list || all;
    const next = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value];
    setList(next);
    preview(setList === setUnits ? next : units, setList === setServices ? next : services);
  };
  const apply = async () => {
    if (!confirm) { setProblem(t('proworkspace:problem.confirmation', 'Cochez la confirmation avant d’appliquer.')); return; }
    setBusy(true); setProblem('');
    try {
      const out = await orgApi('POST', { op: 'template.apply', key, version: plan.templateVersion, hash: plan.hash, units: units || undefined, services: services || undefined, mapFunctions, confirm: true });
      setDone(out); setStep(4); onApplied?.();
    } catch (e) {
      if (e?.payload?.code === 'PREVIEW_STALE' && e.payload.plan) { setPlan(e.payload.plan); setStep(2); }
      setProblem(problemText(t, e));
    } finally { setBusy(false); }
  };

  const steps = [
    t('proworkspace:wizard.step.choose', 'Choisir un modèle'),
    t('proworkspace:wizard.step.preview', 'Vérifier l’aperçu'),
    t('proworkspace:wizard.step.confirm', 'Confirmer'),
    t('proworkspace:wizard.step.next', 'Fonctions et vérifications'),
  ];
  const chosen = library.templates.find((x) => x.key === key);

  return (
    <div className="space-y-5">
      <ol className="flex flex-wrap gap-2 text-sm" aria-label={t('proworkspace:wizard.progress', 'Étapes de la configuration')}>
        {steps.map((label, i) => (
          <li key={label} aria-current={step === i + 1 ? 'step' : undefined}
            className={`rounded-full border px-3 py-1 ${step === i + 1 ? 'border-ada-action bg-ada-action-soft font-semibold text-ada-ink' : 'border-ada-line text-ada-ink-2'}`}>
            {t('proworkspace:wizard.step_n', 'Étape {{n}}', { n: i + 1 })} · {label}
          </li>
        ))}
      </ol>
      {overview.orgTemplate && (
        <p className="text-sm text-ada-ink-2">{t('proworkspace:wizard.current', 'Modèle déjà appliqué : {{name}} (version {{version}}). Le réappliquer ne crée que ce qui manque.', { name: templateLabel(t, overview.orgTemplate.key, library.templates.find((x) => x.key === overview.orgTemplate.key)?.fr), version: overview.orgTemplate.version })}</p>
      )}
      {problem && <p role="alert" className="rounded-lg border border-ada-danger bg-ada-danger-soft p-3 text-ada-ink">{problem}</p>}

      {step === 1 && (
        <form onSubmit={(e) => { e.preventDefault(); if (key) preview(null, null); }} className="space-y-4">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-ada-ink focus:outline-none">{steps[0]}</h2>
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="sr-only">{steps[0]}</legend>
            {library.templates.map((tp) => (
              <label key={tp.key} htmlFor={`${id}-${tp.key}`} className={`flex min-h-11 cursor-pointer gap-3 rounded-lg border p-3 ${key === tp.key ? 'border-ada-action bg-ada-action-soft' : 'border-ada-line bg-ada-surface'}`}>
                <input id={`${id}-${tp.key}`} type="radio" name={`${id}-template`} value={tp.key} checked={key === tp.key} onChange={() => { setKey(tp.key); setUnits(null); setServices(null); }} className="mt-1 h-4 w-4" disabled={!overview.canEdit} />
                <span className="min-w-0">
                  <span className="block font-medium text-ada-ink">{templateLabel(t, tp.key, tp.fr)}</span>
                  <span className="block text-sm text-ada-ink-2">{templateDescription(t, tp.key, tp.description)}</span>
                  <span className="mt-1 block text-xs text-ada-ink-3">{t('proworkspace:wizard.effort', '{{units}} unités, {{services}} services proposés · {{required}} choix à faire, {{auto}} champs préremplis', { units: tp.units, services: tp.services, required: tp.setup?.requiredFields ?? '—', auto: tp.setup?.autoFilledFields ?? '—' })}</span>
                  {tp.authorityRequired && <span className="mt-1 block text-xs font-medium text-ada-ink">{t('proworkspace:wizard.authority', 'Réservé à une autorité vérifiée (service mandataire judiciaire).')}{overview.authorities.includes(tp.authorityRequired) ? ` ${t('proworkspace:wizard.authority_ok', 'Autorité vérifiée pour votre structure.')}` : ''}</span>}
                </span>
              </label>
            ))}
          </fieldset>
          <Button type="submit" className="min-h-11" disabled={!key || busy || !overview.canEdit}>{t('proworkspace:wizard.show_preview', 'Voir l’aperçu')}</Button>
        </form>
      )}

      {step === 2 && plan && (
        <div className="space-y-4">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-ada-ink focus:outline-none">{steps[1]} — {templateLabel(t, plan.templateKey, chosen?.fr)}</h2>
          <p className="text-sm text-ada-ink-2">{t('proworkspace:wizard.non_destructive', 'Rien de ce qui existe n’est modifié : {{units}} unité(s) et {{services}} service(s) existants restent tels quels. Les services proposés sont créés inactifs : vous les activez quand l’équipe est prête.', { units: plan.kept.units, services: plan.kept.services })}</p>
          {plan.authorityMissing && <p role="alert" className="rounded-lg border border-ada-danger bg-ada-danger-soft p-3 text-ada-ink">{t('proworkspace:problem.authority', 'Cette fonction ou ce modèle demande une autorité vérifiée (service mandataire judiciaire).')}</p>}
          <fieldset className="space-y-2">
            <legend className="font-medium text-ada-ink">{t('proworkspace:wizard.units', 'Unités')}</legend>
            {plan.units.map((u) => (
              <label key={u.ref} className="flex min-h-11 items-start gap-2">
                <input type="checkbox" className="mt-1 h-4 w-4" checked={u.action !== 'SKIPPED'} disabled={busy || u.action === 'KEEP'} onChange={() => toggle(units, setUnits, plan.units.map((x) => x.ref), u.ref)} />
                <span>
                  <span className="font-medium">{unitLabel(t, u.label, u.name)}</span> <span className="text-ada-ink-2">({unitKindLabel(t, u.kind)})</span>{' — '}
                  <span className="text-sm">{u.action === 'CREATE' ? t('proworkspace:wizard.will_create', 'sera créée') : u.action === 'KEEP' ? t('proworkspace:wizard.exists', 'existe déjà, inchangée') : t('proworkspace:wizard.skipped', 'non retenue')}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="font-medium text-ada-ink">{t('proworkspace:wizard.services', 'Services proposés (créés inactifs)')}</legend>
            {plan.services.map((s) => (
              <label key={s.label} className="flex min-h-11 items-start gap-2">
                <input type="checkbox" className="mt-1 h-4 w-4" checked={s.action !== 'SKIPPED'} disabled={busy || s.action === 'KEEP'} onChange={() => toggle(services, setServices, plan.services.map((x) => x.label), s.label)} />
                <span>
                  <span className="font-medium">{serviceLabel(t, s.label, s.name)}</span>{' — '}
                  <span className="text-sm">{s.action === 'CREATE_INACTIVE' ? t('proworkspace:wizard.will_create_inactive', 'sera créé inactif') : s.action === 'KEEP' ? t('proworkspace:wizard.service_exists', 'existe déjà, inchangé') : t('proworkspace:wizard.skipped_service', 'non retenu')}</span>
                  <span className="block text-xs text-ada-ink-3">{t('proworkspace:wizard.service_functions', 'Fonctions suggérées : {{list}}', { list: s.functions.map((c) => functionLabel(t, c, fnFr(c))).join(', ') })}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div>
            <h3 className="font-medium text-ada-ink">{t('proworkspace:wizard.functions', 'Fonctions recommandées pour l’équipe')}</h3>
            <p className="text-sm text-ada-ink-2">{plan.functionsRecommended.map((c) => functionLabel(t, c, fnFr(c))).join(' · ')}</p>
            <h3 className="mt-2 font-medium text-ada-ink">{t('proworkspace:wizard.dashboard', 'Tableau de bord proposé')}</h3>
            <p className="text-sm text-ada-ink-2">{plan.dashboard.map((w) => itemLabel(t, 'widgets', w)).join(' · ')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="min-h-11" onClick={() => setStep(1)}>{t('proworkspace:common.back', 'Retour')}</Button>
            <Button className="min-h-11" disabled={busy || plan.authorityMissing} onClick={() => setStep(3)}>{t('proworkspace:common.continue', 'Continuer')}</Button>
          </div>
        </div>
      )}

      {step === 3 && plan && (
        <div className="space-y-4">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-ada-ink focus:outline-none">{steps[2]}</h2>
          <p className="text-ada-ink">{t('proworkspace:wizard.summary', 'Seront créés : {{units}} unité(s) et {{services}} service(s) inactif(s). Aucun accès n’est donné, aucune fonction n’est attribuée.', { units: plan.counts.unitsToCreate, services: plan.counts.servicesToCreate })}</p>
          <label className="flex min-h-11 items-start gap-2">
            <input type="checkbox" className="mt-1 h-4 w-4" checked={mapFunctions} onChange={(e) => setMapFunctions(e.target.checked)} />
            <span>{t('proworkspace:wizard.map_functions', 'Associer aux nouveaux services les fonctions suggérées (l’attribution automatique ne retiendra que les membres dont la fonction est confirmée)')}</span>
          </label>
          <label className="flex min-h-11 items-start gap-2">
            <input type="checkbox" className="mt-1 h-4 w-4" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} aria-describedby={`${id}-confirm-hint`} />
            <span>{t('proworkspace:wizard.confirm', 'J’ai vérifié l’aperçu et je confirme l’application du modèle.')}</span>
          </label>
          <p id={`${id}-confirm-hint`} className="text-xs text-ada-ink-3">{t('proworkspace:wizard.confirm_hint', 'Vous pourrez renommer ou désactiver les unités et activer les services ensuite.')}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="min-h-11" onClick={() => setStep(2)}>{t('proworkspace:common.back', 'Retour')}</Button>
            <Button className="min-h-11" disabled={busy} onClick={apply}>{t('proworkspace:wizard.apply', 'Appliquer le modèle')}</Button>
          </div>
        </div>
      )}

      {step === 4 && done && (
        <div className="space-y-3" role="status">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-ada-ink focus:outline-none">{t('proworkspace:wizard.applied', 'Modèle appliqué')}</h2>
          <p>{t('proworkspace:wizard.applied_counts', '{{units}} unité(s) et {{services}} service(s) créés.', { units: done.unitsCreated, services: done.servicesCreated })}</p>
          <p className="text-sm text-ada-ink-2">{t('proworkspace:wizard.next_hint', 'Indiquez maintenant les fonctions réellement exercées par chaque membre, puis consultez les vérifications.')}</p>
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-11" onClick={() => goTo('members')}>{t('proworkspace:wizard.go_members', 'Fonctions des membres')}</Button>
            <Button variant="outline" className="min-h-11" onClick={() => goTo('readiness')}>{t('proworkspace:wizard.go_readiness', 'Vérifications')}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
