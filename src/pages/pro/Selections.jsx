// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import SEO from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { ITEM_KINDS, SENSITIVE_NEED_CODES } from '@/config/orientationNeeds';
import { useOrientationLabels } from '@/lib/orientationNeedsI18n';
import { formatDate, useT } from '@/i18n';
import RecordText from '@/components/i18n/RecordText';
import LegalBasisDeclaration from '@/components/pro/LegalBasisDeclaration';
import { isLegalBasisRefusal } from '@/config/legalBasis';
import { personReference } from '@/lib/personReference';

const day = (d, t) => (d ? formatDate(new Date(d), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: undefined }) : t('pro:selections.unknown_date', 'date inconnue'));
const API = '/api/pro/selections';
const host = (u) => { try { return new URL(u).hostname; } catch { return u; } };
/** same wording as the text the person receives (api/_services/orientation-basket.js personWhy): catalogue facts only, never the working label or reasons */
const personWhy = (i, needCodes, t, needLabel) => { const m = (i.needs || []).filter((n) => needCodes.includes(n)); return m.length ? t('pro:selections.why_need', 'En lien avec votre besoin {{needs}}.', { needs: m.map((n) => `« ${needLabel(n)} »`).join(t('pro:selections.why_and', ' et ')) }) : t('pro:selections.why_default', 'Proposé par la personne qui vous accompagne.'); };

/** the server's refusal in the interface language when it has a dedicated code (R12 P8-SEL), else the server's French message */
function useProblemText() {
  const { t } = useT('pro');
  return (e, fallback) => {
    const code = e?.payload?.error;
    const known = {
      SENSITIVE_REQUIRES_PROTECTED: t('pro:selections.err_sensitive', 'Cette sélection n’est pas protégée : elle ne peut pas contenir de besoin, de fiche ou de combinaison d’informations qui révèle une situation de santé, de handicap, d’autonomie ou de droit au séjour, ou une autre situation sensible (violences subies, justice pénale, mesure de protection, protection de l’enfance, vie sexuelle, addiction, discrimination). Utilisez une sélection protégée.'),
      PROTECTED_PATH_UNAVAILABLE: t('pro:selections.err_protected_unavailable', 'Les sélections protégées ne sont pas disponibles sur ce service pour le moment : rien n’a été lu ni enregistré.'),
      ALREADY_SHARED: t('pro:selections.err_already_shared', 'Ce récapitulatif a déjà été transmis et la sélection n’a pas changé depuis : rien n’a été envoyé une seconde fois.'),
      SHARE_AT_HDS: t('pro:selections.err_share_hds', 'La transmission depuis les sélections n’est pas disponible lorsque les notes sont conservées chez l’hébergeur certifié pour les données de santé. Imprimez le récapitulatif ou rédigez la note depuis le dossier.'),
      FREE_TEXT_REQUIRES_PROTECTED: t('pro:selections.err_free_text', 'Dans une sélection non protégée, choisissez un motif dans la liste.'),
      LABEL_IDENTIFYING: t('pro:selections.err_label_identifying', 'Le nom de la sélection ne doit contenir ni adresse e-mail, ni numéro de téléphone, ni numéro de dossier.'),
      LABEL_PERSON: t('pro:selections.err_label_person', 'Le nom de la sélection semble désigner une personne (civilité, prénom, nom, initiale ou lien familial). Dans une sélection non protégée, donnez un nom générique qui décrit le besoin, par exemple « Premier entretien logement » ou « Budget et dettes — mars ».'),
      LEGAL_BASIS_NOT_RECORDED: t('pro:selections.err_legal_basis', 'Les sélections restent inutilisables tant que votre structure n’a pas déclaré la base juridique de ce traitement (section « Base juridique de la structure »).'),
      LEGAL_BASIS_TERMS_NOT_ACCEPTED: t('pro:selections.err_legal_basis_terms', 'Les sélections restent inutilisables tant que votre structure n’a pas accepté la version en vigueur des conditions pour les structures et de l’annexe 2E (section « Base juridique de la structure »).'),
      LEGAL_BASIS_ART9_NOT_RECORDED: t('pro:selections.err_legal_basis_art9', 'Les sélections protégées demandent d’abord que votre structure déclare la condition de l’article 9 du RGPD qui s’applique à son activité (section « Base juridique de la structure »).'),
    };
    return known[code] || e?.payload?.message || fallback;
  };
}

