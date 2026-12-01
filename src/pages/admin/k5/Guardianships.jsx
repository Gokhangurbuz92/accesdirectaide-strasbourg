// @ts-nocheck
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/api/client';
import { useT, formatDate } from '@/i18n';
import { explain } from './helpers.js';
import { REASON_MAX, REASON_MIN, validate, validateReview } from './guardians-validate.js';

/**
 * R46 / C05 — « Représentants légaux : vérification renforcée » (/admin/representants-legaux): the verifier's side of the guardian state machine
 * (api/_services/guardianship.js) through POST /api/admin/guardianships (list / record; named administrator session with MFA). The page shows the links that
 * wait for the strong check — an identifier and a date only, never a name, an e-mail or an account — and records the check with a method the DPO's age
 * policy allows and the reason (10 to 500 characters, kept in the audit trail). While the DPO has not set the policy, no method exists: the page says so
 * and offers no record form (the server answers POLICY_PENDING anyway, fail-closed).
 * R12 / B12: the evidence of parental authority or guardianship is examined OUTSIDE the platform (nothing is uploaded); the form records the facts it
 * confirms (authority, joint or sole exercise, kind of evidence, the date of the minor's 18th birthday, an earlier end). Contested links and verified links
 * held by a conflict (separated parents, sole authority next to another link) are reviewed here: reinstate, refuse or end — never decided by the platform.
 */

function methodLabel(t, m) {
  return {
    PROFESSIONAL_ATTESTATION: t('admin:k5.guardians.method.professional_attestation', 'Attestation d’un professionnel habilité'),
    IDENTITY_DOCUMENT_CHECK: t('admin:k5.guardians.method.identity_document_check', 'Contrôle des pièces d’identité et du justificatif de représentation légale'),
    OFFICIAL_IDENTITY_SERVICE: t('admin:k5.guardians.method.official_identity_service', 'Service d’identité officiel'),
    ORIGINAL_SHOWN: t('admin:k5.guardians.method.original_shown', 'Original présenté en personne (rien n’est copié ni conservé)'),
    CERTIFIED_COPY_EXAMINED: t('admin:k5.guardians.method.certified_copy', 'Copie certifiée examinée (rien n’est conservé)'),
    COURT_CONFIRMATION: t('admin:k5.guardians.method.court_confirmation', 'Confirmation obtenue auprès du greffe'),
  }[m] || m;
}

const authorityLabel = (t, k) => ({
  AUTORITE_PARENTALE: t('admin:k5.guardians.authority.parental', 'Autorité parentale'),
  TUTELLE_MINEUR: t('admin:k5.guardians.authority.tutelle', 'Tutelle d’un mineur'),
  DELEGATION_AUTORITE_PARENTALE: t('admin:k5.guardians.authority.delegation', 'Délégation de l’autorité parentale'),
}[k] || k);
const exerciseLabel = (t, k) => ({ JOINT: t('admin:k5.guardians.exercise.joint', 'Exercée en commun (chaque titulaire est vérifié séparément)'), SOLE: t('admin:k5.guardians.exercise.sole', 'Exercée par cette personne seule') }[k] || k);
const evidenceLabel = (t, k) => ({
  ACTE_NAISSANCE: t('admin:k5.guardians.evidence.birth', 'Acte de naissance'),
  LIVRET_FAMILLE: t('admin:k5.guardians.evidence.livret', 'Livret de famille'),
  JUGEMENT_JAF: t('admin:k5.guardians.evidence.jaf', 'Décision du juge aux affaires familiales'),
  DECISION_TUTELLE: t('admin:k5.guardians.evidence.tutelle', 'Décision d’ouverture de la tutelle'),
  JUGEMENT_DELEGATION: t('admin:k5.guardians.evidence.delegation', 'Jugement de délégation'),
}[k] || k);
const endLabel = (t, k) => ({
  EMANCIPATION: t('admin:k5.guardians.end.emancipation', 'Émancipation'),
  AUTHORITY_WITHDRAWN: t('admin:k5.guardians.end.withdrawn', 'Autorité retirée'),
  DECISION_CHANGED: t('admin:k5.guardians.end.changed', 'Décision modifiée'),
  DECEASED: t('admin:k5.guardians.end.deceased', 'Décès'),
  CONTEST_UPHELD: t('admin:k5.guardians.end.contest', 'Contestation reconnue fondée'),
  OTHER: t('admin:k5.guardians.end.other', 'Autre motif'),
}[k] || k);
const holdLabel = (t, k) => ({
  CONTESTED: t('admin:k5.guardians.hold.contested', 'contesté'),
  AUTHORITY_CONFLICT: t('admin:k5.guardians.hold.conflict', 'autorité en conflit avec un autre lien'),
  SEPARATED_PARENTS_PENDING: t('admin:k5.guardians.hold.separated', 'autre titulaire pas encore vérifié'),
}[k] || k);

