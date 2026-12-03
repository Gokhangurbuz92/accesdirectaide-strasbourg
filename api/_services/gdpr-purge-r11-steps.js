// @ts-nocheck
/**
 * R11 opening review (03/12/2026) — the purge steps of two R11 structure records whose durations CR-01 DECIDED on 01/12/2026 but which had no retention key
 * and no step (AIPD_PRO_WORKSPACE_V2_FINAL_FR.md § 7, AIPD_PRO_COLLECTIVE_ACTIONS_FINAL_FR.md § 7):
 *   - pro.workspace_v2 (CR-01 C2, 08 § 3 T44): an ended unit membership (OrgUnitMember) or occupational function (ProUserFunction) is deleted 365 days after
 *     its end (validTo). The right itself ends at validTo (read paths filter on it); only the history row is kept, for security and proof, then deleted.
 *   - pro.collective_actions (CR-01 C8, 08 § 3 T50 « personnel 365 j, agrégats 3 ans »): the session meta kept in Structure.settings_json.collectiveActions
 *     [<itemId>] — responsible members, creator, the member who recorded attendance, the series label — is MINIMISED 365 days after the end of the session
 *     to { v, programmeCode, registrationMode, endedOn, attendance counts }; that anonymous aggregate is removed 3 years after its end day.
 * Durations: api/_services/retention-policy.js (ORG_HISTORY_ENDED_DAYS, COLLECTIVE_ACTION_META_DAYS, COLLECTIVE_AGGREGATE_DAYS). Like every step of
 * api/_handlers/cron/gdpr-purge.js these are a DRY RUN (counts only) until the controller records each one in `approvedSteps` (dry run read, backup verified,
 * and — structure records — the written basis agreed with the structure: sharedController) and the operator lists it in GDPR_PURGE_APPROVED_STEPS.
 * A database without the tables (0066 for the organisation, 0053 for AcademyItem) skips the step (skipped_steps). Built by a factory (no import cycle):
 * gdpr-purge.js passes its legal-hold SQL. ALIASES: heldSql uses « h » in its own subquery — the rows here use « m », « s », « e », « i ».
 */
import { sql } from 'drizzle-orm';

const SHARED = 'structure records (the structure is controller, ADA processor under art. 28 — CR-01 C2 / C8; contract: conditions-structures v12 role 3, art. 28(3) — annex 2B is the art. 26 orientation annex)';
const isoDay = (/** @type {Date} */ d) => d.toISOString().slice(0, 10);

/**
 * @param {{ heldSql: (...ids: any[]) => any }} h
 * @returns {import('../_handlers/cron/gdpr-purge.js').PurgeStep[]}
 */
