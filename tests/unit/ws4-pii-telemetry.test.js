import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../../api/_handlers/assistant/chat.js', import.meta.url), 'utf8');
// R11-E2: the guard patterns moved, unchanged, to api/lib/assistant-guards.js (shared with the pro functions, which must not import this handler)
const guards = readFileSync(new URL('../../api/lib/assistant-guards.js', import.meta.url), 'utf8');

describe('WS4 PII and telemetry minimization', () => {
  it('blocks NIR and IBAN before retrieval/model execution', () => {
    const piiGate = source.indexOf('containsSensitiveData(trimmedMessage)');
    const retrieval = source.indexOf('retrieveVerifiedRecords(questionText, resolvedTerritory, provider)');
    const model = source.indexOf('generateCitizenLocalStructuredContent({');
    expect(piiGate).toBeGreaterThan(-1);
    expect(retrieval).toBeGreaterThan(piiGate);
    expect(model).toBeGreaterThan(retrieval);
    expect(source).toMatch(/import \{[^}]*containsSensitiveData[^}]*\} from '..\/..\/lib\/assistant-guards.js'/);
    expect(guards).toContain('NIR_RE');
    expect(guards).toContain('IBAN_FR_RE');
  });

  it('does not persist raw citizen prompts', () => {
    expect(source).not.toContain('ConversationLog');
    expect(source).not.toContain('trimmedMessage.slice');
    expect(source).not.toContain('storeLog');
    expect(source).not.toContain('recordMetric');
  });

  it('keeps failure telemetry generic', () => {
    expect(source).toContain('assistant.local_failure');
    expect(source).not.toContain('errorMsg');
    expect(source).not.toContain('captureException(error');
    expect(source).not.toContain('@sentry/node');
    expect(source).not.toContain('captureMessage(');
  });
});
