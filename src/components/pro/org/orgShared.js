// @ts-nocheck
/** R11-P — helpers shared by the organisation screen's sections (src/pages/pro/Organisation.jsx). */
import { proRdvRequest } from '@/api/pro-rdv-client';

/** a request of the organisation route (api/_handlers/pro/org.js); a refusal throws an ApiError carrying { status, payload: { code } } */
export async function orgApi(method, body = undefined, query = undefined) {
  return proRdvRequest('/api/pro/org', { method, body, query });
}

/** an ISO instant from a date field (local midnight) or null */
export function dayStart(value) {
  if (!value) return null;
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** an API problem as a sentence for the screen (codes stay visible for support) */
export function problemText(t, e) {
  const code = e?.payload?.code || e?.payload?.error || '';
  const known = {
    CONFIRMATION_REQUIRED: t('proworkspace:problem.confirmation', 'Cochez la confirmation avant d’appliquer.'),
    PREVIEW_STALE: t('proworkspace:problem.stale', 'L’organisation a changé depuis l’aperçu : vérifiez le nouvel aperçu.'),
    AUTHORITY_NOT_VERIFIED: t('proworkspace:problem.authority', 'Cette fonction ou ce modèle demande une autorité vérifiée (service mandataire judiciaire).'),
    EXCEPTION_REQUIRED: t('proworkspace:problem.exception', 'Cette affectation sort du modèle de la structure : choisissez la raison de l’exception.'),
    ALREADY_MEMBER: t('proworkspace:problem.already_member', 'Ce membre fait déjà partie de cette unité.'),
    UNIT_HAS_MEMBERS: t('proworkspace:problem.unit_has_members', 'Cette unité a encore des membres : confirmez la fin de leurs affectations.'),
    UNIT_CYCLE: t('proworkspace:problem.unit_cycle', 'Une unité ne peut pas être placée sous l’une de ses propres sous-unités.'),
    END_DATE_REQUIRED: t('proworkspace:problem.end_date', 'Une affectation temporaire ou un remplacement a une date de fin.'),
    INVALID_WINDOW: t('proworkspace:problem.window', 'La date de fin doit suivre la date de début.'),
    REPLACED_MEMBER_REQUIRED: t('proworkspace:problem.replaced', 'Indiquez le ou la collègue remplacé(e).'),
    NOT_IN_POOL: t('proworkspace:problem.not_in_pool', 'Ce membre ne détient pas une fonction confirmée demandée par ce service.'),
  };
  return `${known[code] || t('proworkspace:problem.generic', 'L’opération n’a pas pu être enregistrée.')}${code ? ` (${code})` : ''}`;
}

/** member id → label */
export function memberName(overview, id) {
  return overview.members.find((m) => m.id === id)?.label || id;
}