/** the server's refusal in the page language (codes of guardianship.js and of the handler); anything else through the shared K5 explanation */
function refusalText(t, e) {
  const code = e?.payload?.error;
  const known = {
    POLICY_PENDING: t('admin:k5.guardians.err.policy_pending', 'La façon de vérifier un représentant légal n’est pas encore fixée par la politique de la personne déléguée à la protection des données : rien n’a été enregistré.'),
    METHOD_NOT_ALLOWED: t('admin:k5.guardians.err.method_not_allowed', 'Cette méthode n’est pas prévue par la politique en vigueur : rien n’a été enregistré.'),
    INVALID_STATE: t('admin:k5.guardians.err.invalid_state', 'Ce lien n’attend plus de vérification renforcée (il a changé entre-temps) : rien n’a été enregistré.'),
    NOT_FOUND: t('admin:k5.guardians.err.not_found', 'Lien introuvable : il a peut-être été retiré.'),
    ALREADY_REVOKED: t('admin:k5.guardians.err.revoked', 'Ce lien a été retiré : rien n’a été enregistré.'),
    reason_required: t('admin:k5.guardians.err.reason', 'Le motif doit faire de 10 à 500 caractères, en texte simple (sans < ni >).'),
    VERIFICATION_NOT_INSTALLED: t('admin:k5.guardians.err.not_installed', 'La vérification n’est pas encore installée sur cet environnement (migration 0069) : rien n’a été enregistré.'),
    INVALID_EVIDENCE: t('admin:k5.guardians.err.evidence', 'Ce type de pièce ne correspond pas à l’autorité indiquée : rien n’a été enregistré.'),
    INVALID_MAJORITY_DATE: t('admin:k5.guardians.err.majority', 'La date des 18 ans doit être postérieure à aujourd’hui et d’au plus 18 ans : rien n’a été enregistré.'),
    INVALID_END_DATE: t('admin:k5.guardians.err.until', 'La date de fin doit être comprise entre aujourd’hui et la veille des 18 ans : rien n’a été enregistré.'),
    INVALID_EXERCISE: t('admin:k5.guardians.err.exercise', 'Une tutelle est enregistrée comme exercée par la personne désignée seule : rien n’a été enregistré.'),
    LINK_ENDED: t('admin:k5.guardians.err.ended', 'Ce lien a pris fin : rien n’a été enregistré.'),
  };
  if (e?.status === 503 && e?.payload?.error === 'CAPABILITY_NOT_OPEN') return t('admin:k5.guardians.err.closed', 'Cette fonction n’est pas ouverte sur cet environnement.');
  return known[code] || explain(e);
}

