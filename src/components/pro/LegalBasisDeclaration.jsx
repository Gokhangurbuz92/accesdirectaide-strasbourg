// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { formatDate, useT } from '@/i18n';
import { ANNEX_2E_VERSION, LEGAL_BASIS_TEXT_VERSION, LINKED_RETENTION_MAX_DAYS, LINKED_RETENTION_MIN_DAYS, STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION, STRUCTURE_CONDITIONS_PATH } from '@/config/legalBasis';

function useLabels() {
  const { t } = useT('pro');
  return {
    basis: {
      e: t('pro:legalbasis.basis_e', 'Article 6, paragraphe 1, point e) du RGPD — mission d’intérêt public légalement établie'),
      c: t('pro:legalbasis.basis_c', 'Article 6, paragraphe 1, point c) du RGPD — obligation légale précise qui impose le traitement'),
      f: t('pro:legalbasis.basis_f', 'Article 6, paragraphe 1, point f) du RGPD — intérêt légitime d’un organisme privé, avec une analyse de mise en balance documentée'),
      b: t('pro:legalbasis.basis_b', 'Article 6, paragraphe 1, point b) du RGPD — contrat avec la personne, lorsque le traitement est réellement nécessaire à ce contrat'),
    },
    art9: {
      a: t('pro:legalbasis.art9_a', 'Article 9, paragraphe 2, point a) — consentement explicite, seulement s’il est réellement libre et approprié'),
      b: t('pro:legalbasis.art9_b', 'Article 9, paragraphe 2, point b) — droit du travail, de la sécurité sociale et de la protection sociale'),
      c: t('pro:legalbasis.art9_c', 'Article 9, paragraphe 2, point c) — intérêts vitaux, la personne ne pouvant pas consentir'),
      g: t('pro:legalbasis.art9_g', 'Article 9, paragraphe 2, point g) — motif d’intérêt public important prévu par la loi'),
      h: t('pro:legalbasis.art9_h', 'Article 9, paragraphe 2, point h) — prise en charge sanitaire ou sociale, par un professionnel soumis au secret (article 9, paragraphe 3)'),
    },
    capability: {
      'pro.outcome_measurement': t('pro:legalbasis.cap_pilotage', 'Pilotage'),
      'pro.orientation_selections': t('pro:legalbasis.cap_selections', 'Sélections d’orientation'),
    },
  };
}

/**
 * R12 (owner decision 02/12/2026) — « Base juridique de la structure » for one capability: what the structure declared, or, for a structure administrator
 * (the controller's representative), the form to record or update it. The structure decides; AccesDirectAide never chooses nor validates it.
 * Server: /api/pro/legal-basis (api/_handlers/pro/legal-basis.js). Shown by Pilotage and Sélections, open when they met a LEGAL_BASIS_* refusal.
 * D0303 (03/12/2026): the administrator also accepts, for the structure, the current conditions for structures and annex 2E (two explicit checkboxes, the
 * versions sent and stored with the declaration); a declaration accepted under older versions is shown as needing a new acceptance.
 */