export function r11OrgSteps({ heldSql }) {
  const n = async (db, q) => Number(((await db.execute(q))?.rows || [])[0]?.n ?? 0);
  const rc = (r) => Number(r?.rowCount ?? r?.rows?.length ?? 0);

  // ── pro.workspace_v2: ended memberships and functions ────────────────────────────────────────────────────────────────────────────────────────
  const endedWhere = (ctx) => sql`m."validTo" IS NOT NULL AND m."validTo" < ${ctx.cutoff('ORG_HISTORY_ENDED_DAYS')} AND NOT ${heldSql(sql`m.id`, sql`m."structureId"`, sql`m."proUserId"`)}`;
  const ended = (table) => ({
    count: (db, ctx) => n(db, sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)} m WHERE ${endedWhere(ctx)}`),
    run: async (db, ctx) => rc(await db.execute(sql`DELETE FROM ${sql.identifier(table)} m WHERE ${endedWhere(ctx)}`)),
  });

  // ── pro.collective_actions: the session meta of a structure ──────────────────────────────────────────────────────────────────────────────────
  const ts = (expr) => sql`(CASE WHEN ${expr} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' THEN (${expr})::timestamptz END)`;
  /** the end of the session: its event page (end, cancellation, start, else its last change for a draft never dated); without a page (deleted after 365
   * days by academyEventsEndedDeleted, or never created) the latest date the meta itself carries */
  const endOf = sql`COALESCE(i."endsAt"::timestamptz, i."cancelledAt"::timestamptz, i."startsAt"::timestamptz, i."updatedAt"::timestamptz,
    ${ts(sql`e.v->'attendance'->>'recordedAt'`)}, ${ts(sql`e.v->>'createdAt'`)})`;
  const entries = sql`CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(s.settings_json->'collectiveActions') = 'object' THEN s.settings_json->'collectiveActions' ELSE '{}'::jsonb END) AS e(k, v)`;
  /** entries not yet minimised (no endedOn) whose session ended before the cutoff; never under a legal hold on the structure or the session. Columns id, k, ended. */
  const metaDue = (ctx) => sql`SELECT s.id, e.k, ${endOf} AS ended FROM "Structure" s ${entries} LEFT JOIN "AcademyItem" i ON i.id = e.k
    WHERE jsonb_typeof(e.v) = 'object' AND NOT (e.v ? 'endedOn') AND ${endOf} < ${ctx.cutoff('COLLECTIVE_ACTION_META_DAYS')} AND NOT ${heldSql(sql`s.id`, sql`e.k`)}`;
  /** the minimised entry: codes and counts only — no member id, no free label */
  const minimised = (v, endedExpr) => sql`jsonb_strip_nulls(jsonb_build_object('v', ${v}->'v', 'programmeCode', ${v}->'programmeCode', 'registrationMode', ${v}->'registrationMode',
    'endedOn', to_char(${endedExpr} AT TIME ZONE 'UTC', 'YYYY-MM-DD'),
    'attendance', CASE WHEN jsonb_typeof(${v}->'attendance') = 'object' THEN jsonb_build_object('registeredAttended', ${v}->'attendance'->'registeredAttended',
      'noShow', ${v}->'attendance'->'noShow', 'walkIn', ${v}->'attendance'->'walkIn') END))`;
  /** minimised entries whose end day is before the first day kept (calendar days, UTC), never under a legal hold. Columns id, k. */
  const aggregateDue = (cutDay) => sql`SELECT s.id, e.k FROM "Structure" s ${entries}
    WHERE jsonb_typeof(e.v) = 'object' AND e.v->>'endedOn' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND e.v->>'endedOn' < ${cutDay} AND NOT ${heldSql(sql`s.id`, sql`e.k`)}`;

  return [
    // 18i–18j. CR-01 C2 (décision du responsable 01/12/2026; AIPD R11-2-P § 7) — an ended unit membership / occupational function, 365 days after validTo.
    //      Kept under a legal hold on the row, its structure or its member. Decided, not approved: dry run until its approvedSteps record.
    { id: 'orgUnitMembershipsEndedDeleted', summaryKey: 'org_unit_memberships_ended_deleted', ecode: 'C2', kind: 'delete', table: 'OrgUnitMember',
      durationKey: 'ORG_HISTORY_ENDED_DAYS', tables: ['OrgUnitMember', 'LegalHold'], sharedController: SHARED, ...ended('OrgUnitMember') },
    { id: 'proUserFunctionsEndedDeleted', summaryKey: 'pro_user_functions_ended_deleted', ecode: 'C2', kind: 'delete', table: 'ProUserFunction',
      durationKey: 'ORG_HISTORY_ENDED_DAYS', tables: ['ProUserFunction', 'LegalHold'], sharedController: SHARED, ...ended('ProUserFunction') },

    // 18k. CR-01 C8 (décision du responsable 01/12/2026; AIPD R11-2-X3 § 7) — the meta of a collective session, 365 days after the end of the session:
    //      minimised to codes and counts (endedOn kept as a day, for the 3-year rule below). Counts = entries minimised. Decided, not approved.
    { id: 'collectiveActionMetaMinimised', summaryKey: 'collective_action_meta_minimised', ecode: 'C8', kind: 'redact', table: 'Structure',
      durationKey: 'COLLECTIVE_ACTION_META_DAYS', tables: ['Structure', 'AcademyItem', 'LegalHold'], sharedController: SHARED,
      count: (db, ctx) => n(db, sql`SELECT count(*)::int AS n FROM (${metaDue(ctx)}) o`),
      run: async (db, ctx) => {
        const res = await db.execute(sql`WITH o AS (${metaDue(ctx)}),
          u AS (UPDATE "Structure" s SET settings_json = jsonb_set(s.settings_json, '{collectiveActions}', (SELECT jsonb_object_agg(x.key,
              CASE WHEN o2.k IS NULL THEN x.value ELSE ${minimised(sql`x.value`, sql`o2.ended`)} END)
            FROM jsonb_each(s.settings_json->'collectiveActions') x LEFT JOIN o o2 ON o2.id = s.id AND o2.k = x.key))
          FROM (SELECT id, count(*)::int AS n FROM o GROUP BY id) d WHERE s.id = d.id RETURNING d.n)
          SELECT COALESCE(sum(n), 0)::int AS n FROM u`);
        return Number(res?.rows?.[0]?.n ?? 0);
      } },

    // 18l. CR-01 C8 / 08 § 3 T50 (« agrégats 3 ans ») — a minimised session entry (anonymous counts) is removed 3 years after its end day. Decided, not approved.
    { id: 'collectiveActionAggregatesDeleted', summaryKey: 'collective_action_aggregates_deleted', ecode: 'C8', kind: 'redact', table: 'Structure',
      durationKey: 'COLLECTIVE_AGGREGATE_DAYS', tables: ['Structure', 'LegalHold'], sharedController: SHARED,
      count: (db, ctx) => n(db, sql`SELECT count(*)::int AS n FROM (${aggregateDue(isoDay(ctx.cutoff('COLLECTIVE_AGGREGATE_DAYS')))}) o`),
      run: async (db, ctx) => {
        const cutDay = isoDay(ctx.cutoff('COLLECTIVE_AGGREGATE_DAYS'));
        const res = await db.execute(sql`WITH o AS (${aggregateDue(cutDay)}),
          u AS (UPDATE "Structure" s SET settings_json = jsonb_set(s.settings_json, '{collectiveActions}', (SELECT COALESCE(jsonb_object_agg(x.key, x.value), '{}'::jsonb)
              FROM jsonb_each(s.settings_json->'collectiveActions') x WHERE NOT EXISTS (SELECT 1 FROM o o2 WHERE o2.id = s.id AND o2.k = x.key)))
          FROM (SELECT id, count(*)::int AS n FROM o GROUP BY id) d WHERE s.id = d.id RETURNING d.n)
          SELECT COALESCE(sum(n), 0)::int AS n FROM u`);
        return Number(res?.rows?.[0]?.n ?? 0);
      } },
  ];
}
