import logger from '../../_utils/logger.js';
// @ts-nocheck
import { db } from '../../../src/db/index.js';
import { ProUser, Invitation, ProProfile } from '../../../src/db/schema.js';
import { eq, desc, isNull, sql, and, inArray } from 'drizzle-orm';
import { memberDisplayLabel } from '../../_utils/member-label.js';
import { logProAudit } from '../../_utils/auth.js';
import { AUTH_ROLE, requireProRole, requireProStructureContext } from '../../_utils/auth.js';
import { createNotification } from './notifications.js';
import { invitationsWithRevokedSender } from '../../_utils/invite-token.js';
import { handOverAll, handoverNotice } from '../../_services/pro-cases.js';
import { handOverProposals } from '../../_services/referrals.js';
import { endReferentsForDeparture, tellPersonReferentEnded } from '../../_services/dossier-referent.js';
import { endSelectionsForDeparture } from '../../_services/orientation-basket-lifecycle.js';   // R12 P8-SEL
import { clientIp } from '../../_utils/client-ip.js';
import { withProRateLimit } from '../../_utils/pro-rate-limit.js';
import { endOrgLinksForMember } from '../../_services/pro-org.js';
// PKG-4 / D3: a structure can only grant its own roles. SUPERADMIN is a platform role and is never assignable from a structure's team screen (privilege escalation).
const VALID_ROLES = ['PRO', 'STRUCTURE_ADMIN'];

/**
 * Team Management API (Admin-only)
 *
 * GET    /api/pro/team?page=1&limit=20 — List users + invitations (paginated)
 * PATCH  /api/pro/team                 — Update user role
 * DELETE /api/pro/team?userId=xxx      — Disable user
 */
