// @ts-nocheck
import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import SEO from '@/components/SEO';
import { Button } from '@/components/ui/button';
import DegradedNotice from '@/components/DegradedNotice';
import { citizenApi } from '@/lib/citizenApi';
import { classifyFailure, retryRead } from '@/lib/degradedState';
import { useLegalProtectionLabels } from '@/lib/legalProtectionLabels';
import { formatDate, useT } from '@/i18n';

/**
 * R11-X M01 / §18 — « Mes proches et mes représentants » (/compte/proches; api/_handlers/citizen/relations.js). One view over the household, the
 * guardians, the trusted persons, the legal protection and the assisted mode — each relation with who it is, what authority it has (verified or not),
 * what it may do, until when, and where to end it. Conflicts are put on hold with the human step. The protected-communications choice and the
 * per-structure agreement to make a verified representation known live here. FALC first: short sentences, one idea each.
 */
export default function CompteProches() {
  const { t } = useT('relations');
  const L = useLegalProtectionLabels();
  const uid = useId();
  const [data, setData] = useState(null);
  const [failure, setFailure] = useState(null);
  const [writeFailure, setWriteFailure] = useState(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailure(null);
    try { setData(await retryRead(() => citizenApi.relations())); } catch (e) { setFailure(classifyFailure(e)); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (body, done) => {
    setBusy(true); setWriteFailure(null); setStatus('');
    try { await citizenApi.relationsAction(body); setStatus(done); await load(); } catch (e) { setWriteFailure(classifyFailure(e, { write: true })); } finally { setBusy(false); }
  };

  const SOURCE = {
    household: t('relations:source.household', 'Mon foyer'),
    guardians: t('relations:source.guardians', 'Représentant légal d’un mineur'),
    trusted: t('relations:source.trusted', 'Personne de confiance'),
    legal: t('relations:source.legal', 'Protection juridique'),
    assisted: t('relations:source.assisted', 'Mode accompagnant'),
  };
  const AUTHORITY = {
    NONE: t('relations:authority.none', 'Aucun pouvoir de représentation'),
    CLAIMED: t('relations:authority.claimed', 'Titre déclaré, non vérifié : aucun pouvoir de représentation'),
    DECLARED: t('relations:authority.declared', 'Déclaré, pas encore vérifié : aucun accès'),
    VERIFIED: t('relations:authority.verified', 'Vérifié'),
    SUSPENDED: t('relations:authority.suspended', 'Suspendu : aucun accès'),
    EXPIRED: t('relations:authority.expired', 'Expiré : aucun accès'),
    ENDED: t('relations:authority.ended', 'Terminé'),
  };
  const HOLD = {
    AUTHORITY_CLAIM_UNVERIFIED: t('relations:hold.claim', 'Cette personne a un titre de tuteur, curateur ou représentant, mais aucune décision vérifiée : elle garde seulement la lecture que vous avez choisie. Pour une représentation, la décision du juge doit être déclarée puis vérifiée.'),
    CONFLICTING_AUTHORITY: t('relations:hold.conflict', 'Deux représentations portent sur les mêmes domaines : rien n’est communiqué aux structures tant qu’un administrateur n’a pas examiné la situation.'),
    CONTESTED: t('relations:hold.contested', 'Vous avez signalé ce lien : il est suspendu jusqu’à l’examen par un administrateur.'),
    EXPIRED: t('relations:hold.expired', 'La date de fin est passée : plus aucun accès. Une nouvelle décision ou une nouvelle invitation est nécessaire.'),
    AWAITING_VERIFICATION: t('relations:hold.awaiting', 'En attente de vérification par un administrateur : aucun accès avant.'),
    SEPARATED_PARENTS_PENDING: t('relations:hold.parents', 'Deux représentants légaux sont déclarés : les comptes des mineurs restent fermés, et chaque lien est vérifié séparément, hors de la plateforme.'),
    AUTHORITY_CONFLICT: t('relations:hold.authority_conflict', 'Les liens avec vos représentants légaux ne concordent pas (par exemple une autorité exercée seule et un autre lien) : aucun n’a d’effet tant qu’un administrateur n’a pas examiné la situation.'),
  };
  const STEP = {
    ADMIN_REVIEW: t('relations:step.admin_review', 'Examen par un administrateur'),
    RENEWED_DECISION: t('relations:step.renewed', 'Nouvelle décision du juge à déclarer'),
    NEW_INVITATION: t('relations:step.new_invitation', 'Nouvelle invitation si vous le souhaitez'),
    DECLARE_AND_VERIFY_MEASURE: t('relations:step.declare', 'Déclaration de la mesure puis vérification'),
    ADMIN_VERIFICATION: t('relations:step.admin_verification', 'Vérification par un administrateur'),
    BOTH_GUARDIANS_VERIFIED_OUTSIDE: t('relations:step.guardians', 'Vérification de chaque représentant, hors de la plateforme'),
  };
  const DIRECTION = { mine: t('relations:direction.mine', 'Dans mon foyer'), granted: t('relations:direction.granted', 'Je lui ai donné un accès'), received: t('relations:direction.received', 'Me concerne / me représente') };
  const SECTIONS = ['legal', 'trusted', 'guardians', 'assisted', 'household'];

  if (!data && !failure) return <p role="status" className="container mx-auto max-w-3xl px-4 py-8">{t('relations:loading', 'Chargement…')}</p>;
  const rel = data?.relations || [];
  const myLegal = rel.filter((r) => r.source === 'legal' && r.direction === 'received');
  return (
    <div className="container mx-auto max-w-3xl space-y-6 px-4 py-8" data-testid="compte-proches">
      <SEO title={t('relations:title', 'Mes proches et mes représentants')} noindex />
      <h1 className="text-2xl font-bold text-ada-ink">{t('relations:title', 'Mes proches et mes représentants')}</h1>
      <div className="space-y-2 rounded-md border border-ada-line bg-ada-surface p-4 text-base text-ada-ink" data-testid="relations-falc">
        <p>{t('relations:falc.1', 'Ici, vous voyez toutes les personnes liées à votre compte.')}</p>
        <p>{t('relations:falc.2', 'Un membre de votre famille n’est pas automatiquement votre représentant. Pour un adulte, seul un juge peut désigner un représentant.')}</p>
        <p>{t('relations:falc.3', 'Chaque accès a un but précis, une date de fin, et vous pouvez l’arrêter seul.')}</p>
        <p>{t('relations:falc.4', 'Personne ne voit les informations confidentielles des autres membres de votre foyer.')}</p>
      </div>
      {failure && <DegradedNotice failure={failure} onRetry={load} audience="citizen" what={t('relations:what', 'la liste de vos proches')} />}
      {writeFailure && <DegradedNotice failure={writeFailure} audience="citizen" what={t('relations:what_choice', 'votre choix')} testId="relations-write-failure" />}
      <div role="status" aria-live="polite">{status ? <p className="rounded-md border border-ada-line bg-ada-sunken p-3">{status}</p> : null}</div>

      {data && (<>
        {data.holds.length > 0 && (
          <section aria-labelledby={`${uid}-holds`} className="space-y-2 rounded-md border border-ada-line-strong bg-ada-sunken p-4" data-testid="relations-holds">
            <h2 id={`${uid}-holds`} className="text-lg font-semibold">{t('relations:holds.title', 'Situations en attente d’une décision humaine')}</h2>
            <ul className="list-disc space-y-2 ps-5">
              {data.holds.map((h) => <li key={`${h.code}-${h.refs.join('-')}`}>{HOLD[h.code] || h.code} <span className="text-ada-ink-2">— {t('relations:holds.next', 'Étape suivante : {{step}}', { step: STEP[h.humanStep] || h.humanStep })}</span></li>)}
            </ul>
          </section>
        )}

        {SECTIONS.map((src) => {
          const items = rel.filter((r) => r.source === src);
          return (
            <section key={src} aria-labelledby={`${uid}-${src}`} className="space-y-2" data-testid={`relations-${src}`}>
              <h2 id={`${uid}-${src}`} className="text-lg font-semibold text-ada-ink">{SOURCE[src]}</h2>
              {data.sources[src] === false ? <p className="text-ada-ink-2">{t('relations:source_closed', 'Cette fonction n’est pas ouverte sur ce service.')}</p>
                : items.length === 0 ? <p className="text-ada-ink-2">{t('relations:none', 'Aucun lien de ce type.')}</p>
                  : (
                    <ul className="space-y-3">
                      {items.map((r) => (
                        <li key={r.ref} className="rounded-md border border-ada-line bg-ada-surface p-3" data-testid="relation-item" data-held={r.held ? 'true' : 'false'}>
                          <p className="font-medium">{r.label || t('relations:unnamed', 'Personne sans nom affiché')} <span className="text-sm text-ada-ink-2">· {DIRECTION[r.direction] || r.direction}</span></p>
                          <dl className="mt-1 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                            <div><dt className="inline text-ada-ink-2">{t('relations:field.identity', 'Compte')} : </dt><dd className="inline">{r.identity === 'ACCOUNT' ? t('relations:identity.account', 'son propre compte') : t('relations:identity.none', 'pas de compte, aucun accès')}</dd></div>
                            <div><dt className="inline text-ada-ink-2">{t('relations:field.authority', 'Pouvoir')} : </dt><dd className="inline">{AUTHORITY[r.authority] || r.authority}{r.measure ? ` — ${L.measure[r.measure] || r.measure}` : ''}</dd></div>
                            {r.purposes?.length > 0 && <div><dt className="inline text-ada-ink-2">{t('relations:field.purposes', 'Pour')} : </dt><dd className="inline">{r.purposes.join(', ')}</dd></div>}
                            <div><dt className="inline text-ada-ink-2">{t('relations:field.until', 'Jusqu’au')} : </dt><dd className="inline">{r.expiresAt ? formatDate(r.expiresAt, { dateStyle: 'medium' }) : t('relations:no_end', 'pas de date de fin')}</dd></div>
                          </dl>
                          {r.held && <p className="mt-1 text-sm font-medium">{t('relations:held', 'En attente : voir ci-dessus.')}</p>}
                          <p className="mt-2"><Link className="inline-flex min-h-11 items-center text-ada-link underline" to={r.manage}>{t('relations:manage', 'Gérer ou arrêter ce lien')}</Link></p>
                        </li>
                      ))}
                    </ul>
                  )}
            </section>
          );
        })}
        {data.minorAccountsClosed && <p className="text-sm text-ada-ink-2" data-testid="relations-minors-closed">{t('relations:minors_closed', 'Les comptes personnels des mineurs restent fermés sur ce service.')}</p>}

        <section aria-labelledby={`${uid}-comms`} className="space-y-2 rounded-md border border-ada-line bg-ada-surface p-4" data-testid="relations-protected-comms">
          <h2 id={`${uid}-comms`} className="text-lg font-semibold">{t('relations:comms.title', 'Communications protégées')}</h2>
          <p>{t('relations:comms.text', 'Si vous l’activez, les structures qui vous accompagnent voient la consigne de vous contacter uniquement par votre propre compte, jamais par vos proches.')}</p>
          <p className="font-medium">{data.protectedComms ? t('relations:comms.on', 'Activées') : t('relations:comms.off', 'Désactivées')}</p>
          <Button type="button" className="min-h-11" disabled={busy} onClick={() => act({ action: 'protected-comms', on: !data.protectedComms }, data.protectedComms ? t('relations:comms.done_off', 'Communications protégées désactivées.') : t('relations:comms.done_on', 'Communications protégées activées.'))}>
            {data.protectedComms ? t('relations:comms.turn_off', 'Désactiver') : t('relations:comms.turn_on', 'Activer')}
          </Button>
        </section>

        {data.sources.legal !== false && (
          <section aria-labelledby={`${uid}-disc`} className="space-y-3" data-testid="relations-disclosure">
            <h2 id={`${uid}-disc`} className="text-lg font-semibold">{t('relations:disc.title', 'Faire connaître ma protection juridique à une structure')}</h2>
            <p>{t('relations:disc.text', 'Une structure qui vous accompagne ne voit votre représentant que si vous le choisissez, structure par structure. Vous pouvez retirer ce choix à tout moment.')}</p>
            {data.disclosure.structures.length === 0 || myLegal.length === 0 ? <p className="text-ada-ink-2">{t('relations:disc.none', 'Aucune structure ne vous accompagne, ou aucune protection juridique n’est liée à votre compte.')}</p> : (
              <ul className="space-y-3">
                {myLegal.map((m) => (
                  <li key={m.ref} className="rounded-md border border-ada-line p-3">
                    <p className="font-medium">{L.measure[m.measure] || m.measure} — {AUTHORITY[m.authority] || m.authority}</p>
                    {(m.authority !== 'VERIFIED' || m.held) && <p className="text-sm">{t('relations:disc.not_possible', 'Ce lien n’est pas vérifié ou est en attente : il ne peut pas être communiqué.')}</p>}
                    <fieldset className="mt-2 space-y-2">
                      <legend className="text-sm text-ada-ink-2">{t('relations:disc.legend', 'Structures')}</legend>
                      {data.disclosure.structures.map((s) => {
                        const on = (m.disclosedTo || []).includes(s.id);
                        return (
                          <div key={s.id} className="flex flex-wrap items-center gap-3">
                            <span>{s.name}</span>
                            <Button type="button" variant="outline" className="min-h-11" disabled={busy || (!on && (m.authority !== 'VERIFIED' || m.held))}
                              onClick={() => act({ action: 'disclose', mandateId: m.id, structureId: s.id, on: !on }, on ? t('relations:disc.done_off', 'Choix retiré.') : t('relations:disc.done_on', 'Choix enregistré.'))}>
                              {on ? t('relations:disc.withdraw', 'Retirer') : t('relations:disc.give', 'Faire connaître')}
                            </Button>
                          </div>
                        );
                      })}
                    </fieldset>
                  </li>
                ))}
              </ul>
            )}
            {data.disclosure.views.length > 0 && (
              <div>
                <h3 className="font-semibold">{t('relations:disc.views', 'Consultations par les structures')}</h3>
                <ul className="list-disc ps-5 text-sm">
                  {data.disclosure.views.map((v, i) => <li key={`${v.at}-${i}`}>{formatDate(v.at, { dateStyle: 'medium', timeStyle: 'short' })} — {v.structureName || t('relations:disc.a_structure', 'une structure')}</li>)}
                </ul>
              </div>
            )}
          </section>
        )}
      </>)}
    </div>
  );
}