export default function LegalBasisDeclaration({ capability, open = false, onSaved }) {
  const { t } = useT('pro');
  const L = useLabels();
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const [form, setForm] = useState({ legalBasis: '', liaReference: '', art9Condition: '', art9Reference: '', linkedRetentionDays: '', linkedRetentionReference: '', confirm: false, acceptConditions: false, acceptAnnex: false });
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const data = await proRdvRequest('/api/pro/legal-basis');
      setState({ loading: false, data, error: '' });
      const d = (data.declarations || []).find((x) => x.capability === capability);
      const lr = capability === 'pro.orientation_selections' ? data.linkedRetention : null;
      if (d) setForm({ legalBasis: d.legalBasis, liaReference: d.liaReference || '', art9Condition: d.art9Condition || '', art9Reference: d.art9Reference || '',
        linkedRetentionDays: lr?.days ? String(lr.days) : '', linkedRetentionReference: lr?.reference || '', confirm: false, acceptConditions: false, acceptAnnex: false });
    } catch { setState({ loading: false, data: null, error: t('pro:legalbasis.load_error', 'La déclaration de base juridique n’a pas pu être chargée.') }); }
  }, [capability]);   // eslint-disable-line react-hooks/exhaustive-deps -- t only changes the message language
  useEffect(() => { load(); }, [load]);

  const selections = capability === 'pro.orientation_selections';
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setMsg('');
    try {
      await proRdvRequest('/api/pro/legal-basis', { method: 'POST', body: { capability, legalBasis: form.legalBasis, liaReference: form.legalBasis === 'f' ? form.liaReference : undefined,
        art9Condition: form.art9Condition || undefined, art9Reference: form.art9Condition ? form.art9Reference : undefined,
        ...(selections && form.linkedRetentionDays ? { linkedRetentionDays: form.linkedRetentionDays, linkedRetentionReference: form.linkedRetentionReference } : {}), confirmTextVersion: form.confirm ? LEGAL_BASIS_TEXT_VERSION : '',
        conditionsVersion: form.acceptConditions ? STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION : '', annexVersion: form.acceptAnnex ? ANNEX_2E_VERSION : '' } });
      setMsg(t('pro:legalbasis.saved', 'Déclaration enregistrée. Elle est journalisée avec votre nom, la date et la version du texte.'));
      await load();
      if (onSaved) onSaved();
    } catch (err) { setMsg(err?.payload?.message || t('pro:legalbasis.save_error', 'La déclaration n’a pas pu être enregistrée.')); }
    setBusy(false);
  };

  const d = (state.data?.declarations || []).find((x) => x.capability === capability);
  const id = `legal-basis-${capability.replace(/\W/g, '-')}`;
  return (
    <details open={open || undefined} className="space-y-2 rounded-md border border-ada-line bg-ada-surface p-3 text-sm" data-testid="legal-basis-section">
      <summary className="cursor-pointer font-semibold text-ada-ink">{t('pro:legalbasis.title', 'Base juridique de la structure — {{capability}}', { capability: L.capability[capability] || capability })}</summary>
      <p className="text-ada-ink-2">{t('pro:legalbasis.intro', 'Votre structure est responsable de ce traitement ; AccesDirectAide agit pour son compte. Avant d’utiliser cette fonction avec des données réelles, un·e administrateur·rice de la structure déclare la base juridique qui s’applique à son activité. Il n’y a pas de base commune à toutes les structures, et AccesDirectAide ne la choisit pas.')}</p>
      {state.loading ? <p role="status">{t('pro:legalbasis.loading', 'Chargement…')}</p> : null}
      {state.error ? <p role="alert" className="text-red-800">{state.error}</p> : null}
      {d ? (
        <div className="space-y-1" data-testid="legal-basis-current">
          <p>{t('pro:legalbasis.current', 'Déclarée le {{date}} : {{basis}}', { date: formatDate(new Date(d.declaredAt)), basis: L.basis[d.legalBasis] || d.legalBasis })}</p>
          {d.liaReference ? <p>{t('pro:legalbasis.current_lia', 'Analyse d’intérêt légitime : {{ref}}', { ref: d.liaReference })}</p> : null}
          <p>{d.art9Condition ? t('pro:legalbasis.current_art9', 'Données particulières (article 9) : {{condition}} — {{ref}}', { condition: L.art9[d.art9Condition] || d.art9Condition, ref: d.art9Reference })
            : t('pro:legalbasis.current_no_art9', 'Aucune condition de l’article 9 déclarée : les sélections protégées (santé, handicap, données particulières) restent fermées.')}</p>
          {d.acceptanceCurrent
            ? <p data-testid="legal-basis-acceptance">{t('pro:legalbasis.current_acceptance', 'Acceptés pour la structure le {{date}} : conditions pour les structures {{conditions}} et annexe 2E {{annex}}.', { date: formatDate(new Date(d.acceptedAt)), conditions: d.conditionsVersion, annex: d.annexVersion })}</p>
            : <p className="font-medium text-ada-ink" data-testid="legal-basis-acceptance-missing">{t('pro:legalbasis.acceptance_missing', 'Votre structure n’a pas encore accepté la version en vigueur des conditions pour les structures et de l’annexe 2E : la fonction reste inutilisable jusqu’à ce qu’un·e administrateur·rice enregistre à nouveau la déclaration en les acceptant.')}</p>}
          {selections ? <p data-testid="legal-basis-current-retention">{state.data?.linkedRetention?.days
            ? t('pro:legalbasis.current_linked_retention', 'Sélections reliées à un dossier : conservées {{days}} jours après le dernier contact ({{ref}}).', { days: state.data.linkedRetention.days, ref: state.data.linkedRetention.reference })
            : t('pro:legalbasis.current_linked_retention_default', 'Sélections reliées à un dossier : durée par défaut, deux ans après le dernier contact.')}</p> : null}
        </div>
      ) : state.data ? <p className="font-medium text-ada-ink" data-testid="legal-basis-missing">{t('pro:legalbasis.missing', 'Aucune base juridique n’est encore déclarée pour cette fonction : elle reste inutilisable.')}</p> : null}
      {state.data && !state.data.canDeclare ? <p data-testid="legal-basis-ask-admin">{t('pro:legalbasis.ask_admin', 'Seul·e un·e administrateur·rice de votre structure peut faire cette déclaration. Demandez-lui de l’enregistrer.')}</p> : null}
      {state.data?.termsInForce === false ? <p className="font-medium text-ada-ink" data-testid="legal-basis-terms-not-in-force">{t('pro:legalbasis.terms_not_in_force', 'Les conditions pour les structures et l’annexe 2E que cette déclaration fait accepter ne sont pas encore en vigueur : elles le seront à leur publication, avec l’ouverture de Sélections ou de Pilotage. Aucune déclaration ne peut être enregistrée d’ici là.')}</p> : null}
      {state.data?.canDeclare ? (
        <form onSubmit={save} className="space-y-3" data-testid="legal-basis-form">
          <fieldset className="space-y-1">
            <legend className="font-medium text-ada-ink">{t('pro:legalbasis.basis_legend', 'Base juridique (article 6 du RGPD)')}</legend>
            {['e', 'c', 'f', 'b'].map((k) => (
              <label key={k} className="flex min-h-11 items-start gap-2" htmlFor={`${id}-basis-${k}`}>
                <input id={`${id}-basis-${k}`} type="radio" name={`${id}-basis`} className="mt-1 h-5 w-5" value={k} checked={form.legalBasis === k} onChange={() => setForm({ ...form, legalBasis: k })} />
                <span>{L.basis[k]}</span>
              </label>
            ))}
          </fieldset>
          {form.legalBasis === 'f' ? (
            <label className="block space-y-1" htmlFor={`${id}-lia`}>
              <span>{t('pro:legalbasis.lia_field', 'Référence de votre analyse de mise en balance (obligatoire pour l’intérêt légitime)')}</span>
              <input id={`${id}-lia`} className="min-h-11 w-full rounded-md border border-ada-line px-3" maxLength={200} required value={form.liaReference} onChange={(e) => setForm({ ...form, liaReference: e.target.value })} />
            </label>
          ) : null}
          <label className="block space-y-1" htmlFor={`${id}-art9`}>
            <span>{capability === 'pro.orientation_selections'
              ? t('pro:legalbasis.art9_field_selections', 'Condition de l’article 9 du RGPD (nécessaire pour les sélections protégées : santé, handicap, données particulières)')
              : t('pro:legalbasis.art9_field', 'Condition de l’article 9 du RGPD (si des données particulières sont concernées)')}</span>
            <select id={`${id}-art9`} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2" value={form.art9Condition} onChange={(e) => setForm({ ...form, art9Condition: e.target.value })}>
              <option value="">{t('pro:legalbasis.art9_none', 'Aucune (pas de données particulières)')}</option>
              {['a', 'b', 'c', 'g', 'h'].map((k) => <option key={k} value={k}>{L.art9[k]}</option>)}
            </select>
          </label>
          {form.art9Condition ? (
            <label className="block space-y-1" htmlFor={`${id}-art9ref`}>
              <span>{t('pro:legalbasis.art9_ref_field', 'Référence qui fonde cette condition (texte applicable, organisation du secret professionnel, procédure de consentement…)')}</span>
              <input id={`${id}-art9ref`} className="min-h-11 w-full rounded-md border border-ada-line px-3" maxLength={200} required value={form.art9Reference} onChange={(e) => setForm({ ...form, art9Reference: e.target.value })} />
            </label>
          ) : null}
          {selections ? (
            <div className="space-y-2" data-testid="legal-basis-linked-retention">
              <label className="block space-y-1" htmlFor={`${id}-lr-days`}>
                <span>{t('pro:legalbasis.linked_retention_field', 'Durée de conservation des sélections reliées à un dossier, selon la politique documentée de votre structure (en jours après le dernier contact, de {{min}} à {{max}} ; laissez vide pour la durée par défaut de deux ans)', { min: LINKED_RETENTION_MIN_DAYS, max: LINKED_RETENTION_MAX_DAYS })}</span>
                <input id={`${id}-lr-days`} type="number" inputMode="numeric" min={LINKED_RETENTION_MIN_DAYS} max={LINKED_RETENTION_MAX_DAYS} step={1} className="min-h-11 w-40 rounded-md border border-ada-line px-3"
                  value={form.linkedRetentionDays} onChange={(e) => setForm({ ...form, linkedRetentionDays: e.target.value })} />
              </label>
              {form.linkedRetentionDays ? (
                <label className="block space-y-1" htmlFor={`${id}-lr-ref`}>
                  <span>{t('pro:legalbasis.linked_retention_ref_field', 'Référence de la politique de la structure qui fixe cette durée (projet de service, règlement, procédure…)')}</span>
                  <input id={`${id}-lr-ref`} className="min-h-11 w-full rounded-md border border-ada-line px-3" maxLength={200} required value={form.linkedRetentionReference}
                    onChange={(e) => setForm({ ...form, linkedRetentionReference: e.target.value })} />
                </label>
              ) : null}
            </div>
          ) : null}
          <label className="flex items-start gap-2" htmlFor={`${id}-confirm`}>
            <input id={`${id}-confirm`} type="checkbox" className="mt-1 h-5 w-5" checked={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.checked })} />
            <span>{t('pro:legalbasis.confirm', 'En qualité de représentant·e habilité·e de la structure, responsable du traitement, je déclare la base juridique applicable à notre activité pour cette fonction (et, pour des données relevant de l’article 9 du RGPD, la condition applicable). Cette déclaration engage la structure ; AccesDirectAide, sous-traitant, ne la choisit ni ne la valide. Elle est conservée avec son auteur, sa date et la version de ce texte.')}</span>
          </label>
          <label className="flex items-start gap-2" htmlFor={`${id}-accept-conditions`}>
            <input id={`${id}-accept-conditions`} data-testid="legal-basis-accept-conditions" type="checkbox" className="mt-1 h-5 w-5" checked={form.acceptConditions} onChange={(e) => setForm({ ...form, acceptConditions: e.target.checked })} />
            <span>{t('pro:legalbasis.accept_conditions', 'J’accepte, pour la structure, les conditions pour les structures (version {{version}}), y compris leurs clauses de sous-traitance (article 28 du RGPD) :', { version: STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION })}{' '}
              <a className="underline" href={STRUCTURE_CONDITIONS_PATH} target="_blank" rel="noopener">{t('pro:legalbasis.read_conditions', 'lire les conditions pour les structures')}</a></span>
          </label>
          <label className="flex items-start gap-2" htmlFor={`${id}-accept-annex`}>
            <input id={`${id}-accept-annex`} data-testid="legal-basis-accept-annex" type="checkbox" className="mt-1 h-5 w-5" checked={form.acceptAnnex} onChange={(e) => setForm({ ...form, acceptAnnex: e.target.checked })} />
            <span>{t('pro:legalbasis.accept_annex', 'J’accepte, pour la structure, l’annexe 2E — accord de sous-traitance (article 28 du RGPD) pour le pilotage et les sélections d’orientation (version {{version}}), décrite à la section 3 des conditions et dont le texte intégral est remis par AccesDirectAide :', { version: ANNEX_2E_VERSION })}{' '}
              <a className="underline" href={STRUCTURE_CONDITIONS_PATH} target="_blank" rel="noopener">{t('pro:legalbasis.read_annex', 'voir la section 3 des conditions')}</a></span>
          </label>
          <Button type="submit" size="sm" disabled={busy || state.data?.termsInForce === false || !form.legalBasis || !form.confirm || !form.acceptConditions || !form.acceptAnnex}>{d ? t('pro:legalbasis.update', 'Mettre à jour la déclaration') : t('pro:legalbasis.record', 'Enregistrer la déclaration')}</Button>
        </form>
      ) : null}
      {msg ? <p role="status">{msg}</p> : null}
    </details>
  );
}
