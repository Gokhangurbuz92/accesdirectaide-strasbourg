// @ts-nocheck
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import SEO from '@/components/SEO';
import { csrfFetch } from '@/lib/csrf';
import { Button } from '@/components/ui/button';
import OperatorAvailabilityNotice from '@/components/support/OperatorAvailabilityNotice';
import ComplaintRecourse from '@/components/support/ComplaintRecourse';
import { formatDueDate } from '@/components/support/dueDate';
import { ErrorSummary, FieldError } from '@/components/forms/FieldErrors';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { chooseMessage, fieldA11y, minLengthMessage, requiredMessage } from '@/lib/fieldErrors';

import { formatDate, useT } from '@/i18n';
// the category values sent to the server; their labels are in the interface language (R40, namespace `contact`)
const CATS = ['ACCOUNT', 'BOOKING', 'CONTENT', 'PRIVACY', 'ACCESSIBILITY', 'OTHER'];

/** PKG-5 / A19 — public help request (/demande-aide). Stored for the ADA support team; no account needed; never asks for documents or dossier content.
 * R12 S2 (support AIPD risk S2): the operator's absence or backlog is said before the form (GET /api/support), the acknowledgement of a personal-data
 * request carries its legal due date (no other category is promised a delay), and the complaint route says plainly that no independent person exists
 * inside ADA (approved text p36_operator_v20) with the CNIL route — and, for accessibility, the Défenseur des droits route.
 * R12.2 D4-§24-01: when the server finds an open request of the same signed-in account on the same subject, nothing is created and that request is shown
 * (reference, date), with « C’est une autre demande » to send it anyway (linked to the earlier one for support staff). `?from=pro` (the ADA Pro « Contacter
 * le support » links) sends the professional session too, so a professional's own requests are recognised; nothing else of the session is used. */
