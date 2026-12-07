// @ts-nocheck
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, CheckCircle, Loader2, Plus, RefreshCw, XCircle } from 'lucide-react';
import { ListSkeleton } from '@/components/pro/ProPageSkeletons';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { buildProAuthHeaders, getProToken, proRdvClient } from '@/api/pro-rdv-client';
import { formatDate, useT } from '@/i18n';
import { useFrAttrs } from '@/lib/recordLang';
import { memberLabel } from '@/lib/memberLabel';
// R44: the refusal carries an optional fixed reason (API contract), and the team sees whether the person was told
import RefusalPanel from '@/components/rdv/RefusalPanel.jsx';
// R11 phase D: a structure on the v2 allocation handles requests with the full set of actions, sees « why this professional » and its exception queue
import RequestActionsPanel from '@/components/rdv/RequestActionsPanel.jsx';
import AllocationWhyPanel from '@/components/rdv/AllocationWhyPanel.jsx';
import AllocationQueuePanel from '@/components/rdv/AllocationQueuePanel.jsx';
import { stateLabel } from '@/lib/rdvRequestText';
import { useProLabels } from '@/lib/proLabelsI18n';
import { refusalCode } from '@/lib/refusalReasons';

function formatDateTime(raw) {
  if (!raw) return '-';
  const date = new Date(String(raw));
  if (Number.isNaN(date.getTime())) return '-';
  // in the interface language (French: unchanged), Paris time
  return formatDate(date, {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Europe/Paris',
  }) || '-';
}

function toDateIso(dateValue, kind) {
  const normalized = String(dateValue || '').trim();
  if (!normalized) return '';
  const suffix = kind === 'start' ? 'T00:00:00.000Z' : 'T23:59:59.999Z';
  return `${normalized}${suffix}`;
}

// owner usefulness pass (2026-10-25): statuses in French (they showed the raw codes), and every status the agenda really holds (citizen bookings are 'confirmed')
const statusLabels = (t) => ({
  booked: t('pro:appointments.status.booked', 'Réservé par la structure'), confirmed: t('pro:appointments.status.confirmed', 'Confirmé'),
  requested: t('pro:appointments.status.requested', 'Demandé'), pending: t('pro:appointments.status.pending', 'En attente'),
  cancelled: t('pro:appointments.status.cancelled', 'Annulé'), done: t('pro:appointments.status.done', 'Venu'), no_show: t('pro:appointments.status.no_show', 'Absent'),
  // R42 (Mode B): the request's answer and its expiry
  refused: t('pro:appointments.status.refused', 'Demande refusée'), expired: t('pro:appointments.status.expired', 'Demande expirée'),
});
const STATUS_STYLES = {
  booked: 'border-blue-200 bg-blue-50 text-blue-800',
  confirmed: 'border-blue-200 bg-blue-50 text-blue-800',
  cancelled: 'border-rose-200 bg-rose-50 text-rose-800',
  done: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  no_show: 'border-amber-200 bg-amber-50 text-amber-900',
  requested: 'border-amber-300 bg-amber-50 text-amber-900',
  refused: 'border-slate-300 bg-slate-100 text-slate-800',
  expired: 'border-slate-300 bg-slate-100 text-slate-800',
};

/** the agenda's default view: every service and status, this week (today + 7 days) */
const defaultFilters = () => ({
  serviceId: '',
  status: '',
  fromDate: new Date().toISOString().slice(0, 10),
  toDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
});

