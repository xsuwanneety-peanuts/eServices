import { beforeAll, describe, expect, it } from 'vitest';
import { ServiceAccount, createCustomToken, lookupUser, parseServiceAccount } from '../src/google';
import { fromB64url, jwtPart, makeKeys } from './keys';

let sa: ServiceAccount;
let publicKey: CryptoKey;
beforeAll(async () => {
  const keys = await makeKeys();
  publicKey = keys.publicKey;
  sa = { project_id: 'demo-proj', client_email: 'svc@demo-proj.iam.gserviceaccount.com', private_key: keys.pem };
});

describe('createCustomToken', () => {
  it('signs the Firebase custom-token claims with the service account key', async () => {
    const token = await createCustomToken(sa, 'uid-1', 1_800_000_000);
    expect(jwtPart(token, 0)).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(jwtPart(token, 1)).toEqual({
      iss: sa.client_email,
      sub: sa.client_email,
      aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
      iat: 1_800_000_000,
      exp: 1_800_003_600,
      uid: 'uid-1',
    });
    const [h, p, s] = token.split('.');
    const ok = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      fromB64url(s),
      new TextEncoder().encode(`${h}.${p}`)
    );
    expect(ok).toBe(true);
  });
});

/** Fake fetch: answers the token endpoint, and the lookup with `lookup` (checking URL and body). */
const fakeFetch = (lookup: { status: number; body: unknown }) =>
  (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === 'https://oauth2.googleapis.com/token')
      return new Response(JSON.stringify({ access_token: 'at', expires_in: 3600 }));
    expect(url).toBe('https://identitytoolkit.googleapis.com/v1/projects/demo-proj/accounts:lookup');
    expect(init?.body).toBe('{"email":["a@b.co"]}');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer at');
    return new Response(JSON.stringify(lookup.body), { status: lookup.status });
  }) as typeof fetch;

describe('lookupUser', () => {
  it('returns uid and disabled', async () =>
    expect(await lookupUser(sa, 'a@b.co', fakeFetch({ status: 200, body: { users: [{ localId: 'u1', disabled: true }] } }))).toEqual({
      uid: 'u1',
      disabled: true,
    }));
  it('returns null when there is no account', async () =>
    expect(await lookupUser(sa, 'a@b.co', fakeFetch({ status: 200, body: {} }))).toBeNull());
  it('throws when Google fails', async () =>
    await expect(lookupUser(sa, 'a@b.co', fakeFetch({ status: 500, body: {} }))).rejects.toThrow());
});

describe('parseServiceAccount', () => {
  it('throws on missing fields', () => expect(() => parseServiceAccount('{}')).toThrow());
  it('reads a key file', () =>
    expect(parseServiceAccount(JSON.stringify({ ...sa, type: 'service_account' })).client_email).toBe(sa.client_email));
});
