// `npm run db:seed` (docs/CONTRIBUTING.md « Données de test ») — loads the 49 launch records into a LOCAL database as non-public drafts
// (scripts/seed-strasbourg.mjs runWs2ReviewSeed: local database URL only, an existing row is never touched, embeddings only when a local Ollama answers).
// R11-F clean-room rehearsal (01/12/2026): this file imported `runWs2R1Seed`, which seed-strasbourg.mjs no longer exports — the documented step failed
// on every fresh clone (SyntaxError at import).
import { runWs2ReviewSeed } from './seed-strasbourg.mjs';

try {
  const out = await runWs2ReviewSeed();
  console.log(JSON.stringify(out));
} catch (error) {
  console.error(error?.code || error?.message || 'WS2_SEED_FAILED');
  process.exitCode = 1;
}
