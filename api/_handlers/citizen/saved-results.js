// @ts-nocheck
import { citizenHandler } from '../../_utils/citizen-handler.js';
import { saveResultsAsFavorites } from '../../_services/mon-espace.js';

/** R13 A12 (C12 account-held part). POST { codes: string[] } -> { saved, skipped, full }: the suggested aides become favourites (references only). */
export default citizenHandler('saved-results', ['POST'], async (citizen, req) => saveResultsAsFavorites(citizen.id, req.body));
