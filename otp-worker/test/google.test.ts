import { beforeAll, describe, expect, it } from 'vitest';
import {
  ServiceAccount,
  createCustomToken,
  createUser,
  findEmployee,
  lookupUser,
  parseServiceAccount,
  signInWithServiceAccount,
} from '../src/google';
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
  it('never quotes the value when it is not JSON', () =>
    expect(() => parseServiceAccount('SECRETKEYMATERIAL')).toThrow(/^service account is not valid JSON$/));
  it('reads a key file', () =>
    expect(parseServiceAccount(JSON.stringify({ ...sa, type: 'service_account' })).client_email).toBe(sa.client_email));
});

/** Fake fetch answering the token endpoint and one other URL with `answer`, recording calls. */
const recorder = (answer: (url: string, body: string) => Response) => {
  const calls: { url: string; body: string; auth: string | null }[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === 'https://oauth2.googleapis.com/token')
      return new Response(JSON.stringify({ access_token: 'at', expires_in: 3600 }));
    const body = String(init?.body ?? '');
    calls.push({ url, body, auth: new Headers(init?.headers).get('authorization') });
    return answer(url, body);
  }) as typeof fetch;
  return { fetchFn, calls };
};

describe('findEmployee', () => {
  it('queries employees by email and reads disabled', async () => {
    const r = recorder(() =>
      new Response(JSON.stringify([{ document: { fields: { email: { stringValue: 'a@b.co' }, disabled: { booleanValue: true } } } }]))
    );
    expect(await findEmployee(sa, 'a@b.co', r.fetchFn)).toEqual({ disabled: true });
    expect(r.calls[0].url).toBe('https://firestore.googleapis.com/v1/projects/demo-proj/databases/(default)/documents:runQuery');
    expect(JSON.parse(r.calls[0].body).structuredQuery.where.fieldFilter).toEqual({
      field: { fieldPath: 'email' },
      op: 'EQUAL',
      value: { stringValue: 'a@b.co' },
    });
    expect(r.calls[0].auth).toBe('Bearer at');
  });
  it('treats a missing disabled field as active', async () => {
    const r = recorder(() => new Response(JSON.stringify([{ document: { fields: { email: { stringValue: 'a@b.co' } } } }])));
    expect(await findEmployee(sa, 'a@b.co', r.fetchFn)).toEqual({ disabled: false });
  });
  it('returns null when nobody has that email', async () => {
    const r = recorder(() => new Response(JSON.stringify([{ readTime: 'x' }])));
    expect(await findEmployee(sa, 'a@b.co', r.fetchFn)).toBeNull();
  });
});

describe('createUser', () => {
  it('creates a password-less account and returns its uid', async () => {
    const r = recorder(() => new Response(JSON.stringify({ localId: 'new-uid' })));
    expect(await createUser(sa, 'a@b.co', r.fetchFn)).toBe('new-uid');
    expect(r.calls[0].url).toBe('https://identitytoolkit.googleapis.com/v1/projects/demo-proj/accounts');
    expect(JSON.parse(r.calls[0].body)).toEqual({ email: 'a@b.co', emailVerified: true });
  });
  it('throws when Google refuses', async () => {
    const r = recorder(() => new Response('{}', { status: 400 }));
    await expect(createUser(sa, 'a@b.co', r.fetchFn)).rejects.toThrow();
  });
});

describe('signInWithServiceAccount', () => {
  it("exchanges a custom token for the account's ID token", async () => {
    const r = recorder(url =>
      url.includes('accounts:lookup')
        ? new Response(JSON.stringify({ users: [{ localId: 'bot-uid' }] }))
        : new Response(JSON.stringify({ idToken: 'id-tok', expiresIn: '3600' }))
    );
    expect(await signInWithServiceAccount(sa, 'bot@b.co', 'API', r.fetchFn)).toEqual({ idToken: 'id-tok', expiresIn: 3600 });
    const exchange = r.calls[1];
    expect(exchange.url).toBe('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=API');
    const body = JSON.parse(exchange.body);
    expect(body.returnSecureToken).toBe(true);
    expect(jwtPart(body.token, 1).uid).toBe('bot-uid');
  });
  it('throws when the account does not exist', async () => {
    const r = recorder(() => new Response('{}'));
    await expect(signInWithServiceAccount(sa, 'bot@b.co', 'API', r.fetchFn)).rejects.toThrow();
  });
});
