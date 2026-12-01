// @ts-nocheck
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatDate, useT } from '@/i18n';
import { SHARE_CONSENT_VERSION_CR01 } from '@/config/legal-drafts';
import { SHARE_PURPOSES } from '@/lib/hdsSharing';
import { shareLabels } from './shareLabels';

const field = 'mt-1 block w-full rounded-md border border-slate-400 p-2 text-base text-slate-900';

/**
 * CR-01 D-15 — the share consent partage-dossier@v2 (CR-01 file 06 § 2, approved 01/12/2026), shown ONLY when the HDS service announces exactly this version
 * (the version switch is the owner's env step HDS_SHARE_CONSENT_VERSION; v1 stays the active text until then). The person chooses a concrete purpose (closed
 * list), the shared sections (title and text always; documents optional; health information only with the SEPARATE explicit box, never ticked in advance)
 * and an end date. The approved text is shown with every variable filled — never with an unresolved {{…}} — and only then can the boxes be ticked.
 * @param {{ structureName: string, dossierTitle: string, busy: boolean, submitLabel: string, onSubmit: (scope: { purpose: string, sections: string[], health: boolean }, end: string) => void, onCancel?: () => void, testid?: string }} props
 */
export default function ShareConsentV2({ structureName, dossierTitle, busy, submitLabel, onSubmit, onCancel, testid = 'hds-share-v2' }) {
  const { t } = useT('compte');
  const ids = { purpose: useId(), end: useId(), docs: useId(), health: useId(), box: useId(), hbox: useId() };
  const [v, setV] = useState({ purpose: '', documents: false, health: false, end: '', box: false, healthBox: false });   // nothing ticked in advance
  const [problem, setProblem] = useState('');
  const L = shareLabels(t);
  const sections = ['SUMMARY', ...(v.documents ? ['DOCUMENTS'] : []), ...(v.health ? ['HEALTH'] : [])];
  const today = new Date().toISOString().slice(0, 10);
  const complete = Boolean(v.purpose && v.end && v.end > today);
  const submit = (e) => {
    e.preventDefault(); setProblem('');
    if (!v.purpose) { setProblem(t('compte:hds_dossiers.v2_purpose_required', 'Choisissez la finalité du partage.')); return; }
    if (!complete) { setProblem(t('compte:hds_dossiers.v2_end_required', 'Indiquez jusqu’à quelle date (après aujourd’hui) la structure peut accéder au dossier.')); return; }
    if (!v.box) { setProblem(t('compte:hds_dossiers.consent_required', 'Cochez la case pour donner votre accord.')); return; }
    if (v.health && !v.healthBox) { setProblem(t('compte:hds_dossiers.v2_health_required', 'Cochez la case distincte pour partager des informations sur votre santé, ou décochez « informations sur ma santé ».')); return; }
    onSubmit({ purpose: v.purpose, sections, health: v.health && v.healthBox }, v.end);
  };
  // changing a choice that the text names un-ticks the boxes: the agreement is always given to the text as shown
  const choose = (patch) => setV((s) => ({ ...s, ...patch, box: false, healthBox: false }));
  return (
    <form className="grid gap-3" onSubmit={submit} data-testid={testid}>
      <div><label htmlFor={ids.purpose} className="block text-sm font-medium text-slate-800">{t('compte:hds_dossiers.v2_purpose_label', 'Pour quoi partagez-vous ce dossier ?')}</label>
        <select id={ids.purpose} className={field} value={v.purpose} onChange={(e) => choose({ purpose: e.target.value })} data-testid={`${testid}-purpose`}>
          <option value="">{t('compte:hds_dossiers.v2_purpose_choose', 'Choisissez la finalité')}</option>
          {SHARE_PURPOSES.map((p) => <option key={p} value={p}>{L.purpose[p]}</option>)}
        </select></div>
      <fieldset className="space-y-1"><legend className="text-sm font-medium text-slate-800">{t('compte:hds_dossiers.v2_sections', 'Ce que vous partagez')}</legend>
        <label className="flex items-start gap-2 text-sm text-slate-800"><input type="checkbox" checked disabled readOnly className="mt-1" /><span>{t('compte:hds_dossiers.sec_SUMMARY', 'Le titre et le texte du dossier (toujours partagés)')}</span></label>
        <label htmlFor={ids.docs} className="flex items-start gap-2 text-sm text-slate-800"><input id={ids.docs} type="checkbox" className="mt-1" checked={v.documents} onChange={(e) => choose({ documents: e.target.checked })} data-testid={`${testid}-documents`} />
          <span>{t('compte:hds_dossiers.sec_DOCUMENTS', 'Les documents du dossier')}</span></label>
        <label htmlFor={ids.health} className="flex items-start gap-2 text-sm text-slate-800"><input id={ids.health} type="checkbox" className="mt-1" checked={v.health} onChange={(e) => choose({ health: e.target.checked })} data-testid={`${testid}-health`} />
          <span>{t('compte:hds_dossiers.sec_HEALTH', 'Des informations sur ma santé (dans le texte ou les documents)')}</span></label>
        <p className="text-xs text-slate-700">{t('compte:hds_dossiers.sec_health_hint', 'Cochez « informations sur ma santé » si le texte ou les documents partagés en contiennent. Sinon, retirez-les du dossier avant de le partager.')}</p>
      </fieldset>
      <div><label htmlFor={ids.end} className="block text-sm font-medium text-slate-800">{t('compte:hds_dossiers.v2_end', 'Accès jusqu’au')}</label>
        <input id={ids.end} type="date" min={today} className={field} value={v.end} onChange={(e) => choose({ end: e.target.value })} data-testid={`${testid}-end`} /></div>
      {complete ? (
        <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800" data-testid={`${testid}-text`}>
          <p>{t('legaldraft:cr01.partage-dossier.share_intro', "Vous choisissez de donner accès à {{structure}} à {{dossier}} pour {{purpose}}, jusqu'au {{until}}. Seuls les professionnels habilités de cette structure peuvent accéder aux éléments choisis. Vous pouvez retirer cet accès à tout moment depuis Mes dossiers partagés. Le retrait empêche les nouveaux accès; il ne rend pas illégal le traitement antérieur et n'efface pas automatiquement les copies que la structure doit conserver sur sa propre base légale. Vous pouvez continuer à utiliser les fonctions ordinaires sans partager ce dossier.", {
            structure: structureName,
            dossier: t('compte:hds_dossiers.v2_dossier', 'votre dossier « {{title}} » ({{sections}})', { title: dossierTitle, sections: sections.map((x) => L.section[x]).join(', ') }),
            purpose: L.purpose[v.purpose],
            until: formatDate(`${v.end}T12:00:00Z`),
          })}</p>
          <label htmlFor={ids.box} className="flex items-start gap-2"><input id={ids.box} type="checkbox" className="mt-1" checked={v.box} onChange={(e) => setV((s) => ({ ...s, box: e.target.checked }))} data-testid={`${testid}-box`} />
            <span>{t('legaldraft:cr01.partage-dossier.share_box', "J'accepte de partager les éléments indiqués avec cette structure, pour cette finalité et cette durée.")}</span></label>
          {v.health ? (
            <label htmlFor={ids.hbox} className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2"><input id={ids.hbox} type="checkbox" className="mt-1" checked={v.healthBox} onChange={(e) => setV((s) => ({ ...s, healthBox: e.target.checked }))} data-testid={`${testid}-health-box`} />
              <span>{t('legaldraft:cr01.partage-dossier.share_health_box', "J'accepte explicitement que les données de santé que j'ai choisies soient communiquées à cette structure pour cette finalité. Je peux retirer cet accord sans renoncer à l'accès ordinaire au service.")}</span></label>
          ) : null}
          <p className="text-xs text-slate-700">{t('compte:hds_dossiers.v2_version', 'Texte d’accord, version {{v}}', { v: SHARE_CONSENT_VERSION_CR01 })}</p>
        </div>
      ) : <p className="text-sm text-slate-700" data-testid={`${testid}-incomplete`}>{t('compte:hds_dossiers.v2_incomplete', 'Choisissez la finalité et la date de fin pour lire le texte d’accord.')}</p>}
      {problem ? <p role="alert" className="text-sm text-red-800">{problem}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !complete} data-testid={`${testid}-submit`}>{submitLabel}</Button>
        {onCancel ? <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{t('compte:hds_dossiers.v2_cancel', 'Annuler')}</Button> : null}
      </div>
    </form>
  );
}