async function handler(/** @type {import('../../_utils/http-types').ApiRequest} */ req, /** @type {import('../../_utils/http-types').ApiResponse} */ res) {
    const proCtx = requireProStructureContext(req, res);
    if (!proCtx) return;

    const { structureId, userId } = proCtx;

    try {
        // ── GET: List team with pagination ──
        if (req.method === 'GET') {
            const url = new URL(req.url || '/', `https://${req.headers?.host || 'localhost'}`);
            const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
            const limit = Math.min(50, Math.max(1, parseInt(url.searchParams.get('limit') || '20', 10)));
            const skip = (page - 1) * limit;

            const [users, totalRes] = await Promise.all([
                db.query.ProUser.findMany({
                    where: eq(ProUser.structureId, structureId),
                    columns: { id: true, email: true, role: true, status: true, canManageSchedule: true, createdAt: true, mfa_enabled: true },   // R42-A08: who still needs an enrolment invitation (never the seed)
                    orderBy: [desc(ProUser.createdAt)],
                    limit: limit,
                    offset: skip,
                }),
                db.select({ count: sql`count(*)` }).from(ProUser).where(eq(ProUser.structureId, structureId))
            ]);
            const total = Number(totalRes[0].count);
            // 02/12/2026: each member carries their label (display name, else « Membre xxxx »); the screens never name a member by the login e-mail,
            // which stays in `email` for the administrator's account management only (shown as « Adresse de connexion »)
            const profiles = users.length ? await db.select({ proUserId: ProProfile.proUserId, displayName: ProProfile.displayName }).from(ProProfile)
                .where(inArray(ProProfile.proUserId, users.map((u) => u.id))).catch(() => []) : [];
            const names = new Map(profiles.map((p) => [p.proUserId, p.displayName]));
            const labelled = users.map((u) => ({ ...u, displayName: names.get(u.id) || null, label: memberDisplayLabel({ id: u.id, displayName: names.get(u.id) }) }));

            const invitations = await db.query.Invitation.findMany({
                where: and(eq(Invitation.structureId, structureId), isNull(Invitation.used_at)),
                columns: {
                  id: true,
                  email: true,
                  role: true,
                  expires_at: true,
                  createdAt: true,
                },
                orderBy: [desc(Invitation.createdAt)],
                limit: 50,   // R18: older pending invitations stayed invisible (and uncancellable) beyond 10
            });
            // R20: an invitation whose sender is no longer an administrator cannot be redeemed; the page says so (« Relancer » by a current administrator revives it)
            const revoked = await invitationsWithRevokedSender(db, invitations.map((i) => i.id));

            return res.status(200).json({
                users: labelled,
                invitations: invitations.map((i) => ({ ...i, senderRevoked: revoked.has(i.id) })),
                pagination: {
                    page,
                    limit,
                    total,
                    totalPages: Math.ceil(total / limit),
                },
            });
        }

        // ── PATCH: Update user role ──
        if (req.method === 'PATCH' && req.body?.reactivate === true) {
            // PKG-4 / E03: bring back a disabled member of the same structure (role unchanged; cases are NOT given back automatically)
            const targetUserId = String(req.body?.targetUserId || '');
            const rows = await db.update(ProUser).set({ status: 'active' }).where(and(eq(ProUser.id, targetUserId), eq(ProUser.structureId, structureId), eq(ProUser.status, 'disabled'))).returning({ id: ProUser.id });
            if (!rows.length) return res.status(404).json({ error: 'Membre désactivé introuvable dans cette structure.' });
            await logProAudit('USER_REACTIVATED', userId, structureId, { targetUserId }, clientIp(req));
            return res.status(200).json({ ok: true });
        }

        if (req.method === 'PATCH' && typeof req.body?.canManageSchedule === 'boolean') {
            // R24 (owner decision R18.5): the administrator explicitly delegates (or withdraws) the structure's schedule — opening hours, closures, the other
            // members' absences — to an active member of the SAME structure. Administrators have it by their role; a platform account is never touched here.
            const targetUserId = String(req.body?.targetUserId || '');
            const grant = req.body.canManageSchedule;
            const rows = await db.update(ProUser).set({ canManageSchedule: grant })
                .where(and(eq(ProUser.id, targetUserId), eq(ProUser.structureId, structureId), eq(ProUser.role, 'PRO'), eq(ProUser.status, 'active')))
                .returning({ id: ProUser.id });
            if (!rows.length) return res.status(404).json({ error: 'Membre actif introuvable dans cette structure.' });
            await logProAudit(grant ? 'SCHEDULE_DELEGATION_GRANTED' : 'SCHEDULE_DELEGATION_WITHDRAWN', userId, structureId, { targetUserId }, clientIp(req));
            await createNotification({
                userId: targetUserId, structureId, type: 'team_role_change',
                title: grant ? 'Gestion du planning confiée' : 'Gestion du planning retirée',
                message: grant ? 'Vous pouvez désormais modifier les horaires d’ouverture de la structure et les absences de l’équipe.' : 'Vous ne gérez plus les horaires d’ouverture ni les absences de vos collègues ; vos propres absences restent modifiables.',
                metadata: { canManageSchedule: grant, changedBy: userId },
            }).catch(() => {});
            return res.status(200).json({ ok: true, canManageSchedule: grant });
        }

        if (req.method === 'PATCH') {
            const { targetUserId, role } = req.body || {};

            if (!targetUserId || !role) {
                return res.status(400).json({ error: 'targetUserId et role requis.' });
            }

            if (!VALID_ROLES.includes(role)) {
                return res.status(400).json({
                    error: `Rôle invalide. Valeurs acceptées: ${VALID_ROLES.join(', ')}`,
                });
            }

            if (targetUserId === userId) {
                return res.status(400).json({ error: 'Impossible de modifier son propre rôle.' });
            }

            // Verify target user belongs to same structure
            const targetUser = await db.query.ProUser.findFirst({
                where: and(eq(ProUser.id, targetUserId), eq(ProUser.structureId, structureId))
            });

            if (!targetUser) {
                return res.status(404).json({ error: 'Utilisateur introuvable dans cette structure.' });
            }
            if (!VALID_ROLES.includes(targetUser.role)) {
                return res.status(403).json({ error: 'Ce compte ne peut pas être modifié depuis l’équipe de la structure.' });
            }

            const previousRole = targetUser.role;

            await db.update(ProUser)
                .set({ role })
                .where(eq(ProUser.id, targetUserId));

            // Audit
            await logProAudit('USER_ROLE_CHANGED', userId, structureId, {
                targetUserId,
                previousRole,
                newRole: role,
            }, clientIp(req));

            // Notify target user
            await createNotification({
                userId: targetUserId,
                structureId,
                type: 'team_role_change',
                title: 'Votre rôle a été modifié',
                message: `Votre rôle a été changé de ${previousRole} à ${role}.`,
                metadata: { previousRole, newRole: role, changedBy: userId },
            });

            return res.status(200).json({
                ok: true,
                targetUserId,
                previousRole,
                newRole: role,
            });
        }

        // ── DELETE: Disable user ──
        if (req.method === 'DELETE') {
            const url = new URL(req.url || '/', `https://${req.headers?.host || 'localhost'}`);
            const targetUserId = url.searchParams.get('userId') || req.query?.userId;

            if (!targetUserId) {
                return res.status(400).json({ error: 'userId requis.' });
            }

            if (targetUserId === userId) {
                return res.status(400).json({ error: 'Impossible de se désactiver soi-même.' });
            }

            const targetUser = await db.query.ProUser.findFirst({
                where: and(eq(ProUser.id, targetUserId), eq(ProUser.structureId, structureId))
            });

            if (!targetUser) {
                return res.status(404).json({ error: 'Utilisateur introuvable.' });
            }
            // R12 (E03): like the role change, only the structure's own roles are managed here (a platform account is never disabled from a team screen)
            if (!VALID_ROLES.includes(targetUser.role)) {
                return res.status(403).json({ error: 'Ce compte ne peut pas être modifié depuis l’équipe de la structure.' });
            }

            // PKG-4 / R12 E03 → AUD-006 (R11 phase B): departure (or suspension) never orphans a case and never TRANSFERS one — the account loses access at once
            // (requireProAuth re-reads the status on every request) and each open case it held gets a hand-over task for the manager doing the departure, who
            // reassigns explicitly (api/_services/casework-tasks.js handoverTasksForDeparture). The successor still takes the appointments and pending proposals.
            const successorUserId = String(url.searchParams.get('successorUserId') || req.query?.successorUserId || '') || null;
            const badSuccessor = () => res.status(400).json({ error: 'Le successeur doit être un autre membre actif de la structure.' });
            if (successorUserId === targetUserId) return badSuccessor();
            // R12 (E03): disable + hand-over in ONE transaction — the successor is locked and re-checked inside it (a successor disabled at the same moment cannot
            // receive the cases), and a failure leaves the member active with their cases (never a disabled member still holding them)
            let movedAppointments = { toSuccessor: 0, toStructure: 0 };
            let movedProposals = 0;
            let outlookLinksErased = 0;
            /** @type {any[]} */
            let endedReferents = [];
            let orgLinksEnded = { memberships: 0, functions: 0 };
            const movedCases = await db.transaction(async (tx) => {
                if (successorUserId) {
                    const [successor] = await tx.select({ id: ProUser.id }).from(ProUser)
                        .where(and(eq(ProUser.id, successorUserId), eq(ProUser.structureId, structureId), eq(ProUser.status, 'active'))).for('update');
                    if (!successor) return null;
                }
                // R18: the departure also ENDS the member's sessions — a later reactivation must not revive a token issued before it (8 h + refresh grace)
                await tx.update(ProUser).set({ status: 'disabled', sessionsValidAfter: sql`NOW()` }).where(and(eq(ProUser.id, targetUserId), eq(ProUser.structureId, structureId)));
                // A03: the member's Outlook link (refresh token, access token, Outlook address) leaves with them, in the same transaction. Nothing in the code
                // revokes a token at Microsoft: the stored copy is deleted, so ADA can no longer read that calendar (the count goes to the audit row).
                outlookLinksErased = (await tx.execute(sql`DELETE FROM "ProOutlookToken" WHERE "userId" = ${targetUserId}`)).rowCount ?? 0;
                const cases = await handOverAll(targetUserId, successorUserId, { userId, structureId, role: req.user?.role }, /** @type {any} */ (tx), { notice: false });
                // G6: the referral proposals the member made and the person has not answered yet follow the cases (same transaction) — otherwise the
                // person's « accept » is refused (SENDER_GONE) and the proposal waits for ever
                movedProposals = await handOverProposals(targetUserId, successorUserId, { userId, structureId, role: req.user?.role }, /** @type {any} */ (tx));
                // M2 / G5: the member's « référent de parcours » roles END (same transaction) — the successor does not inherit a role the person agreed
                // to for someone else; the successor may volunteer and the person decides again
                endedReferents = await endReferentsForDeparture(/** @type {any} */ (tx), targetUserId, structureId);
                // R12 P8-SEL (owner 02/12/2026): the member's individual selections have no purpose left (RESOURCE collections and linked ones stay)
                await endSelectionsForDeparture(/** @type {any} */ (tx), targetUserId, structureId);
                // R11-P (addendum 02 §5): the internal organisation ends too — unit memberships, replacement assignments held, functions (allocation side;
                // a replacement never moves a case file). No-op without migration 0066.
                orgLinksEnded = await endOrgLinksForMember(/** @type {any} */ (tx), structureId, targetUserId);
                // R47 (R12 « no orphans »): the member's future appointments and pending requests are not left on a disabled account — they go to the
                // successor when that person is free at that time, otherwise to the structure (unassigned: any member may decide, the administrator reassigns)
                const moved = await tx.execute(sql`UPDATE "ProAppointment" a SET "createdByProUserId" = CASE WHEN ${successorUserId}::text IS NOT NULL AND NOT EXISTS (
                        SELECT 1 FROM "ProAppointment" b WHERE b."createdByProUserId" = ${successorUserId}::text AND b.id <> a.id AND b.status IN ('booked', 'requested', 'confirmed', 'clarification_requested', 'alternative_proposed', 'reassignment_proposed', 'offered')
                          AND b."startAt" < a."endAt" AND b."endAt" > a."startAt") THEN ${successorUserId}::text ELSE NULL END, "updatedAt" = NOW()
                    WHERE a."structureId" = ${structureId} AND a."createdByProUserId" = ${targetUserId} AND a.status IN ('booked', 'requested', 'confirmed', 'clarification_requested', 'alternative_proposed', 'reassignment_proposed', 'offered') AND a."endAt" > NOW()
                    RETURNING a."createdByProUserId" AS "to"`);
                const rows = moved.rows || [];
                movedAppointments = { toSuccessor: rows.filter((r) => r.to).length, toStructure: rows.filter((r) => !r.to).length };
                return cases;
            });
            if (movedCases === null) return badSuccessor();
            await handoverNotice(userId, structureId, movedCases);   // AUD-006: the manager is reminded of the hand-over tasks (in-app)
            await tellPersonReferentEnded(endedReferents).catch(() => { });

            await logProAudit('USER_DISABLED', userId, structureId, {
                targetUserId, successorUserId, movedCases, movedProposals, appointmentsToSuccessor: movedAppointments.toSuccessor, appointmentsToStructure: movedAppointments.toStructure, outlookLinksErased,
                orgMembershipsEnded: orgLinksEnded.memberships, orgFunctionsEnded: orgLinksEnded.functions,
            }, clientIp(req));

            return res.status(200).json({ ok: true, movedCases: 0, handoverTasks: movedCases, movedProposals, movedAppointments, successorUserId });
        }

        return res.status(405).json({ error: 'Méthode non autorisée' });
    } catch (error) {
        logger.error({ err: error }, '[Team] Erreur');
        return res.status(500).json({ error: 'Erreur interne.' });
    }
}

// A23: tenant read / write quota, after authentication (api/_utils/pro-rate-limit.js)
export default requireProRole(withProRateLimit('pro.team', handler), [AUTH_ROLE.STRUCTURE_ADMIN, AUTH_ROLE.SUPERADMIN]);
