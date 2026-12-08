import { approvedAtLeast, currentDraftContext } from '@/config/legal-drafts';

/**
 * R12.3: a FALC block that states a fact released with a legal text (FalcBlock.requiresApproved = "<docId>@<version>") is shown only once that text is
 * in force in this build (VITE_LEGAL_DOCS_APPROVED_VERSION); a block without requiresApproved is always shown.
 * @param {{ requiresApproved?: string }} b
 * @param {string} [approved]
 */
export const falcBlockShown = (b, approved = currentDraftContext().approved) => {
  if (!b.requiresApproved) return true;
  const [docId, version] = b.requiresApproved.split('@');
  return approvedAtLeast(docId, version, approved);
};
