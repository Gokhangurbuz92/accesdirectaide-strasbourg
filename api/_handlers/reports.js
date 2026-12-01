// @ts-nocheck
import logger from '../_utils/logger.js';
import crypto from 'node:crypto';
import { db } from '../../src/db/index.js';
import * as schema from '../../src/db/schema.js';
import { and, eq, desc, count, like, notLike, or } from 'drizzle-orm';
import { checkRateLimit, getClientIp, getRateLimitStatus } from '../_utils/rateLimit.js';
import { adminGate } from '../_utils/admin-gate.js';
import { isFeatureOn } from '../_services/feature-flags.js';
import { LEGACY_DISPOSITIF_PREFIX, contentTypeSchema, dispositifReportKind, dispositifReportRow, forgetContentTypeSchema, isEnumValueRefusal } from '../_utils/schema-features.js';

// Valid content types and reasons (matching DB schema enums). P19: DISPOSITIF is the 0051 value — on a database without it a DISPOSITIF report is filed
// as before 0051 (AIDE + « dispositif:<id> ») and the DISPOSITIF filter finds both forms.
const VALID_CONTENT_TYPES = ['AIDE', 'DEMARCHE', 'STRUCTURE', 'ACTUALITE', 'DISPOSITIF'];
const LEGACY_DISPOSITIF_PATTERN = `${LEGACY_DISPOSITIF_PREFIX}%`;

/**
 * the filter of one content type: DISPOSITIF = the 0051 rows (when the database has the value) OR the AIDE rows whose target is « dispositif:… »;
 * AIDE = the AIDE rows that are not dispositif reports filed before 0051
 * @param {string} contentType @param {{ dispositif: boolean }} f
 */
function contentTypeCondition(contentType, f) {
    const legacy = and(eq(schema.ContentReport.contentType, 'AIDE'), like(schema.ContentReport.contentId, LEGACY_DISPOSITIF_PATTERN));
    if (contentType === 'DISPOSITIF') return f.dispositif ? or(eq(schema.ContentReport.contentType, 'DISPOSITIF'), legacy) : legacy;
    if (contentType === 'AIDE') return and(eq(schema.ContentReport.contentType, 'AIDE'), notLike(schema.ContentReport.contentId, LEGACY_DISPOSITIF_PATTERN));
    // @ts-ignore
    return eq(schema.ContentReport.contentType, contentType);
}
const VALID_REASONS = ['LIEN_MORT', 'HORAIRES_FAUX', 'INFO_FAUSSE', 'INFO_OBSOLETE', 'AUTRE'];
const VALID_STATUSES = ['NEW', 'IN_PROGRESS', 'FIXED', 'REJECTED'];
/** R11-E2: reasons that question the official content itself (a wrong place schedule is handled on the place's own record) */
const CORRECTION_REASONS = ['INFO_FAUSSE', 'INFO_OBSOLETE', 'LIEN_MORT'];

/**
 * POST /api/reports - Create a new content report
 * GET /api/reports - List reports (admin only)
 * PUT /api/reports/:id - Update report status (admin only)
 */
