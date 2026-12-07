// D3-§29-01 integrations audit (07/12/2026): the object-storage client (Cloudflare R2, Coffre and attachments) had no network timeout — the AWS SDK only
// WARNS when requestTimeout is exceeded unless throwOnRequestTimeout is set, so a stalled R2 call held the function until its maximum duration.
import { describe, it, expect } from 'vitest';
import { S3_REQUEST_HANDLER, S3_MAX_ATTEMPTS } from '../../api/lib/storage.js';

describe('object storage client timeouts', () => {
  it('bounds connection and request time and turns a timeout into an error', () => {
    expect(S3_REQUEST_HANDLER.connectionTimeout).toBeGreaterThan(0);
    expect(S3_REQUEST_HANDLER.connectionTimeout).toBeLessThanOrEqual(5000);
    expect(S3_REQUEST_HANDLER.requestTimeout).toBeGreaterThan(0);
    expect(S3_REQUEST_HANDLER.requestTimeout).toBeLessThanOrEqual(20000);
    expect(S3_REQUEST_HANDLER.throwOnRequestTimeout).toBe(true);
  });
  it('keeps a small bounded retry budget', () => {
    expect(S3_MAX_ATTEMPTS).toBeGreaterThanOrEqual(1);
    expect(S3_MAX_ATTEMPTS).toBeLessThanOrEqual(3);
  });
});
