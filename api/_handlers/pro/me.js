import logger from '../../_utils/logger.js';
import { requireProAuth, requireProStructureContext, proMfaRequired } from '../../_utils/auth.js';
import { db } from '../../../src/db/index.js';
import { ProUser } from '../../../src/db/schema.js';
import { eq, and } from 'drizzle-orm';
import { withProRateLimit } from '../../_utils/pro-rate-limit.js';
import { proModuleStates } from '../../_utils/pro-modules.js';
import { structureTermsView } from '../../_services/structure-terms.js';
/**
 * @param {import('../../_utils/http-types').ApiRequest} req
 * @param {import('../../_utils/http-types').ApiResponse} res
 */

async function handler(req, res) {
    if (req.method !== 'GET') {
        return res.status(405).json({ error: "Method not allowed" });
    }

    try {
        const proCtx = requireProStructureContext(req, res);
        if (!proCtx) return;

        const user = await db.query.ProUser.findFirst({
            where: and(
                eq(ProUser.id, proCtx.userId),
                eq(ProUser.structureId, proCtx.structureId)
            ),
            with: { structure: true }
        });

        if (!user) {
            return res.status(404).json({ error: "User not found" });
        }

        // PKG-11 audit: an explicit allow-list — the former copy minus password_hash still sent mfa_secret (the TOTP seed) to the browser
        const safeUser = { id: user.id, email: user.email, role: user.role, status: user.status, structureId: user.structureId, notificationEmailEnabled: user.notificationEmailEnabled,
            notificationPrefs: user.notificationPrefs, mfa_enabled: user.mfa_enabled, createdAt: user.createdAt, updatedAt: user.updatedAt, structure: user.structure };

        // R12 (03/12/2026): whether the structure accepted the conditions-structures version in force (no database read while no new version is in
        // force); unknown (null) on a read error — the console then shows nothing and the role-3 writes stay refused by their own gate
        let structureTerms = null;
        try {
            const view = /** @type {Record<string, unknown>} */ (await structureTermsView({ ...proCtx, mfa: req.user?.mfa === true }, db));
            structureTerms = Object.fromEntries(Object.entries(view).filter(([k]) => k !== 'ok' && k !== 'status'));
        } catch (e) {
            logger.error({ err: { name: /** @type {any} */ (e)?.name } }, 'Me API: structure terms status unavailable');
        }

        return res.status(200).json({
            user: safeUser,
            structure: user.structure,
            // R34: whether this session passed the second factor, and whether ADA Pro requires it here (production) — the screens send the person to set it up
            session: { mfa: req.user?.mfa === true, mfaRequired: proMfaRequired() },
            // G3: which console modules this deployment serves (surface + capability gates; booleans only) — closed ones are shown « pas encore ouvert »
            modules: proModuleStates(),
            structureTerms,
        });

    } catch (e) {
        logger.error({ err: e }, "Me API Error");
        return res.status(500).json({ error: "Internal server error" });
    }
}

// A23: tenant read / write quota, after authentication (api/_utils/pro-rate-limit.js)
export default requireProAuth(withProRateLimit('pro.me', handler, { budget: 'session' }));