export default function ProAppointments() {
  const { t } = useT('pro');
  const fr = useFrAttrs();   // R47: service names (the structure's words) and the person's name stay as written (lang="fr" outside French)
  const STATUS_LABEL = statusLabels(t);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState('');
  const [error, setError] = useState('');
  const [refusingId, setRefusingId] = useState('');
  // R44: the outcome of the last decision, announced (role="status"): decision + whether the person's e-mail notice left (existing notice statuses)
  const [decisionNote, setDecisionNote] = useState('');
  const { noticeStatus } = useProLabels();
  const [services, setServices] = useState([]);
  const [allocation, setAllocation] = useState({ v2: false, coordinator: false, manager: false });
  const [members, setMembers] = useState([]);
  const [panel, setPanel] = useState({ id: '', kind: '' });
  const [appointments, setAppointments] = useState([]);
  const [filters, setFilters] = useState(defaultFilters);
  // R122-C: a service or status filter that hides every appointment said « configure your availability » — misleading; it now says so and offers a reset
  const narrowed = Boolean(filters.serviceId || filters.status);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');

    const from = toDateIso(filters.fromDate, 'start');
    const to = toDateIso(filters.toDate, 'end');

    try {
      // R18: the server returns at most 50 per page (it used to be asked for 100 and silently gave 50): every page of the period is read
      const listPage = (page) => proRdvClient.appointments.list({
        from: from || undefined,
        to: to || undefined,
        status: filters.status || undefined,
        pageSize: 50,
        page,
      });
      const [servicesResponse, firstPage] = await Promise.all([proRdvClient.services.list(), listPage(1)]);
      const pages = Math.min(Number(firstPage?.totalPages) || 1, 40);
      const rest = pages > 1 ? await Promise.all(Array.from({ length: pages - 1 }, (_, i) => listPage(i + 2))) : [];

      setServices(Array.isArray(servicesResponse) ? servicesResponse : []);
      const alloc = firstPage?.allocation || { v2: false, coordinator: false, manager: false };
      setAllocation(alloc);
      if (alloc.v2) {
        try {
          const settings = await proRdvClient.settings.get();
          setMembers((settings?.booking?.members || []).filter((m) => m.verified).map((m) => ({ id: m.id, label: memberLabel(m, t) })));
        } catch { setMembers([]); }
      }
      const items = [firstPage, ...rest].flatMap((r) => (Array.isArray(r?.items) ? r.items : []));
      const filteredByService =
        filters.serviceId && filters.serviceId !== ''
          ? items.filter((item) => item.serviceId === filters.serviceId)
          : items;
      setAppointments(filteredByService);
    } catch {
      setError(t('pro:appointments.load_error', 'Impossible de charger l\'agenda.'));
    } finally {
      setLoading(false);
    }
  }, [filters.fromDate, filters.toDate, filters.status, filters.serviceId]);   // eslint-disable-line react-hooks/exhaustive-deps -- t only changes the message language

  useEffect(() => {
    loadData();
  }, [loadData]);

  const serviceOptions = useMemo(() => {
    return services.map((service) => ({ id: service.id, name: service.name }));
  }, [services]);

  // R42 Mode B: accept or refuse a request (the server checks the rights, journals the decision and tells the person)
  // R44: a refusal is confirmed in its own panel (optional fixed reason, the sentence the person will read) — no browser confirm(), no reason lost
  const decide = async (id, decision, expectedStartAt, reasonCode = '') => {
    setUpdatingId(id);
    setError('');
    setDecisionNote('');
    try {
      const out = await proRdvClient.appointments.decide(id, decision, decision === 'REFUSE' ? (refusalCode(reasonCode) || undefined) : undefined, expectedStartAt);
      const mail = String(out?.notification?.citizenEmail || '');
      setDecisionNote(`${decision === 'REFUSE' ? t('pro:appointments.refusal.done', 'Demande refusée : le créneau est libéré.') : t('pro:appointments.accepted_done', 'Demande acceptée : le rendez-vous est confirmé.')} ${t('pro:appointments.refusal.notice', 'Information de la personne par e-mail : {{status}}.', { status: noticeStatus[mail] || mail || t('pro:appointments.refusal.notice_unknown', 'inconnue') })}`);
      setRefusingId('');
      await loadData();
    }
    catch (e) { setError(e?.payload?.message || t('pro:appointments.update_error', 'Impossible de mettre à jour ce rendez-vous.')); }
    finally { setUpdatingId(''); }
  };

  const updateStatus = async (id, status) => {
    if (status === 'cancelled' && !window.confirm(t('pro:appointments.confirm_cancel', 'Annuler ce rendez-vous ? La personne en sera prévenue.'))) return;
    setUpdatingId(id);
    setError('');
    try {
      if (status === 'cancelled') {
        await proRdvClient.appointments.cancelLegacy(id);
      } else {
        await proRdvClient.appointments.update(id, { status });
      }
      await loadData();
    } catch (e) {
      // the server's own reason (French) when there is one; it used to be replaced by a generic sentence
      setError(e?.payload?.message || e?.payload?.error || (typeof e?.message === 'string' && e.message) || t('pro:appointments.update_error', 'Impossible de mettre à jour ce rendez-vous.'));
    } finally {
      setUpdatingId('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-slate-900">{t('pro:appointments.title', 'Agenda')}</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={loadData}>
            <RefreshCw className="me-2 h-4 w-4" />
            {t('pro:appointments.refresh', 'Actualiser')}
          </Button>
          <Button variant="outline" data-testid="pro-agenda-ics" onClick={async () => {
            // PKG-3 / B10: authenticated .ics download of the agenda (no subscription URL, no token in a link)
            const res = await fetch('/api/pro/appointments/ics', { headers: buildProAuthHeaders(getProToken()) }).catch(() => null);
            // R7: a failed export says so (nothing happened before)
            if (!res || !res.ok) { setError(res && res.status === 401 ? t('pro:appointments.session_expired', 'Votre session a expiré : reconnectez-vous.') : t('pro:appointments.export_error', 'L’export de l’agenda n’a pas pu être préparé. Réessayez.')); return; }
            const url = URL.createObjectURL(await res.blob()); const link = document.createElement('a');
            link.href = url; link.download = 'agenda-acces-direct-aide.ics'; link.click(); URL.revokeObjectURL(url);
          }}>
            {t('pro:appointments.export_ics', 'Exporter l’agenda (.ics)')}
          </Button>
          <Button asChild>
            <Link to="/pro/rdv/new">{t('pro:appointments.create', 'Créer un RDV')}</Link>
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('pro:appointments.filters', 'Filtres')}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-4 xl:grid-cols-5">
          <label className="space-y-1 text-sm">
            <span className="text-slate-700">{t('pro:appointments.filter_service', 'Service')}</span>
            <select
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              value={filters.serviceId}
              onChange={(event) => setFilters((prev) => ({ ...prev, serviceId: event.target.value }))}
            >
              <option value="">{t('pro:appointments.all', 'Tous')}</option>
              {serviceOptions.map((service) => (
                <option key={service.id} value={service.id} {...fr}>
                  {service.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-slate-700">{t('pro:appointments.filter_status', 'Statut')}</span>
            <select
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              value={filters.status}
              onChange={(event) => setFilters((prev) => ({ ...prev, status: event.target.value }))}
            >
              <option value="">{t('pro:appointments.all', 'Tous')}</option>
              <option value="confirmed">{STATUS_LABEL.confirmed}</option>
              <option value="booked">{STATUS_LABEL.booked}</option>
              <option value="done">{STATUS_LABEL.done}</option>
              <option value="no_show">{STATUS_LABEL.no_show}</option>
              <option value="cancelled">{STATUS_LABEL.cancelled}</option>
            </select>
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-slate-700">{t('pro:appointments.filter_from', 'Du')}</span>
            <Input
              type="date"
              value={filters.fromDate}
              onChange={(event) => setFilters((prev) => ({ ...prev, fromDate: event.target.value }))}
            />
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-slate-700">{t('pro:appointments.filter_to', 'Au')}</span>
            <Input
              type="date"
              value={filters.toDate}
              onChange={(event) => setFilters((prev) => ({ ...prev, toDate: event.target.value }))}
            />
          </label>
          <div className="flex items-end">
            <Button type="button" variant="outline" className="min-h-11" data-testid="pro-agenda-reset" onClick={() => setFilters(defaultFilters())}>{t('pro:appointments.reset_filters', 'Réinitialiser les filtres')}</Button>
          </div>
        </CardContent>
      </Card>

      {error ? (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</div>
      ) : null}
      <p role="status" className={decisionNote ? 'rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900' : 'sr-only'} data-testid="pro-agenda-decision-status">{decisionNote}</p>

      {allocation.v2 && allocation.coordinator ? <AllocationQueuePanel manager={allocation.manager === true} /> : null}

      {loading ? (
        <ListSkeleton count={4} />
      ) : appointments.length === 0 && narrowed ? (
        <Card className="border-dashed" data-testid="pro-agenda-empty-filtered">
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <Calendar className="mb-2 h-12 w-12 text-ada-ink-3" aria-hidden="true" />
            <p className="text-sm font-medium text-ada-ink-2">{t('pro:appointments.empty_filtered', 'Aucun rendez-vous ne correspond à ces filtres sur cette période.')}</p>
            <Button size="sm" variant="outline" className="mt-3 min-h-11" onClick={() => setFilters(defaultFilters())}>{t('pro:appointments.reset_filters', 'Réinitialiser les filtres')}</Button>
          </CardContent>
        </Card>
      ) : appointments.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <Calendar className="h-12 w-12 text-slate-300 mb-2" />
            <p className="text-sm font-medium text-slate-600">
              {t('pro:appointments.empty', 'Aucun rendez-vous sur cette période.')}
            </p>
            <p className="text-xs text-slate-600 max-w-xs">
              {t('pro:appointments.empty_hint', 'Configurez vos disponibilités pour recevoir des demandes de rendez-vous.')}
            </p>
            <Button
              size="sm"
              variant="outline"
              className="mt-3"
              asChild
            >
              <Link to="/pro/rdv/disponibilites">
                <Plus className="me-2 h-3 w-3" /> {t('pro:appointments.set_availability', 'Définir mes disponibilités')}
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {appointments.map((appointment) => {
            const statusClass = STATUS_STYLES[appointment.status] || 'border-slate-200 bg-slate-100 text-slate-700';
            return (
              <Card key={appointment.id}>
                <CardContent className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-slate-900">{formatDateTime(appointment.startAt || appointment.start_at)}</p>
                      <Badge className={statusClass}>{STATUS_LABEL[appointment.status] || appointment.status}</Badge>
                      <Badge className="border-indigo-200 bg-indigo-50 text-indigo-800" data-testid="pro-agenda-mode">{appointment.mode === 'VIDEO' ? t('pro:appointments.mode_video', 'À distance (visio)') : t('pro:appointments.mode_onsite', 'En présentiel')}</Badge>
                      {appointment.rescheduleCount ? <Badge className="border-amber-200 bg-amber-50 text-amber-900" data-testid="pro-agenda-rescheduled">{t('pro:appointments.rescheduled', 'Déplacé par la personne ({{n}})', { n: appointment.rescheduleCount })}</Badge> : null}
                      {appointment.teamMoves?.count ? <Badge className="border-amber-200 bg-amber-50 text-amber-900" data-testid="pro-agenda-team-moved">{t('pro:appointments.team_moved_r47', 'Déplacé par l’équipe ({{n}})', { n: appointment.teamMoves.count })}</Badge> : null}
                      {stateLabel(t, String(appointment.status || '').toUpperCase()) ? <Badge className="border-sky-200 bg-sky-50 text-sky-900" data-testid="pro-agenda-v2-state">{stateLabel(t, String(appointment.status || '').toUpperCase())}</Badge> : null}
                      {appointment.mode === 'VIDEO' && !appointment.video?.approved ? <Badge className="border-amber-200 bg-amber-50 text-amber-900" data-testid="pro-agenda-video-pending">{t('pro:appointments.video_pending', 'Visio à valider')}</Badge> : null}
                    </div>
                    <p className="text-sm text-slate-700">
                      {appointment.serviceName ? <span {...fr}>{appointment.serviceName}</span> : t('pro:appointments.service_fallback', 'Service')}
                      {' - '}
                      {appointment.beneficiaryName ? <span {...fr}>{appointment.beneficiaryName}</span> : t('pro:appointments.beneficiary_fallback', 'Bénéficiaire')}
                    </p>
                    {appointment.citizenMessage ? (
                      <p className="text-xs text-slate-800" data-testid="pro-agenda-citizen-message"><span className="font-medium">{t('pro:appointments.citizen_message', 'Message de la personne :')}</span>{' '}<span className="whitespace-pre-line">{appointment.citizenMessage}</span></p>
                    ) : appointment.notes ? <p className="text-xs text-slate-700">{appointment.notes}</p> : null}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {allocation.v2 && ['requested', 'clarification_requested', 'confirmed', 'booked'].includes(appointment.status) && new Date(appointment.startAt || appointment.start_at).getTime() > Date.now() ? (
                      <>
                        <Button size="sm" data-testid="pro-agenda-handle" aria-expanded={panel.id === appointment.id && panel.kind === 'actions'} onClick={() => setPanel(panel.id === appointment.id && panel.kind === 'actions' ? { id: '', kind: '' } : { id: appointment.id, kind: 'actions' })}>{['requested', 'clarification_requested'].includes(appointment.status) ? t('pro:request_actions.open', 'Traiter la demande') : t('pro:request_actions.open_reassign', 'Réattribuer')}</Button>
                        {panel.id === appointment.id && panel.kind === 'actions' ? (
                          <RequestActionsPanel appointment={appointment} members={members} services={serviceOptions} onCancel={() => setPanel({ id: '', kind: '' })}
                            onDone={async (message) => { setPanel({ id: '', kind: '' }); setDecisionNote(message); await loadData(); }} />
                        ) : null}
                      </>
                    ) : null}
                    {allocation.v2 ? (
                      <>
                        <Button size="sm" variant="outline" data-testid="pro-agenda-why" aria-expanded={panel.id === appointment.id && panel.kind === 'why'} onClick={() => setPanel(panel.id === appointment.id && panel.kind === 'why' ? { id: '', kind: '' } : { id: appointment.id, kind: 'why' })}>{t('pro:allocation.why_button', 'Pourquoi cette personne ?')}</Button>
                        {panel.id === appointment.id && panel.kind === 'why' ? <AllocationWhyPanel appointmentId={appointment.id} /> : null}
                      </>
                    ) : null}
                    {!allocation.v2 && appointment.awaitingDecision && new Date(appointment.startAt || appointment.start_at).getTime() > Date.now() ? (
                      <>
                        <Button size="sm" data-testid="pro-agenda-accept" onClick={() => decide(appointment.id, 'ACCEPT', appointment.startAt || appointment.start_at)} disabled={updatingId === appointment.id}>{t('pro:appointments.accept', 'Accepter la demande')}</Button>
                        <Button size="sm" variant="outline" data-testid="pro-agenda-refuse" aria-expanded={refusingId === appointment.id} onClick={() => setRefusingId(refusingId === appointment.id ? '' : appointment.id)} disabled={updatingId === appointment.id}>{t('pro:appointments.refuse', 'Refuser la demande')}</Button>
                        {refusingId === appointment.id ? (
                          <RefusalPanel busy={updatingId === appointment.id} onCancel={() => setRefusingId('')}
                            onConfirm={(code) => decide(appointment.id, 'REFUSE', appointment.startAt || appointment.start_at, code)} />
                        ) : null}
                      </>
                    ) : null}
                    <Button asChild size="sm" variant="outline"><Link to={`/pro/appointments/${encodeURIComponent(appointment.id)}`} data-testid="pro-agenda-detail">{t('pro:appointments.details', 'Détails')}</Link></Button>
                    {/* PKG-4 / B09: attendance only once the appointment has started (the API refuses earlier) */}
                    {!['done', 'no_show', 'cancelled', 'requested', 'refused', 'expired'].includes(appointment.status) && new Date(appointment.startAt || appointment.start_at).getTime() <= Date.now() ? (
                      <>
                        <Button size="sm" variant="outline" data-testid="pro-agenda-attended" onClick={() => updateStatus(appointment.id, 'done')} disabled={updatingId === appointment.id}>
                          {updatingId === appointment.id ? <Loader2 className="me-1 h-4 w-4 animate-spin" /> : <CheckCircle className="me-1 h-4 w-4" />}
                          {t('pro:appointments.attended', 'Présent·e')}
                        </Button>
                        <Button size="sm" variant="outline" data-testid="pro-agenda-no-show" onClick={() => updateStatus(appointment.id, 'no_show')} disabled={updatingId === appointment.id}>{t('pro:appointments.no_show', 'Absent·e')}</Button>
                      </>
                    ) : null}

                    {/* a past appointment is marked « venu » / « absent », not cancelled */}
                    {!['cancelled', 'done', 'no_show', 'refused', 'expired'].includes(appointment.status) && new Date(appointment.startAt || appointment.start_at).getTime() > Date.now() ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => updateStatus(appointment.id, 'cancelled')}
                        disabled={updatingId === appointment.id}
                      >
                        {updatingId === appointment.id ? <Loader2 className="me-1 h-4 w-4 animate-spin" /> : <XCircle className="me-1 h-4 w-4" />}
                        {t('pro:appointments.cancel', 'Annuler')}
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
