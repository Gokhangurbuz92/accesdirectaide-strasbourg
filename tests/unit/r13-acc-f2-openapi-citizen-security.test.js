/**
 * R13 closure ACC-F2 (acceptance auto-check, Low): the public OpenAPI listed nine session-only /citizen/* paths without a security declaration.
 * Every /citizen/* operation now declares the account session (cookieAuth, defined in components.securitySchemes), so the beta's public subset
 * (api/lib/openapi-public.js keeps only operations WITHOUT security) never lists them, whatever surface is open.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { publicOpenApiSpec } from '../../api/lib/openapi-public.js';

const spec = JSON.parse(fs.readFileSync('docs/openapi.json', 'utf8'));
const METHODS = ['get', 'post', 'put', 'delete', 'patch'];

describe('ACC-F2: /citizen/* operations declare the account session', () => {
  it('cookieAuth is a defined scheme and every /citizen/* operation requires it', () => {
    expect(spec.components.securitySchemes.cookieAuth).toMatchObject({ type: 'apiKey', in: 'cookie', name: 'ada_user_session' });
    const missing = Object.entries(spec.paths).filter(([p]) => p.startsWith('/citizen/'))
      .flatMap(([p, item]) => METHODS.filter((m) => item[m]).filter((m) => !(item[m].security || []).some((s) => 'cookieAuth' in s)).map((m) => `${m} ${p}`));
    expect(missing).toEqual([]);
  });
  it('the public beta subset lists no /citizen/* path, even with the accounts surface fully open', () => {
    const env = { ADA_PUBLIC_BETA: 'true', VERCEL_ENV: 'production', ADA_BETA_OPEN_SURFACES: 'accounts,events,testimonials,stories,entraide,notices,social_referrals,documents', ADA_BETA_ACCOUNTS_SCOPE: 'full' };
    const pub = publicOpenApiSpec(spec, env);
    expect(Object.keys(pub.paths).filter((p) => p.startsWith('/citizen/'))).toEqual([]);
  });
});