/**
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
export default async function handler(req, res) {
    const log = logger.child({ handler: 'reports' });

    try {
        // POST - Create new report (public endpoint)
        if (req.method === 'POST') {
            // PKG-5 / P19: abuse limits and the administrator kill switch apply to public reports
            if (!(await isFeatureOn('PUBLIC_FEEDBACK'))) return res.status(503).json({ error: 'FEATURE_DISABLED', message: 'Les signalements sont momentanément fermés.' });
            const rl = await checkRateLimit('FEEDBACK', getClientIp(req));
            if (!rl.allowed) return res.status(getRateLimitStatus(rl)).json(rl.error || { error: 'Too many requests' });
            const { contentType, contentId, reason, message, pageUrl, reporterEmail } = req.body || {};

            // Validation
            if (!contentType || !VALID_CONTENT_TYPES.includes(contentType)) {
                return res.status(400).json({
                    error: 'Invalid or missing contentType',
                    validTypes: VALID_CONTENT_TYPES
                });
            }

            if (!contentId || typeof contentId !== 'string') {
                return res.status(400).json({ error: 'contentId is required and must be a string' });
            }

            if (!reason || !VALID_REASONS.includes(reason)) {
                return res.status(400).json({
                    error: 'Invalid or missing reason',
                    validReasons: VALID_REASONS
                });
            }

            // Optional fields validation
            if (message && typeof message !== 'string') {
                return res.status(400).json({ error: 'message must be a string' });
            }

            if (reporterEmail && typeof reporterEmail !== 'string') {
                return res.status(400).json({ error: 'reporterEmail must be a string' });
            }

            // Basic email validation if provided
            if (reporterEmail && !reporterEmail.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)) {
                return res.status(400).json({ error: 'reporterEmail must be a valid email address' });
            }

            const place = contentType === 'DISPOSITIF' ? dispositifReportRow(await contentTypeSchema(db), contentId) : { contentType, contentId };
            const insert = (/** @type {{ contentType: string, contentId: string }} */ where) => db.insert(schema.ContentReport).values({
                id: crypto.randomUUID(),
                // @ts-ignore
                ...where,
                reason,
                message: message || null,
                pageUrl: pageUrl || null,
                reporterEmail: reporterEmail || null,
                status: 'NEW'
            }).returning();
            let report;
            try {
                [report] = await insert(place);
            } catch (e) {
                // 0051 rolled back within the cache delay: file the report in the pre-0051 form instead of losing it
                if (place.contentType !== 'DISPOSITIF' || !isEnumValueRefusal(e)) throw e;
                forgetContentTypeSchema(db);
                [report] = await insert(dispositifReportRow({ dispositif: false }, place.contentId));
            }

            log.info({
                msg: 'Content report created',
                reportId: report.id,
                contentType: report.contentType,
                contentId: report.contentId,
                reason
            });

            return res.status(201).json({
                success: true,
                reportId: report.id,
                message: 'Signalement enregistré avec succès'
            });
        }

        // GET - List reports (admin only)
        if (req.method === 'GET') {
            // PKG-5 / P19: triage is for named administrator sessions (req.user was never set: triage always answered 401)
            // R41-K F2: a report carries the reporter's e-mail and free-text message — personal data, MFA session only (like a write)
            if (!(await adminGate(req, res, { write: true }))) return;

            const url = new URL(req.url, `https://${req.headers.host}`);
            // R11-E2 (D3 §19 correction requests): the history of one report — every triage decision from the administration journal (who, when, from, to, note)
            const historyOf = url.searchParams.get('history');
            if (historyOf) {
                const rows = await db.select({ action: schema.AuditLog.action, actor: schema.AuditLog.actor, details: schema.AuditLog.details, createdAt: schema.AuditLog.timestamp })
                    .from(schema.AuditLog).where(and(eq(schema.AuditLog.entity, 'ContentReport'), eq(schema.AuditLog.entity_id, historyOf))).orderBy(schema.AuditLog.timestamp).limit(200);
                const [report] = await db.select({ id: schema.ContentReport.id, status: schema.ContentReport.status, createdAt: schema.ContentReport.createdAt }).from(schema.ContentReport).where(eq(schema.ContentReport.id, historyOf));
                if (!report) return res.status(404).json({ error: 'Report not found' });
                return res.status(200).json({ report, history: [{ at: report.createdAt, action: 'CONTENT_REPORT_FILED', to: 'NEW' },
                    ...rows.map((r) => ({ at: r.createdAt, action: r.action, actor: r.actor, from: r.details?.from ?? null, to: r.details?.to ?? null, note: r.details?.note ?? null, reviewItemId: r.details?.reviewItemId ?? null }))] });
            }
            const status = url.searchParams.get('status');
            const contentType = url.searchParams.get('contentType');
            // R41-K F2: bounded pages (the page size was uncapped)
            const pageRaw = parseInt(url.searchParams.get('page') || '1', 10);
            const limitRaw = parseInt(url.searchParams.get('limit') || '50', 10);
            const page = Number.isFinite(pageRaw) ? Math.max(pageRaw, 1) : 1;
            const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 50;

            // Build filters
            const where = {};
            if (status && VALID_STATUSES.includes(status)) {
                where.status = status;
            }
            if (contentType && VALID_CONTENT_TYPES.includes(contentType)) {
                where.contentType = contentType;
            }

            // Fetch reports with pagination
            let conditions = undefined;
            if (Object.keys(where).length > 0) {
               const conditionArr = [];
               if (where.status) conditionArr.push(eq(schema.ContentReport.status, where.status));
               if (where.contentType) conditionArr.push(contentTypeCondition(where.contentType, where.contentType === 'DISPOSITIF' ? await contentTypeSchema(db) : { dispositif: false }));

               conditions = conditionArr.length === 1 ? conditionArr[0] : and(...conditionArr);
            }

            const [reports, totalRes] = await Promise.all([
                db.query.ContentReport.findMany({
                    where: conditions,
                    orderBy: [desc(schema.ContentReport.createdAt)],
                    offset: (page - 1) * limit,
                    limit: limit
                }),
                db.select({ count: count() }).from(schema.ContentReport).where(conditions)
            ]);
            const total = Number(totalRes[0].count);

            return res.status(200).json({
                // P19: kind / target / legacyDispositif say what a row is about, whichever form it was filed in (contentType / contentId stay as stored)
                reports: reports.map((r) => ({ ...r, ...dispositifReportKind(r) })),
                pagination: {
                    page,
                    limit,
                    total,
                    totalPages: Math.ceil(total / limit)
                }
            });
        }

        // PUT - Update report status (admin only)
        if (req.method === 'PUT') {
            const admin = await adminGate(req, res, { write: true });
            if (!admin) return;

            const url = new URL(req.url, `https://${req.headers.host}`);
            const reportId = url.searchParams.get('id');
            const { status } = req.body || {};

            if (!reportId) {
                return res.status(400).json({ error: 'Report ID is required' });
            }

            if (!status || !VALID_STATUSES.includes(status)) {
                return res.status(400).json({
                    error: 'Invalid or missing status',
                    validStatuses: VALID_STATUSES
                });
            }

            // Update the report — owner LAB audit: the triage decision is in the administration journal too, in the same transaction (it was only a log line)
            const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
            const report = await db.transaction(async (tx) => {
                const [before] = await tx.select({ status: schema.ContentReport.status }).from(schema.ContentReport).where(eq(schema.ContentReport.id, reportId)).for('update');
                if (!before) return null;
                const [row] = await tx.update(schema.ContentReport).set({ status }).where(eq(schema.ContentReport.id, reportId)).returning();
                // R11-E2: a report taken in hand about the official content of an aide / démarche / dispositif asks the source chain's reviewers to re-read it
                // (CORRECTION_REQUEST in the review queue; the record changes only through the verification chain, never from the report text)
                let reviewItemId = null;
                if (status === 'IN_PROGRESS' && CORRECTION_REASONS.includes(row.reason) && ['AIDE', 'DEMARCHE', 'DISPOSITIF'].includes(row.contentType)) {
                    const { enqueue, REASONS } = await import('../_services/verification/source-quality.js');
                    reviewItemId = await enqueue(tx, { entityType: row.contentType.toLowerCase(), entityId: row.contentId, reason: REASONS.CORRECTION_REQUEST, severity: 'P2', facts: { reportId: row.id },
                        details: { reportId: row.id, reportReason: row.reason, notice: 'Signalement d’erreur pris en charge : relire la fiche depuis sa source officielle. Le texte du signalement n’est jamais repris tel quel.' } });
                }
                await tx.insert(schema.AuditLog).values({ action: `CONTENT_REPORT_${status}`, actor: admin.email, actor_id: admin.email, entity: 'ContentReport', entity_id: reportId,
                    details: { from: before.status, to: status, contentType: row.contentType, contentId: row.contentId, ...(note ? { note } : {}), ...(reviewItemId ? { reviewItemId } : {}) }, ip_hash: 'ADMIN_MFA' });
                return row;
            });
            if (!report) {
                 return res.status(404).json({ error: 'Report not found' });
            }

            log.info({
                msg: 'Content report updated',
                reportId: report.id,
                newStatus: status,
                updatedBy: admin.email
            });

            return res.status(200).json({
                success: true,
                report
            });
        }

        // Method not allowed
        return res.status(405).json({ error: 'Method not allowed' });

    } catch (error) {
        // @ts-ignore
        log.error({ msg: 'Reports handler error', error: error.message, stack: error.stack });
        try {
           const Sentry = (await import('../_utils/sentry.js')).default;
           Sentry.captureException(error);
         } catch { /* Sentry may not be available in all environments */ }

        return res.status(500).json({
            error: 'Internal server error',
            // @ts-ignore
            message: process.env.NODE_ENV === 'production' ? 'An error occurred' : error.message
        });
    }
}