/**
 * R18 (R31) — Sélections d'orientation (/pro/selections, /pro/selections/:id): a professional gathers VERIFIED aides, démarches and lieux around a person's
 * needs, sees why each one is suggested with its official source, marks the follow-up, prints the summary, and — only through a case the person shared with
 * the organization — sends it to the person's space. Every rule is enforced by /api/pro/selections; this screen shows what the server returns.
 * R12 P8-SEL (owner decision 02/12/2026): a mode chosen at creation (collection / ordinary / protected), the approved warning and its plain-language version
 * next to the label and reason fields of an unprotected selection, structured reasons outside the protected mode, a page title that never carries the
 * label, and a catalogue search sent by POST (keywords never in the address).
 */
export default function ProSelections() {
  const { id } = useParams();
  return id ? <SelectionDetail id={id} /> : <SelectionList />;
}

function Notice() {
  const { t } = useT('pro');
  return (
    <p className="rounded-md border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950" data-testid="selection-notice">
      {t('pro:selections.notice', 'Une sélection aide à préparer une orientation : elle ne dit pas si une personne a droit à une aide, seul l’organisme concerné le décide.')}
      {' '}{t('pro:selections.notice_no_name', 'N’écrivez ni nom ni information permettant de reconnaître la personne dans le nom de la sélection.')}
    </p>
  );
}

/** Owner decision 02/12/2026, Decision 4 — the approved warning (verbatim) and its plain-language (FALC) version, shown for RESOURCE and INDIVIDUAL modes */
export function UnprotectedWarning({ id }) {
  const { t } = useT('pro');
  return (
    <div id={id} className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" data-testid="selection-unprotected-warning">
      <p>{t('pro:selections.unprotected_warning', 'Dans une sélection non protégée, n’indiquez aucune information permettant d’identifier une personne : nom, coordonnées, numéro de dossier, situation médicale, handicap ou autre information confidentielle. Utilisez uniquement des références et des informations compatibles avec ce mode. Pour une situation individuelle nécessitant des données protégées, utilisez le parcours sécurisé prévu à cet effet.')}</p>
      <p className="font-medium">{t('pro:selections.unprotected_warning_falc', 'Pas de nom. Pas de santé. Pas de handicap. Pour ces informations, utilisez une sélection protégée.')}</p>
    </div>
  );
}