export default function AdminGuardianships() {
  const { t } = useT('admin');
  const uid = useId();
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const EMPTY = { id: '', authorityKind: '', exercise: '', evidenceKind: '', method: '', majorityOn: '', validUntil: '', reason: '' };
  const [form, setForm] = useState(EMPTY);
  const [review, setReview] = useState({ id: '', action: '', endReason: '', reason: '' });
  const [reviewErrors, setReviewErrors] = useState({});
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [problem, setProblem] = useState('');
  const summaryRef = useRef(null);

  const load = useCallback(async () => {
    try { setState({ loading: false, error: '', data: await apiClient.admin.k5('guardianships', { action: 'list' }) }); }
    catch (e) { setState({ loading: false, error: refusalText(t, e), data: null }); }
  }, [t]);
  useEffect(() => { load(); }, [load]);

  const data = state.data;
  const pending = data?.pending || [];
  const methods = data?.policy?.methods || [];
  const policyPending = data && data.policy?.strongVerification !== 'CONFIGURED';
  const ids = { link: `${uid}-link`, method: `${uid}-method`, reason: `${uid}-reason`, authorityKind: `${uid}-authority`, exercise: `${uid}-exercise`, evidenceKind: `${uid}-evidence`,
    majorityOn: `${uid}-majority`, validUntil: `${uid}-until` };
  const voc = data?.vocabulary || { authorityKinds: [], exercises: [], evidenceKinds: [], endReasons: [] };
  const toReview = [...(data?.contested || []), ...(data?.held || [])];
  const errId = (k) => `${uid}-${k}-error`;
  const fmtDate = (d) => { try { return formatDate(d, { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return String(d); } };

  const submit = async (ev) => {
    ev.preventDefault();
    setDone(''); setProblem('');
    const v = validate(form, t);
    setErrors(v);
    if (Object.keys(v).length) {
      // the summary takes the focus: each entry links to its field
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    setBusy(true);
    try {
      const out = await apiClient.admin.k5('guardianships', { action: 'verify', id: form.id, authorityKind: form.authorityKind, exercise: form.exercise, evidenceKind: form.evidenceKind,
        method: form.method, majorityOn: form.majorityOn, ...(form.validUntil ? { validUntil: form.validUntil } : {}), note: form.reason.trim() });
      setDone(t('admin:k5.guardians.recorded', 'Vérification renforcée enregistrée : le lien est maintenant vérifié ({{status}}). Le motif est conservé dans le journal d’audit.', { status: out?.guardianship?.status || 'VERIFIED_STRONG' }));
      setForm(EMPTY);
      await load();
    } catch (e) { setProblem(refusalText(t, e)); }
    finally { setBusy(false); }
  };

  const submitReview = async (ev) => {
    ev.preventDefault();
    setDone(''); setProblem('');
    const v = validateReview(review, t);
    if (!review.id) v.id = t('admin:k5.guardians.v.link', 'Choisissez le lien vérifié.');
    setReviewErrors(v);
    if (Object.keys(v).length) return;
    setBusy(true);
    try {
      await apiClient.admin.k5('guardianships', { action: review.action, id: review.id, ...(review.action === 'end' ? { reason: review.endReason } : {}), note: review.reason.trim() });
      setDone(t('admin:k5.guardians.reviewed', 'Décision enregistrée. La note est conservée dans le journal d’audit.'));
      setReview({ id: '', action: '', endReason: '', reason: '' });
      await load();
    } catch (e) { setProblem(refusalText(t, e)); }
    finally { setBusy(false); }
  };
  const selectField = (key, label, options, render, required = true) => (
    <div className="space-y-1">
      <label htmlFor={ids[key]} className="block text-sm font-medium">{label}{required ? <span aria-hidden="true"> *</span> : null}</label>
      <select id={ids[key]} value={form[key]} required={required} aria-invalid={errors[key] ? 'true' : undefined} aria-describedby={errors[key] ? errId(key) : undefined}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} className="min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm">
        <option value="">{t('admin:k5.guardians.method_choose', '— Choisir —')}</option>
        {options.map((m) => <option key={m} value={m}>{render(m)}</option>)}
      </select>
      {errors[key] ? <p id={errId(key)} className="text-sm text-rose-800">{errors[key]}</p> : null}
    </div>
  );
  const dateField = (key, label, hint, required) => (
    <div className="space-y-1">
      <label htmlFor={ids[key]} className="block text-sm font-medium">{label}{required ? <span aria-hidden="true"> *</span> : null}</label>
      <p id={`${ids[key]}-hint`} className="text-sm text-slate-700">{hint}</p>
      <input id={ids[key]} type="date" value={form[key]} required={required} aria-invalid={errors[key] ? 'true' : undefined}
        aria-describedby={`${ids[key]}-hint${errors[key] ? ` ${errId(key)}` : ''}`} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        className="min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm" />
      {errors[key] ? <p id={errId(key)} className="text-sm text-rose-800">{errors[key]}</p> : null}
    </div>
  );

  const fieldErrors = Object.entries(errors);
  const labelOf = { id: t('admin:k5.guardians.link_legend', 'Lien vérifié'), method: t('admin:k5.guardians.method_label', 'Méthode utilisée'), reason: t('admin:k5.guardians.reason_label', 'Motif : comment la vérification a été faite'),
    authorityKind: t('admin:k5.guardians.authority_label', 'Autorité établie par la pièce'), exercise: t('admin:k5.guardians.exercise_label', 'Exercice de l’autorité'),
    evidenceKind: t('admin:k5.guardians.evidence_label', 'Type de pièce examinée (hors du site)'), majorityOn: t('admin:k5.guardians.majority_label', 'Date des 18 ans de la personne mineure'),
    validUntil: t('admin:k5.guardians.until_label', 'Fin plus proche fixée par la décision (facultatif)') };
  const anchorOf = { id: `${ids.link}-0`, method: ids.method, reason: ids.reason, authorityKind: ids.authorityKind, exercise: ids.exercise, evidenceKind: ids.evidenceKind, majorityOn: ids.majorityOn, validUntil: ids.validUntil };

  return (
    <div className="max-w-3xl space-y-6 p-4" data-testid="admin-guardians">
      <h1 className="text-2xl font-bold">{t('admin:k5.guardians.title', 'Représentants légaux : vérification renforcée')}</h1>
      <p className="text-sm text-slate-700">{t('admin:k5.guardians.intro', 'Une personne mineure peut relier son compte à un représentant légal. Un e-mail ne prouve pas ce lien : la vérification renforcée est faite par une personne habilitée, avec une méthode prévue par la politique de la personne déléguée à la protection des données, puis enregistrée ici. Aucun nom, aucun e-mail n’est montré : seulement l’identifiant du lien et sa date.')}</p>

      {state.loading ? <p role="status">{t('admin:k5.guardians.loading', 'Chargement…')}</p> : null}
      {state.error ? (
        <div role="alert" data-testid="admin-guardians-error" className="rounded border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">
          <p>{t('admin:k5.guardians.not_loaded', 'Liste non chargée : {{why}}', { why: state.error })}</p>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => load()}>{t('admin:k5.guardians.retry', 'Réessayer')}</Button>
        </div>
      ) : null}

      {data ? (
        <>
          <section aria-labelledby={`${uid}-policy`} className={`space-y-1 rounded border p-3 text-sm ${policyPending ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-emerald-300 bg-emerald-50 text-emerald-900'}`}
            data-testid="admin-guardians-policy" data-state={policyPending ? 'POLICY_PENDING' : 'CONFIGURED'}>
            <h2 id={`${uid}-policy`} className="font-semibold">{t('admin:k5.guardians.policy_heading', 'Politique de vérification')}</h2>
            {policyPending ? (
              <p>{t('admin:k5.guardians.policy_pending', 'Pas encore fixée : la personne déléguée à la protection des données n’a choisi aucune méthode. Aucun lien ne peut être vérifié ; les liens restent enregistrés, sans effet sur les comptes.')}</p>
            ) : (
              <>
                <p>{t('admin:k5.guardians.policy_configured', 'Fixée. Méthodes autorisées :')}</p>
                <ul className="list-disc ps-5" data-testid="admin-guardians-methods">{methods.map((m) => <li key={m}>{methodLabel(t, m)}</li>)}</ul>
              </>
            )}
          </section>

          <section aria-labelledby={`${uid}-pending`} className="space-y-2">
            <h2 id={`${uid}-pending`} className="font-semibold">{t('admin:k5.guardians.pending_heading', 'Liens en attente de vérification renforcée')}</h2>
            {pending.length ? (
              <p className="text-sm" data-testid="admin-guardians-count">{t('admin:k5.guardians.pending_count', '{{n}} lien(s) en attente.', { n: pending.length })}</p>
            ) : (
              <p className="text-sm" data-testid="admin-guardians-none">{t('admin:k5.guardians.none', 'Aucun lien n’attend de vérification renforcée.')}</p>
            )}
            {pending.length && policyPending ? (
              <ul className="space-y-1 text-sm" data-testid="admin-guardians-list">
                {pending.map((p) => <li key={p.id} className="break-all">{t('admin:k5.guardians.link_item', 'Lien {{id}} — en attente depuis le {{date}}', { id: p.id, date: fmtDate(p.createdAt) })}</li>)}
              </ul>
            ) : null}
          </section>

          <div aria-live="polite" role="status" data-testid="admin-guardians-done">{done ? <p className="rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{done}</p> : null}</div>
          {problem ? <p role="alert" data-testid="admin-guardians-problem" className="rounded border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">{problem}</p> : null}

          {pending.length && !policyPending ? (
            <form noValidate onSubmit={submit} className="space-y-4" data-testid="admin-guardians-form" aria-labelledby={`${uid}-form`}>
              <h2 id={`${uid}-form`} className="font-semibold">{t('admin:k5.guardians.form_heading', 'Enregistrer une vérification renforcée')}</h2>
              {fieldErrors.length ? (
                <div ref={summaryRef} tabIndex={-1} role="alert" data-testid="admin-guardians-summary" className="rounded border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">
                  <p className="font-semibold">{t('admin:k5.guardians.summary', 'Le formulaire contient {{n}} erreur(s) :', { n: fieldErrors.length })}</p>
                  <ul className="list-disc ps-5">{fieldErrors.map(([k, msg]) => <li key={k}><a className="underline" href={`#${anchorOf[k]}`}>{labelOf[k]} : {msg}</a></li>)}</ul>
                </div>
              ) : null}

              <fieldset className="space-y-2" aria-describedby={errors.id ? errId('link') : undefined} aria-invalid={errors.id ? 'true' : undefined}>
                <legend className="text-sm font-medium">{labelOf.id} <span aria-hidden="true">*</span></legend>
                {errors.id ? <p id={errId('link')} className="text-sm text-rose-800">{errors.id}</p> : null}
                {pending.map((p, i) => (
                  <label key={p.id} htmlFor={`${ids.link}-${i}`} className="flex min-h-11 items-start gap-2 rounded border p-2 text-sm">
                    <input id={`${ids.link}-${i}`} type="radio" name={`${uid}-link`} value={p.id} checked={form.id === p.id} required
                      onChange={() => setForm((f) => ({ ...f, id: p.id }))} className="mt-1" />
                    <span className="break-all">{t('admin:k5.guardians.link_item', 'Lien {{id}} — en attente depuis le {{date}}', { id: p.id, date: fmtDate(p.createdAt) })}</span>
                  </label>
                ))}
              </fieldset>

              {selectField('authorityKind', labelOf.authorityKind, voc.authorityKinds, (k) => authorityLabel(t, k))}
              {selectField('exercise', labelOf.exercise, voc.exercises, (k) => exerciseLabel(t, k))}
              {selectField('evidenceKind', labelOf.evidenceKind, voc.evidenceKinds, (k) => evidenceLabel(t, k))}
              {dateField('majorityOn', labelOf.majorityOn, t('admin:k5.guardians.majority_hint', 'Lue sur la pièce. À cette date le lien prend fin de lui-même ; elle n’est jamais montrée dans le journal d’audit.'), true)}
              {dateField('validUntil', labelOf.validUntil, t('admin:k5.guardians.until_hint', 'Seulement si la décision prévoit une fin plus proche. Sinon : la veille des 18 ans.'), false)}

              <div className="space-y-1">
                <label htmlFor={ids.method} className="block text-sm font-medium">{labelOf.method} <span aria-hidden="true">*</span></label>
                <select id={ids.method} value={form.method} required aria-invalid={errors.method ? 'true' : undefined} aria-describedby={errors.method ? errId('method') : undefined}
                  onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))} className="min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm">
                  <option value="">{t('admin:k5.guardians.method_choose', '— Choisir —')}</option>
                  {methods.map((m) => <option key={m} value={m}>{methodLabel(t, m)}</option>)}
                </select>
                {errors.method ? <p id={errId('method')} className="text-sm text-rose-800">{errors.method}</p> : null}
              </div>

              <div className="space-y-1">
                <label htmlFor={ids.reason} className="block text-sm font-medium">{labelOf.reason} <span aria-hidden="true">*</span></label>
                <p id={`${uid}-reason-hint`} className="text-sm text-slate-700">{t('admin:k5.guardians.reason_hint', 'De {{min}} à {{max}} caractères, sans donnée d’identité (pas de numéro de pièce). Le motif est conservé dans le journal d’audit.', { min: REASON_MIN, max: REASON_MAX })}</p>
                <textarea id={ids.reason} value={form.reason} required rows={4} maxLength={REASON_MAX + 50} aria-invalid={errors.reason ? 'true' : undefined}
                  aria-describedby={`${uid}-reason-hint ${uid}-reason-count${errors.reason ? ` ${errId('reason')}` : ''}`}
                  onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} className="w-full rounded-md border border-slate-300 p-3 text-sm" />
                <p id={`${uid}-reason-count`} className="text-sm text-slate-700">{t('admin:k5.guardians.reason_count', '{{n}} / {{max}} caractères', { n: form.reason.trim().length, max: REASON_MAX })}</p>
                {errors.reason ? <p id={errId('reason')} className="text-sm text-rose-800">{errors.reason}</p> : null}
              </div>

              <Button type="submit" disabled={busy} data-testid="admin-guardians-submit">{busy ? t('admin:k5.guardians.saving', 'Enregistrement…') : t('admin:k5.guardians.submit', 'Enregistrer la vérification')}</Button>
            </form>
          ) : null}

          <section aria-labelledby={`${uid}-review`} className="space-y-2" data-testid="admin-guardians-review">
            <h2 id={`${uid}-review`} className="font-semibold">{t('admin:k5.guardians.review_heading', 'Liens contestés ou en conflit')}</h2>
            <p className="text-sm text-slate-700">{t('admin:k5.guardians.review_intro', 'Ces liens n’ont aucun effet tant qu’une personne habilitée ne les a pas examinés. Le site ne choisit jamais entre deux titulaires de l’autorité parentale.')}</p>
            {toReview.length ? (
              <form noValidate onSubmit={submitReview} className="space-y-3" data-testid="admin-guardians-review-form">
                <fieldset className="space-y-2" aria-invalid={reviewErrors.id ? 'true' : undefined}>
                  <legend className="text-sm font-medium">{labelOf.id}</legend>
                  {toReview.map((p, i) => (
                    <label key={p.id} htmlFor={`${uid}-rv-${i}`} className="flex min-h-11 items-start gap-2 rounded border p-2 text-sm">
                      <input id={`${uid}-rv-${i}`} type="radio" name={`${uid}-rv`} checked={review.id === p.id} onChange={() => setReview((f) => ({ ...f, id: p.id }))} className="mt-1" />
                      <span className="break-all">{t('admin:k5.guardians.review_item', 'Lien {{id}} ({{ref}}) — {{codes}}', { id: p.id, ref: p.reference, codes: (p.holds || []).map((c) => holdLabel(t, c)).join(', ') || holdLabel(t, 'CONTESTED') })}</span>
                    </label>
                  ))}
                  {reviewErrors.id ? <p className="text-sm text-rose-800">{reviewErrors.id}</p> : null}
                </fieldset>
                <div className="space-y-1">
                  <label htmlFor={`${uid}-rv-action`} className="block text-sm font-medium">{t('admin:k5.guardians.review_action', 'Décision')}</label>
                  <select id={`${uid}-rv-action`} value={review.action} onChange={(e) => setReview((f) => ({ ...f, action: e.target.value }))} aria-invalid={reviewErrors.action ? 'true' : undefined}
                    className="min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm">
                    <option value="">{t('admin:k5.guardians.method_choose', '— Choisir —')}</option>
                    <option value="reinstate">{t('admin:k5.guardians.review.reinstate', 'Maintenir le lien (examen favorable)')}</option>
                    <option value="refuse">{t('admin:k5.guardians.review.refuse', 'Refuser le lien')}</option>
                    <option value="end">{t('admin:k5.guardians.review.end', 'Mettre fin au lien')}</option>
                  </select>
                  {reviewErrors.action ? <p className="text-sm text-rose-800">{reviewErrors.action}</p> : null}
                </div>
                {review.action === 'end' ? (
                  <div className="space-y-1">
                    <label htmlFor={`${uid}-rv-end`} className="block text-sm font-medium">{t('admin:k5.guardians.end_label', 'Motif de fin')}</label>
                    <select id={`${uid}-rv-end`} value={review.endReason} onChange={(e) => setReview((f) => ({ ...f, endReason: e.target.value }))} className="min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm">
                      <option value="">{t('admin:k5.guardians.method_choose', '— Choisir —')}</option>
                      {voc.endReasons.map((k) => <option key={k} value={k}>{endLabel(t, k)}</option>)}
                    </select>
                    {reviewErrors.endReason ? <p className="text-sm text-rose-800">{reviewErrors.endReason}</p> : null}
                  </div>
                ) : null}
                <div className="space-y-1">
                  <label htmlFor={`${uid}-rv-note`} className="block text-sm font-medium">{t('admin:k5.guardians.review_note', 'Note : ce qui a été examiné ou reçu')}</label>
                  <textarea id={`${uid}-rv-note`} rows={3} value={review.reason} maxLength={REASON_MAX + 50} onChange={(e) => setReview((f) => ({ ...f, reason: e.target.value }))}
                    aria-invalid={reviewErrors.reason ? 'true' : undefined} className="w-full rounded-md border border-slate-300 p-3 text-sm" />
                  {reviewErrors.reason ? <p className="text-sm text-rose-800">{reviewErrors.reason}</p> : null}
                </div>
                <Button type="submit" disabled={busy} data-testid="admin-guardians-review-submit">{t('admin:k5.guardians.review_submit', 'Enregistrer la décision')}</Button>
              </form>
            ) : <p className="text-sm" data-testid="admin-guardians-review-none">{t('admin:k5.guardians.review_none', 'Aucun lien contesté ou en conflit.')}</p>}
          </section>
        </>
      ) : null}
    </div>
  );
}