export default function DemandeAide() {
  const { t } = useT('contact');
  const CAT_LABELS = {
    ACCOUNT: t('contact:request.cat_account', 'Mon compte'), BOOKING: t('contact:request.cat_booking', 'Un rendez-vous'),
    CONTENT: t('contact:request.cat_content', 'Une information du site'), PRIVACY: t('contact:request.cat_privacy', 'Mes données personnelles'),
    ACCESSIBILITY: t('contact:request.cat_accessibility', 'L’accessibilité du site'), OTHER: t('contact:request.cat_other', 'Autre chose'),
  };
  // A-16: `?cat=ACCOUNT` (the « I no longer have access to my e-mail » links of the sign-in pages) opens the form on that category, with how assisted recovery works
  const [params] = useSearchParams();
  const asked = String(params.get('cat') || '').toUpperCase();
  const fromRecovery = asked === 'ACCOUNT';
  const [cat, setCat] = useState(CATS.includes(asked) ? asked : ''); const [message, setMessage] = useState(''); const [contact, setContact] = useState(''); const [website, setWebsite] = useState('');
  const [done, setDone] = useState(null); const [problem, setProblem] = useState(''); const [busy, setBusy] = useState(false);
  const [availability, setAvailability] = useState(null);
  const [duplicate, setDuplicate] = useState(null);
  const fromPro = params.get('from') === 'pro';
  // R13 sweep (RGAA 11.10 / 11.11): the « Envoyer » button was disabled until the form was valid, with no message — the errors are now said, tied to
  // their field, in the shared error summary (as every other form of the site)
  const formErr = useFormErrors();
  const catLabel = t('contact:request.c_est_a_propos_de', "C’est à propos de"); const msgLabel = t('contact:request.votre_message', "Votre message");
  useEffect(() => {
    let alive = true;
    fetch('/api/support', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (alive && d?.availability) setAvailability(d.availability); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  const submit = async (e, confirmNew = false) => {
    e?.preventDefault?.(); setProblem('');
    const errs = {};
    if (!cat) errs['sup-cat'] = chooseMessage(t, catLabel);
    if (!message.trim()) errs['sup-msg'] = requiredMessage(t, msgLabel); else if (message.trim().length < 10) errs['sup-msg'] = minLengthMessage(t, msgLabel, 10);
    if (!formErr.check(errs)) return;
    setBusy(true);
    try {
      let proToken = null;
      try { proToken = fromPro ? localStorage.getItem('pro_token') : null; } catch { proToken = null; }
      const headers = { 'Content-Type': 'application/json', ...(proToken ? { Authorization: `Bearer ${proToken}` } : {}) };
      const r = await csrfFetch('/api/support', { method: 'POST', headers, body: JSON.stringify({ category: cat, message, contact, website, ...(confirmNew ? { confirmNew: true } : {}) }) });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) { setProblem(body.message || t('contact:request.envoi_impossible_pour_le_moment', "Envoi impossible pour le moment. Réessayez plus tard.")); return; }
      if (body.duplicate && body.existing) { setDuplicate(body.existing); return; }
      setDuplicate(null); setDone(body);
    } catch { setProblem(t('contact:request.envoi_impossible_pour_le_moment', "Envoi impossible pour le moment. Réessayez plus tard.")); } finally { setBusy(false); }
  };
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <SEO title={t('contact:request.demander_de_l_aide', "Demander de l’aide")} description={t('contact:request.meta_description', 'Écrire à Accès Direct Aide')} path="/demande-aide" />
      <h1 className="text-2xl font-bold">{t('contact:request.demander_de_l_aide', "Demander de l’aide")}</h1>
      <p>{t('contact:request.l_equipe_d_acces_direct', "Votre message est lu par une personne d’Accès Direct Aide. N’écrivez pas d’informations médicales et n’envoyez pas de documents : nous n’en avons pas besoin pour vous répondre.")}</p>
      {done ? (
        <div role="status" className="rounded border border-green-300 bg-green-50 p-3" data-testid="support-done">
          <p>{done.reference ? t('contact:request.saved_with_reference', 'Votre demande est enregistrée (référence {{reference}}).', { reference: done.reference }) : t('contact:request.saved', 'Votre demande est enregistrée.')}</p>
          {done.duplicateOf ? <p data-testid="support-done-linked">{t('contact:request.linked_to', 'Elle est reliée à votre demande {{reference}}, pour que l’équipe voie les deux.', { reference: done.duplicateOf })}</p> : null}
          {done.privacy ? <p>{t('contact:request.elle_est_transmise_a_la', "Elle est transmise à la personne chargée de la protection des données.")}</p> : null}
          {done.privacy && done.dueAt ? <p data-testid="support-done-due">{t('contact:request.due_privacy', 'Comme elle concerne vos données personnelles, nous devons vous répondre au plus tard le {{date}} (délai légal d’un mois).', { date: formatDueDate(done.dueAt) })}</p> : null}
          <p>{t('contact:request.nous_repondons_seulement_si_vous', "Nous répondons seulement si vous avez laissé un moyen de vous joindre.")}</p>
        </div>
      ) : (
        <>
        <OperatorAvailabilityNotice availability={availability} testid="support-availability" />
        {duplicate ? (
          <div role="status" className="space-y-2 rounded border border-ada-line bg-ada-info-soft p-3 text-ada-ink" data-testid="support-duplicate">
            <p className="font-semibold">{t('contact:request.duplicate_title', 'Vous avez déjà une demande ouverte sur ce sujet.')}</p>
            <p>{t('contact:request.duplicate_text', 'Référence {{reference}}, envoyée le {{date}}. Elle est toujours en cours : nous y répondrons. Inutile d’en envoyer une autre.', { reference: duplicate.reference, date: formatDate(duplicate.createdAt) })}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={(e) => submit(e, true)} data-testid="support-duplicate-send">{t('contact:request.duplicate_send', 'C’est une autre demande : l’envoyer')}</Button>
              <Button type="button" variant="ghost" onClick={() => setDuplicate(null)}>{t('contact:request.duplicate_edit', 'Modifier mon message')}</Button>
            </div>
          </div>
        ) : null}
        <form onSubmit={submit} className="space-y-3" noValidate>
          {fromRecovery && cat === 'ACCOUNT' ? (
            <p data-testid="support-recovery-help" className="rounded border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
              {t('contact:request.recovery_help', 'Vous n’avez plus accès à l’adresse e-mail de votre compte ? Dites-le ci-dessous et laissez un moyen de vous joindre (une nouvelle adresse e-mail ou un téléphone). Nous vérifierons avec vous que le compte est bien le vôtre avant tout changement. Nous ne vous demanderons jamais votre mot de passe.')}
            </p>
          ) : null}
          {problem ? <p role="alert" data-testid="support-problem" className="text-red-800">{problem}</p> : null}
          <ErrorSummary ref={formErr.summaryRef} errors={formErr.errors} order={['sup-cat', 'sup-msg']} testid="support-errors" />
          <div className="space-y-1">
            <label htmlFor="sup-cat" className="block font-medium">{catLabel}</label>
            <select id="sup-cat" required className="w-full rounded border p-2" value={cat} {...fieldA11y('sup-cat', formErr.errors)} onChange={(e) => { setCat(e.target.value); formErr.clear('sup-cat'); }}>
              <option value="">{t('contact:request.choisir', "Choisir")}</option>{CATS.map((v) => <option key={v} value={v}>{CAT_LABELS[v]}</option>)}
            </select>
            <FieldError field="sup-cat" errors={formErr.errors} />
          </div>
          <div className="space-y-1">
            <label htmlFor="sup-msg" className="block font-medium">{msgLabel}</label>
            <textarea id="sup-msg" required rows={6} maxLength={4000} className="w-full rounded border p-2" value={message} {...fieldA11y('sup-msg', formErr.errors, 'sup-msg-help')} onChange={(e) => { setMessage(e.target.value); formErr.clear('sup-msg'); }} />
            <FieldError field="sup-msg" errors={formErr.errors} />
            <p id="sup-msg-help" className="text-sm text-slate-700">{t('contact:request.entre_10_et_4000_caracteres', "Entre 10 et 4000 caractères.")}</p>
          </div>
          <div className="space-y-1">
            <label htmlFor="sup-contact" className="block font-medium">{t('contact:request.comment_vous_repondre_facultatif', "Comment vous répondre (facultatif)")}</label>
            <input id="sup-contact" className="w-full rounded border p-2" value={contact} onChange={(e) => setContact(e.target.value)} placeholder={t('contact:request.adresse_e_mail_ou_telephone', "adresse e-mail ou téléphone")} />
          </div>
          <div aria-hidden="true" className="hidden"><label htmlFor="sup-website">{t('contact:request.ne_pas_remplir', "Ne pas remplir")}</label><input id="sup-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></div>
          <Button type="submit" disabled={busy}>{t('contact:request.envoyer', "Envoyer")}</Button>
        </form>
        </>
      )}
      {done?.absence ? <OperatorAvailabilityNotice availability={{ ...(availability || {}), absence: done.absence, dueBeforeReturn: done.dueBeforeReturn, dueAt: done.dueAt || availability?.dueAt }} testid="support-done-availability" /> : null}
      <ComplaintRecourse accessibility={cat === 'ACCESSIBILITY'} />
    </div>
  );
}