function NeedPicker({ value, onChange, idPrefix, mode }) {
  const { t } = useT('pro');
  const { needs: ORIENTATION_NEEDS } = useOrientationLabels();
  const blocked = (code) => mode === 'INDIVIDUAL' && SENSITIVE_NEED_CODES.includes(code) && !value.includes(code);
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-slate-900">{mode === 'RESOURCE' ? t('pro:selections.themes_legend', 'Thèmes de la collection') : t('pro:selections.needs_legend', 'Besoins de la personne')}</legend>
      {mode === 'INDIVIDUAL' ? <p className="text-xs text-slate-700">{t('pro:selections.needs_sensitive_hint', 'Santé, handicap, autonomie et droit au séjour : uniquement dans une sélection protégée.')}</p> : null}
      <div className="grid gap-1 sm:grid-cols-2">
        {ORIENTATION_NEEDS.map((n) => (
          <label key={n.code} className="flex min-h-11 items-center gap-2 text-sm" htmlFor={`${idPrefix}-${n.code}`}>
            <input id={`${idPrefix}-${n.code}`} type="checkbox" className="h-5 w-5" checked={value.includes(n.code)} disabled={blocked(n.code)}
              onChange={(e) => onChange(e.target.checked ? [...value, n.code] : value.filter((c) => c !== n.code))} />
            {n.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ModePicker({ value, onChange }) {
  const { t } = useT('pro');
  const { modes } = useOrientationLabels();
  const help = {
    RESOURCE: t('pro:selections.mode_resource_help', 'Une liste de fiches sur un thème, pour toute l’équipe. Aucune personne, aucun dossier.'),
    INDIVIDUAL: t('pro:selections.mode_individual_help', 'Pour préparer une orientation simple. Pas de santé, pas de handicap, pas de nom.'),
    PROTECTED: t('pro:selections.mode_protected_help', 'Pour une situation de santé, de handicap, ou liée à un dossier suivi. Les notes sont protégées.'),
  };
  return (
    <fieldset className="space-y-2" data-testid="selection-mode">
      <legend className="text-sm font-medium text-slate-900">{t('pro:selections.mode_legend', 'Type de sélection (ne peut plus être changé ensuite)')}</legend>
      {Object.keys(modes).map((m) => (
        <label key={m} className="flex min-h-11 items-start gap-2 text-sm" htmlFor={`sel-mode-${m}`}>
          <input id={`sel-mode-${m}`} type="radio" name="sel-mode" className="mt-1 h-5 w-5" value={m} checked={value === m} onChange={() => onChange(m)} />
          <span><strong>{modes[m]}</strong><br /><span className="text-slate-700">{help[m]}</span></span>
        </label>
      ))}
    </fieldset>
  );
}

function SelectionList() {
  const { t } = useT('pro');
  const navigate = useNavigate();
  const problemText = useProblemText();
  const { modes } = useOrientationLabels();
  const [state, setState] = useState({ loading: true, error: '', baskets: [] });
  const [legalBasisOpen, setLegalBasisOpen] = useState(false);
  const [archived, setArchived] = useState(false);
  const [form, setForm] = useState({ mode: 'INDIVIDUAL', label: '', needCodes: [] });
  const [problem, setProblem] = useState('');
  const load = useCallback(async () => {
    try { const out = await proRdvRequest(API, { query: { status: archived ? 'ARCHIVED' : 'ACTIVE' } }); setState({ loading: false, error: '', baskets: out.baskets || [] }); }
    catch (e) { setLegalBasisOpen(isLegalBasisRefusal(e)); setState({ loading: false, error: problemText(e, t('pro:selections.load_list_error', 'Impossible de charger les sélections.')), baskets: [] }); }
  }, [archived]);   // eslint-disable-line react-hooks/exhaustive-deps -- t only changes the message language
  useEffect(() => { load(); }, [load]);
  const create = async (e) => {
    e.preventDefault(); setProblem('');
    // R12 SEL2: an early hint only — the server refuses the same working name (LABEL_PERSON) whatever the client does
    if (form.mode !== 'PROTECTED' && personReference(form.label)) { setProblem(problemText({ payload: { error: 'LABEL_PERSON' } }, '')); return; }
    try { const out = await proRdvRequest(API, { method: 'POST', body: { action: 'create', ...form } }); navigate(`/pro/selections/${out.basket.id}`); }
    catch (err) { if (isLegalBasisRefusal(err)) setLegalBasisOpen(true); setProblem(problemText(err, t('pro:selections.create_error', 'Création impossible.'))); }
  };
  const setMode = (mode) => setForm((f) => ({ ...f, mode, needCodes: mode === 'INDIVIDUAL' ? f.needCodes.filter((c) => !SENSITIVE_NEED_CODES.includes(c)) : f.needCodes }));
  const unprotected = form.mode !== 'PROTECTED';
  return (
    <div className="space-y-4" data-testid="pro-selections">
      <SEO title={t('pro:selections.title', 'Sélections d’orientation')} noindex />
      <h1 className="text-xl font-bold text-slate-900">{t('pro:selections.title', 'Sélections d’orientation')}</h1>
      <Notice />
      <LegalBasisDeclaration capability="pro.orientation_selections" open={legalBasisOpen} onSaved={() => { setLegalBasisOpen(false); load(); }} />
      <form onSubmit={create} className="space-y-3 rounded-md border border-slate-200 bg-white p-4" data-testid="selection-create">
        <h2 className="font-semibold text-slate-900">{t('pro:selections.new', 'Nouvelle sélection')}</h2>
        <ModePicker value={form.mode} onChange={setMode} />
        <label className="block space-y-1 text-sm" htmlFor="sel-label">
          <span>{form.mode === 'RESOURCE' ? t('pro:selections.label_field_resource', 'Nom de la collection (par exemple « Hébergement d’urgence à Strasbourg »)') : t('pro:selections.label_field_generic', 'Nom de la sélection (générique, par exemple « Premier entretien logement »)')}</span>
          <input id="sel-label" className="min-h-11 w-full rounded-md border border-slate-300 px-3" maxLength={80} required value={form.label}
            aria-describedby={unprotected ? 'sel-label-warning' : undefined} onChange={(e) => setForm({ ...form, label: e.target.value })} />
        </label>
        {unprotected ? <UnprotectedWarning id="sel-label-warning" /> : null}
        <NeedPicker idPrefix="new-need" mode={form.mode} value={form.needCodes} onChange={(needCodes) => setForm({ ...form, needCodes })} />
        {problem ? <p role="alert" className="text-sm text-red-800">{problem}</p> : null}
        <Button type="submit">{t('pro:selections.create', 'Créer la sélection')}</Button>
      </form>
      <div className="flex flex-wrap gap-2" role="tablist">
        <Button type="button" role="tab" aria-selected={!archived} variant={archived ? 'outline' : 'default'} onClick={() => setArchived(false)}>{t('pro:selections.tab_active', 'En cours')}</Button>
        <Button type="button" role="tab" aria-selected={archived} variant={archived ? 'default' : 'outline'} onClick={() => setArchived(true)}>{t('pro:selections.tab_archived', 'Archivées')}</Button>
      </div>
      {state.error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-red-900">{state.error}</p> : null}
      {state.loading ? <p role="status">{t('pro:selections.loading', 'Chargement…')}</p> : state.baskets.length ? (
        <ul className="space-y-2">
          {state.baskets.map((b) => (
            <li key={b.id} data-testid="selection-item" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white p-3 text-sm">
              <span><strong>{b.locked ? t('pro:selections.locked_protected', 'Sélection protégée (fermée tant que la condition de l’article 9 n’est pas déclarée)') : b.label}</strong> — {modes[b.mode] || b.mode} — {t('pro:selections.item_count', { count: b.itemCount, defaultValue_one: '{{count}} élément(s)', defaultValue_other: '{{count}} élément(s)' })}{b.caseId ? t('pro:selections.linked_case', ' — reliée à un dossier suivi') : ''}{b.sharedAt ? t('pro:selections.shared_on', ' — transmise le {{date}}', { date: day(b.sharedAt, t) }) : ''}{b.mine ? '' : t('pro:selections.team_member', ' — sélection d’un membre de l’équipe')}</span>
              <Button asChild size="sm" variant="outline"><Link to={`/pro/selections/${encodeURIComponent(b.id)}`}>{t('pro:selections.open', 'Ouvrir')}</Link></Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-slate-700" data-testid="selections-empty">{archived ? t('pro:selections.empty_archived', 'Aucune sélection archivée.') : t('pro:selections.empty_active', 'Aucune sélection en cours. Créez-en une pour commencer.')}</p>}
    </div>
  );
}

/** the reason of a new item: a structured choice (every mode) and, in a protected selection only, a short free text */
function ReasonFields({ idKey, mode, value, onChange }) {
  const { t } = useT('pro');
  const { reasons } = useOrientationLabels();
  const unprotected = mode !== 'PROTECTED';
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="flex flex-col gap-1" htmlFor={`why-code-${idKey}`}><span>{t('pro:selections.reason_code_field', 'Motif')}</span>
        <select id={`why-code-${idKey}`} className="min-h-11 rounded-md border border-slate-300 px-2" value={value.reasonCode || ''} onChange={(e) => onChange({ ...value, reasonCode: e.target.value })}
          aria-describedby={unprotected ? `why-warning-${idKey}` : undefined}>
          <option value="">{t('pro:selections.reason_none', 'Sans motif')}</option>
          {Object.entries(reasons).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select></label>
      {mode === 'PROTECTED' ? (
        <label className="flex flex-col gap-1" htmlFor={`why-${idKey}`}><span>{t('pro:selections.reason_field_protected', 'Précision (facultative, protégée ; reste dans votre espace)')}</span>
          <input id={`why-${idKey}`} className="min-h-11 rounded-md border border-slate-300 px-3" maxLength={280} value={value.reason || ''} onChange={(e) => onChange({ ...value, reason: e.target.value })} /></label>
      ) : null}
    </div>
  );
}

function SelectionDetail({ id }) {
  const { t } = useT('pro');
  const navigate = useNavigate();
  const problemText = useProblemText();
  const { needLabel, followUps: FOLLOW_UPS, itemKinds, modes, reasons: REASONS } = useOrientationLabels();
  const [basket, setBasket] = useState(null); const [error, setError] = useState('');
  const [message, setMessage] = useState(''); const [problem, setProblem] = useState(''); const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState({ q: '', kinds: Object.keys(ITEM_KINDS), results: null });
  const [reasons, setReasons] = useState({});
  const [cases, setCases] = useState([]);
  const load = useCallback(async () => {
    try { const out = await proRdvRequest(API, { query: { id } }); setBasket(out.basket); setError(''); }
    catch (e) { setError(e?.status === 404 ? t('pro:selections.not_found', 'Cette sélection n’existe pas ou ne vous est pas ouverte.') : problemText(e, t('pro:selections.load_error', 'Impossible de charger la sélection.'))); }
  }, [id]);   // eslint-disable-line react-hooks/exhaustive-deps -- t only changes the message language
  useEffect(() => { load(); }, [load]);
  const protectedMode = basket?.mode === 'PROTECTED';
  // only a protected selection can be linked to a followed case: the case list is read for it only
  useEffect(() => { if (!protectedMode) return; proRdvRequest('/api/pro/cases', { query: { scope: 'mine' } }).then((out) => setCases(out.cases || [])).catch(() => setCases([])); }, [protectedMode]);
  const run = async (body, ok) => {
    setBusy(true); setMessage(''); setProblem('');
    try { const out = await proRdvRequest(API, { method: 'POST', body: { id, ...body } }); if (out.basket) setBasket(out.basket); setMessage(ok); return out; }
    catch (e) { setProblem(problemText(e, t('pro:selections.action_error', 'Action impossible.'))); if (e?.status === 409) await load(); return null; }
    finally { setBusy(false); }
  };
  // R12 P8-SEL: the keywords travel in the POST body, never in the address (access logs, history, referrers)
  const find = async (e) => {
    e.preventDefault(); setProblem('');
    try { const out = await proRdvRequest(API, { method: 'POST', body: { action: 'search', q: search.q, kinds: search.kinds, needCodes: basket?.needCodes || [] } }); setSearch((s) => ({ ...s, results: out.results || [] })); }
    catch (err) { setProblem(problemText(err, t('pro:selections.search_error', 'Recherche impossible.'))); }
  };
  const remove = async () => {
    if (typeof window !== 'undefined' && !window.confirm(t('pro:selections.delete_confirm', 'Supprimer définitivement cette sélection ?'))) return;
    if (await run({ action: 'delete' }, t('pro:selections.deleted', 'Sélection supprimée.'))) navigate('/pro/selections');
  };
  // R41 (DTA-B69): an unknown or closed selection, or an outage, is still a real page — its level-1 heading, what happened and the way back to the list
  // (it used to be a lone alert, or « Chargement… », with no heading)
  if (error || !basket) {
    return (
      <div className="space-y-4" data-testid="pro-selection-detail-state">
        <p><Link to="/pro/selections" className="text-sm text-sky-800 underline">{t('pro:selections.back', '← Toutes les sélections')}</Link></p>
        <h1 className="text-xl font-bold text-slate-900">{t('pro:selections.title', 'Sélections d’orientation')}</h1>
        {error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-red-900">{error}</p> : <p role="status">{t('pro:selections.loading', 'Chargement…')}</p>}
      </div>
    );
  }
  const mode = basket.mode || 'INDIVIDUAL';
  const unprotected = mode !== 'PROTECTED';
  const inBasket = new Set(basket.items.map((i) => `${i.kind}:${i.refId}`));
  const shown = basket.items.filter((i) => i.stillPublic && i.followUp !== 'SANS_SUITE');
  return (
    <div className="space-y-5" data-testid="pro-selection-detail">
      {/* R12 P8-SEL: the page title (tab, history, bookmarks, og:title) never carries the working label */}
      <SEO title={t('pro:selections.detail_title_generic', 'Sélection d’orientation')} noindex />
      <div className="print:hidden space-y-4">
        <p><Link to="/pro/selections" className="text-sm text-sky-800 underline">{t('pro:selections.back', '← Toutes les sélections')}</Link></p>
        <h1 className="text-xl font-bold text-slate-900">{basket.label}</h1>
        <p className="text-sm text-slate-700" data-testid="selection-mode-badge">{modes[mode] || mode}</p>
        <Notice />
        {unprotected ? <UnprotectedWarning id="sel-detail-warning" /> : null}
        <div role="status" aria-live="polite" data-testid="selection-status">{message}</div>
        {problem ? <p role="alert" className="text-sm text-red-800" data-testid="selection-problem">{problem}</p> : null}

        <section className="space-y-3 rounded-md border border-slate-200 bg-white p-4" aria-labelledby="sel-needs">
          <h2 id="sel-needs" className="font-semibold text-slate-900">{mode === 'RESOURCE' ? t('pro:selections.themes', 'Thèmes') : t('pro:selections.needs', 'Besoins')}</h2>
          <NeedPicker idPrefix="need" mode={mode} value={basket.needCodes} onChange={(needCodes) => run({ action: 'update', needCodes }, t('pro:selections.needs_updated', 'Besoins mis à jour.'))} />
        </section>

        <section className="space-y-3 rounded-md border border-slate-200 bg-white p-4" aria-labelledby="sel-search">
          <h2 id="sel-search" className="font-semibold text-slate-900">{t('pro:selections.search_title', 'Chercher une aide, une démarche ou un lieu vérifié')}</h2>
          <form onSubmit={find} className="flex flex-wrap items-end gap-2" role="search">
            <label className="flex flex-col gap-1 text-sm" htmlFor="sel-q"><span>{t('pro:selections.keywords', 'Mots-clés')}</span>
              <input id="sel-q" type="search" className="min-h-11 rounded-md border border-slate-300 px-3" value={search.q} onChange={(e) => setSearch({ ...search, q: e.target.value })} /></label>
            {Object.entries(itemKinds).map(([k, l]) => (
              <label key={k} className="flex min-h-11 items-center gap-2 text-sm" htmlFor={`kind-${k}`}>
                <input id={`kind-${k}`} type="checkbox" className="h-5 w-5" checked={search.kinds.includes(k)} onChange={(e) => setSearch({ ...search, kinds: e.target.checked ? [...search.kinds, k] : search.kinds.filter((x) => x !== k) })} />{l}
              </label>
            ))}
            <Button type="submit">{t('pro:selections.search', 'Chercher')}</Button>
          </form>
          {search.results ? (search.results.length ? (
            <ul className="space-y-2" data-testid="selection-results">
              {search.results.map((r) => {
                const key = `${r.kind}:${r.refId}`;
                const blocked = mode === 'INDIVIDUAL' && r.sensitive;
                return (
                  <li key={key} className="space-y-2 rounded-md border border-slate-200 p-3 text-sm" data-testid="selection-result">
                    <p><RecordText as="strong">{r.title}</RecordText> — {itemKinds[r.kind] || r.kind}{r.place ? `, ${r.place}` : ''} — {t('pro:selections.verified_on', 'vérifiée le {{date}}', { date: day(r.verifiedAt, t) })}</p>
                    {r.summary ? <p className="text-slate-700">{r.summary}</p> : null}
                    {inBasket.has(key) ? <p className="text-emerald-800">{t('pro:selections.already_in', 'Déjà dans la sélection.')}</p> : blocked ? (
                      <p className="text-amber-900" data-testid="selection-result-sensitive">{t('pro:selections.result_sensitive', 'Fiche liée à la santé, au handicap, à l’autonomie ou au séjour : à ajouter dans une sélection protégée.')}</p>
                    ) : (
                      <div className="flex flex-wrap items-end gap-2">
                        <ReasonFields idKey={key} mode={mode} value={reasons[key] || {}} onChange={(v) => setReasons({ ...reasons, [key]: v })} />
                        <Button type="button" size="sm" disabled={busy} onClick={() => run({ action: 'add', kind: r.kind, refId: r.refId, reasonCode: reasons[key]?.reasonCode || undefined, reason: mode === 'PROTECTED' ? reasons[key]?.reason || '' : undefined }, t('pro:selections.added', 'Ajouté à la sélection.'))}>{t('pro:selections.add', 'Ajouter')}</Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-sm text-slate-700">{t('pro:selections.no_results', 'Aucune fiche vérifiée ne correspond. Essayez un autre mot.')}</p>) : null}
        </section>

        <section className="space-y-3 rounded-md border border-slate-200 bg-white p-4" aria-labelledby="sel-items">
          <h2 id="sel-items" className="font-semibold text-slate-900">{t('pro:selections.items_title', 'Pistes retenues ({{n}})', { n: basket.items.length })}</h2>
          {basket.items.length ? (
            <ul className="space-y-2">
              {basket.items.map((i) => (
                <li key={i.key} className={`space-y-2 rounded-md border p-3 text-sm ${i.stillPublic ? 'border-slate-200' : 'border-amber-300 bg-amber-50'}`} data-testid="selection-entry">
                  <p><strong>{i.title || t('pro:selections.withdrawn', 'Fiche retirée')}</strong> — {itemKinds[i.kind] || i.kindLabel}{i.place ? `, ${i.place}` : ''}</p>
                  <p data-testid="selection-why">{i.why}</p>
                  {i.reasonCode && !i.reason ? <p className="text-slate-700">{t('pro:selections.reason_shown', 'Motif : {{reason}}', { reason: REASONS[i.reasonCode] || i.reasonCode })}</p> : null}
                  {i.stillPublic ? <p>{t('pro:selections.official_source', 'Source officielle :')} {i.sourceUrl ? <a href={i.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-sky-800 underline">{host(i.sourceUrl)}</a> : '—'} — {t('pro:selections.verified_on', 'vérifiée le {{date}}', { date: day(i.verifiedAt, t) })} — <Link to={i.path} className="text-sky-800 underline">{t('pro:selections.see_record', 'voir la fiche')}</Link></p> : null}
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="flex flex-col gap-1" htmlFor={`fu-${i.key}`}><span>{t('pro:selections.follow_up', 'Suivi')}</span>
                      <select id={`fu-${i.key}`} className="min-h-11 rounded-md border border-slate-300 px-2" value={i.followUp} disabled={busy} onChange={(e) => run({ action: 'item', key: i.key, followUp: e.target.value }, t('pro:selections.follow_up_saved', 'Suivi enregistré.'))}>
                        {Object.entries(FOLLOW_UPS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select></label>
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'remove', key: i.key }, t('pro:selections.removed', 'Retiré de la sélection.'))}>{t('pro:selections.remove', 'Retirer')}</Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-700">{t('pro:selections.no_items', 'Aucune piste pour le moment : cherchez une fiche ci-dessus.')}</p>}
        </section>

        <section className="space-y-3 rounded-md border border-slate-200 bg-white p-4" aria-labelledby="sel-share">
          <h2 id="sel-share" className="font-semibold text-slate-900">{t('pro:selections.summary', 'Récapitulatif')}</h2>
          {protectedMode ? <p className="text-sm text-slate-700">{t('pro:selections.summary_help', 'Le récapitulatif reprend les pistes publiées (sauf « Sans suite »), avec leur source officielle ; le nom de la sélection et vos motifs n’y figurent pas. Pour le transmettre à la personne, reliez la sélection à un dossier qu’elle a partagé avec votre structure : il apparaîtra dans son espace comme une note de suivi.')}</p>
            : <p className="text-sm text-slate-700">{mode === 'RESOURCE' ? t('pro:selections.summary_help_resource', 'Une collection ne concerne aucune personne : elle n’est jamais reliée à un dossier ni transmise. Vous pouvez l’imprimer.') : t('pro:selections.summary_help_individual', 'Une sélection ordinaire n’est pas reliée à un dossier ni transmise par le service : imprimez le récapitulatif pour le remettre. Pour une transmission dans le dossier de la personne, utilisez une sélection protégée.')}</p>}
          <div className="flex flex-wrap items-end gap-2">
            {protectedMode ? (
              <label className="flex flex-col gap-1 text-sm" htmlFor="sel-case"><span>{t('pro:selections.case', 'Dossier suivi')}</span>
                <select id="sel-case" className="min-h-11 rounded-md border border-slate-300 px-2" value={basket.caseId || ''} disabled={busy} onChange={(e) => run({ action: 'link_case', caseId: e.target.value || null }, e.target.value ? t('pro:selections.case_linked', 'Sélection reliée au dossier.') : t('pro:selections.case_unlinked', 'Sélection détachée du dossier.'))}>
                  <option value="">{t('pro:selections.case_none', 'Aucun')}</option>
                  {cases.filter((c) => c.status !== 'CLOSED').map((c) => <option key={c.id} value={c.id}>{t('pro:selections.case_option', 'Dossier {{id}}', { id: c.dossierId.slice(0, 8) })}</option>)}
                  {basket.caseId && !cases.some((c) => c.id === basket.caseId) ? <option value={basket.caseId}>{t('pro:selections.case_linked_option', 'Dossier relié')}</option> : null}
                </select></label>
            ) : null}
            <Button type="button" variant="outline" onClick={() => window.print()} disabled={!shown.length}>{t('pro:selections.print', 'Imprimer ou enregistrer en PDF')}</Button>
            {protectedMode ? <Button type="button" disabled={busy || !basket.caseId || !shown.length} onClick={() => run({ action: 'share' }, t('pro:selections.shared', 'Récapitulatif transmis : la personne le voit dans son espace.'))} data-testid="selection-share">{t('pro:selections.share', 'Transmettre à la personne')}</Button> : null}
            <Button type="button" variant="outline" disabled={busy} onClick={() => run({ action: 'update', status: basket.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE' }, basket.status === 'ACTIVE' ? t('pro:selections.archived', 'Sélection archivée.') : t('pro:selections.reopened', 'Sélection rouverte.'))}>{basket.status === 'ACTIVE' ? t('pro:selections.archive', 'Archiver') : t('pro:selections.reopen', 'Rouvrir')}</Button>
          </div>
          {basket.sharedAt ? <p className="text-sm text-slate-700">{t('pro:selections.last_shared', 'Dernière transmission le {{date}}.', { date: day(basket.sharedAt, t) })}</p> : null}
        </section>

        <section className="space-y-3 rounded-md border border-slate-200 bg-white p-4" aria-labelledby="sel-keep">
          <h2 id="sel-keep" className="font-semibold text-slate-900">{t('pro:selections.keep_title', 'Conservation')}</h2>
          <p className="text-sm text-slate-700">{basket.caseId ? t('pro:selections.keep_linked', 'Reliée à un dossier : elle suit la durée de ce dossier et disparaît si l’accès au dossier prend fin.') : t('pro:selections.keep_rule', 'Une sélection non utilisée pendant 12 mois est supprimée ; une sélection archivée est supprimée après 90 jours. La consulter ne prolonge pas sa durée.')}</p>
          {basket.lastUsedAt && !basket.caseId ? <p className="text-sm text-slate-700">{t('pro:selections.last_used', 'Dernière utilisation : {{date}}.', { date: day(basket.lastUsedAt, t) })}</p> : null}
          <div className="flex flex-wrap gap-2">
            {!basket.caseId && basket.status === 'ACTIVE' ? <Button type="button" variant="outline" disabled={busy} onClick={() => run({ action: 'confirm_need' }, t('pro:selections.need_confirmed', 'C’est noté : la sélection reste utile.'))} data-testid="selection-confirm-need">{t('pro:selections.confirm_need', 'Confirmer qu’elle reste utile')}</Button> : null}
            <Button type="button" variant="outline" disabled={busy} onClick={remove} data-testid="selection-delete">{t('pro:selections.delete', 'Supprimer la sélection')}</Button>
          </div>
        </section>
      </div>

      <article className="hidden space-y-3 text-sm print:block" data-testid="selection-print">
        <h1 className="text-lg font-bold">{t('pro:selections.print_title', 'Pistes d’orientation préparées pour vous')}</h1>
        {basket.needs.length ? <p>{t('pro:selections.print_needs', 'Besoins pris en compte : {{needs}}.', { needs: basket.needs.map((n) => needLabel(n.code) || n.label).join(', ') })}</p> : null}
        <p>{t('pro:selections.print_disclaimer', 'Ces pistes sont une orientation, pas une décision : seul l’organisme concerné décide de vos droits, après examen de votre situation.')}</p>
        <ol className="list-decimal space-y-2 ps-5">
          {shown.map((i) => (
            <li key={i.key}><RecordText as="strong">{i.title}</RecordText> ({itemKinds[i.kind] || i.kindLabel}{i.place ? `, ${i.place}` : ''})<br />{t('pro:selections.print_why', 'Pourquoi : {{why}}', { why: personWhy(i, basket.needCodes, t, needLabel) })}<br />{t('pro:selections.print_source', 'Source officielle : {{url}} (vérifiée le {{date}})', { url: i.sourceUrl, date: day(i.verifiedAt, t) })}</li>
          ))}
        </ol>
        <p>{t('pro:selections.printed_on', 'Imprimé le {{date}} depuis AccesDirectAide.', { date: day(new Date(), t) })}</p>
      </article>
    </div>
  );
}
