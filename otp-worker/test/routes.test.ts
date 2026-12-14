import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { handle } from '../src/index';
import type { Env } from '../src/env';
import { MESSAGES } from '../src/otp';
import { makeProof } from '../src/proof';
import { jwtPart, makeKeys } from './keys';

const ORIGIN = 'http://localhost:3000';
const OTP_URL = 'https://backoffice.example/getOTP.php';
let env: Env;
beforeAll(async () => {
  const { pem } = await makeKeys();
  env = {
    OTP_API_URL: OTP_URL,
    ALLOWED_ORIGINS: ORIGIN,
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'p', client_email: 'svc@p.iam', private_key: pem }),
  };
});

type Account = { uid: string; disabled?: boolean } | null;
/** Fake Google + Backoffice. `accounts` answers successive lookups; `backoffice` answers each Backoffice call. */
const world = (opts: {
  accounts?: Account[];
  employee?: { disabled?: boolean } | null;
  backoffice?: (body: string) => Response | Promise<Response>;
}) => {
  const accounts = [...(opts.accounts ?? [{ uid: 'u1' }])];
  const calls: { url: string; body: string }[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = String(init?.body ?? '');
    calls.push({ url, body });
    if (url.startsWith('https://oauth2.googleapis.com'))
      return new Response(JSON.stringify({ access_token: 'at', expires_in: 3600 }));
    if (url.includes('accounts:lookup')) {
      const a = accounts.length > 1 ? accounts.shift()! : accounts[0];
      return new Response(JSON.stringify(a ? { users: [{ localId: a.uid, disabled: a.disabled }] } : {}));
    }
    if (url.endsWith('documents:runQuery')) {
      const e = opts.employee;
      return new Response(JSON.stringify(e ? [{ document: { fields: { disabled: { booleanValue: !!e.disabled } } } }] : [{}]));
    }
    if (url.endsWith('/accounts')) return new Response(JSON.stringify({ localId: 'created-uid' }));
    if (url === OTP_URL) return opts.backoffice!(body);
    throw new Error('unexpected ' + url);
  }) as typeof fetch;
  const backofficeCalls = () => calls.filter(c => c.url === OTP_URL);
  const created = () => calls.filter(c => c.url.endsWith('/accounts'));
  return { fetchFn, backofficeCalls, created };
};

const post = (path: string, body: unknown, origin = ORIGIN) =>
  new Request(`https://otp.example${path}`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const json = (r: Response) => r.json() as Promise<Record<string, string>>;
const sent = (ref: string) => () => new Response(JSON.stringify({ status: 200, data: { ref } }));

const logs: string[] = [];
afterEach(() => {
  for (const line of logs) for (const secret of ['name@jaymart.co.th', '123456', 'AB12CD', 'eyJ'])
    expect(line).not.toContain(secret);
  logs.length = 0;
  vi.restoreAllMocks();
});
const spyLogs = () =>
  (['log', 'warn', 'error', 'info'] as const).forEach(m =>
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')))
  );

describe('POST /otp/request', () => {
  it('asks Backoffice for a code and returns the ref', async () => {
    spyLogs();
    const w = world({ backoffice: sent('AB12CD') });
    const res = await handle(post('/otp/request', { email: ' Name@Jaymart.co.th ' }), env, w.fetchFn);
    expect(res.status).toBe(200);
    const out = await json(res);
    expect(out.ref).toBe('AB12CD');
    expect(out.proof).toMatch(/^\d+\.[\w-]+$/);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(w.backofficeCalls()[0].body).toBe('Email=name%40jaymart.co.th');
  });

  it('adds OtpAgain=Y on resend', async () => {
    const w = world({ backoffice: sent('ZZ') });
    await handle(post('/otp/request', { email: 'a@b.co', resend: true }), env, w.fetchFn);
    expect(w.backofficeCalls()[0].body).toBe('Email=a%40b.co&OtpAgain=Y');
  });

  it('rejects a bad email', async () => {
    const res = await handle(post('/otp/request', { email: 'nope' }), env, world({}).fetchFn);
    expect(res.status).toBe(400);
    expect((await json(res)).error).toBe(MESSAGES.badEmail);
  });

  it.each([[null], [{ uid: 'u1', disabled: true }]])('404 without calling Backoffice for account %j', async account => {
    const w = world({ accounts: [account], backoffice: sent('X') });
    const res = await handle(post('/otp/request', { email: 'a@b.co' }), env, w.fetchFn);
    expect(res.status).toBe(404);
    expect((await json(res)).error).toBe(MESSAGES.noAccount);
    expect(w.backofficeCalls()).toHaveLength(0);
  });

  it('502 when Backoffice answers HTML', async () => {
    const w = world({ backoffice: () => new Response('<html>oops</html>') });
    const res = await handle(post('/otp/request', { email: 'a@b.co' }), env, w.fetchFn);
    expect(res.status).toBe(502);
    expect((await json(res)).error).toBe(MESSAGES.unavailable);
  });

  it('502 when Backoffice times out', async () => {
    spyLogs();
    const w = world({
      backoffice: () => {
        throw new DOMException('timed out', 'TimeoutError');
      },
    });
    const res = await handle(post('/otp/request', { email: 'name@jaymart.co.th' }), env, w.fetchFn);
    expect(res.status).toBe(502);
    expect((await json(res)).error).toBe(MESSAGES.unavailable);
  });
});

describe('POST /otp/verify', () => {
  const ok = () => new Response(JSON.stringify({ status: 200, message: 'success' }));

  it.each([['12 456'], ['12345'], ['abcdef']])('400 for OTP %s without calling Backoffice', async otp => {
    const w = world({ backoffice: ok });
    const res = await handle(post('/otp/verify', { email: 'a@b.co', otp, ref: 'R' }), env, w.fetchFn);
    expect(res.status).toBe(400);
    expect((await json(res)).error).toBe(MESSAGES.badOtp);
    expect(w.backofficeCalls()).toHaveLength(0);
  });

  it('400 for an empty ref', async () => {
    const res = await handle(post('/otp/verify', { email: 'a@b.co', otp: '123456', ref: '' }), env, world({}).fetchFn);
    expect(res.status).toBe(400);
  });

  it("401 with Backoffice's message when the code is wrong", async () => {
    const w = world({ backoffice: () => new Response(JSON.stringify({ status: 400, message: 'OTP หมดอายุ' })) });
    const proof = await makeProof(env.FIREBASE_SERVICE_ACCOUNT, 'a@b.co', 'R');
    const res = await handle(post('/otp/verify', { email: 'a@b.co', otp: '123456', ref: 'R', proof }), env, w.fetchFn);
    expect(res.status).toBe(401);
    expect((await json(res)).error).toBe('OTP หมดอายุ');
  });

  it('404 and no token when the account was disabled meanwhile', async () => {
    const w = world({ accounts: [{ uid: 'u1', disabled: true }], backoffice: ok });
    const proof = await makeProof(env.FIREBASE_SERVICE_ACCOUNT, 'a@b.co', 'R');
    const res = await handle(post('/otp/verify', { email: 'a@b.co', otp: '123456', ref: 'R', proof }), env, w.fetchFn);
    expect(res.status).toBe(404);
    expect(await json(res)).not.toHaveProperty('token');
  });

  it('returns a custom token for the existing uid', async () => {
    spyLogs();
    const w = world({ accounts: [{ uid: 'uid-77' }], backoffice: ok });
    const res = await handle(
      post('/otp/verify', {
        email: 'name@jaymart.co.th',
        otp: '123456',
        ref: 'AB12CD',
        proof: await makeProof(env.FIREBASE_SERVICE_ACCOUNT, 'name@jaymart.co.th', 'AB12CD'),
      }),
      env,
      w.fetchFn
    );
    expect(res.status).toBe(200);
    const { token } = await json(res);
    expect(jwtPart(token, 1).uid).toBe('uid-77');
    expect(w.backofficeCalls()[0].body).toBe('Email=name%40jaymart.co.th&otp=123456&ref=AB12CD');
  });
});

describe('origins', () => {
  it('403 for an origin not on the list, without CORS headers', async () => {
    const res = await handle(post('/otp/request', { email: 'a@b.co' }, 'https://evil.example'), env, world({}).fetchFn);
    expect(res.status).toBe(403);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('answers the preflight', async () => {
    const res = await handle(
      new Request('https://otp.example/otp/request', { method: 'OPTIONS', headers: { origin: ORIGIN } }),
      env,
      world({}).fetchFn
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS');
  });
});

describe('broken secret', () => {
  it('502 and never logs any part of the service-account value', async () => {
    const seen: string[] = [];
    (['log', 'warn', 'error'] as const).forEach(m =>
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void seen.push(a.map(String).join(' ')))
    );
    const broken = { ...env, FIREBASE_SERVICE_ACCOUNT: 'SECRETKEYMATERIAL-----' };
    const res = await handle(post('/otp/request', { email: 'a@b.co' }), broken, world({}).fetchFn);
    expect(res.status).toBe(502);
    expect(seen.join('\n')).not.toContain('SECRETKEYM');
  });
});

describe('signed ref (review #3)', () => {
  const ok = () => new Response(JSON.stringify({ status: 200, message: 'success' }));

  it('request returns a proof; verify accepts the matching email, ref and proof', async () => {
    const w = world({ backoffice: sent('R1') });
    const { ref, proof } = await json(await handle(post('/otp/request', { email: 'a@b.co' }), env, w.fetchFn));
    expect(proof).toBeTruthy();
    const w2 = world({ backoffice: ok });
    const res = await handle(post('/otp/verify', { email: 'a@b.co', otp: '123456', ref, proof }), env, w2.fetchFn);
    expect(res.status).toBe(200);
  });

  it("rejects someone else's ref and proof used with a victim's email, without calling Backoffice", async () => {
    const w = world({ backoffice: sent('MINE') });
    const mine = await json(await handle(post('/otp/request', { email: 'me@b.co' }), env, w.fetchFn));
    const w2 = world({ backoffice: ok });
    const res = await handle(
      post('/otp/verify', { email: 'victim@b.co', otp: '123456', ref: mine.ref, proof: mine.proof }),
      env,
      w2.fetchFn
    );
    expect(res.status).toBe(401);
    expect((await json(res)).error).toBe(MESSAGES.wrongOtp);
    expect(w2.backofficeCalls()).toHaveLength(0);
  });

  it('rejects a missing proof', async () => {
    const w = world({ backoffice: ok });
    const res = await handle(post('/otp/verify', { email: 'a@b.co', otp: '123456', ref: 'R' }), env, w.fetchFn);
    expect(res.status).toBe(401);
    expect(w.backofficeCalls()).toHaveLength(0);
  });

  it('rejects a proof older than 10 minutes', async () => {
    const w = world({ backoffice: sent('R2') });
    const { ref, proof } = await json(await handle(post('/otp/request', { email: 'a@b.co' }), env, w.fetchFn));
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 10 * 60_000 + 1000);
    const w2 = world({ backoffice: ok });
    const res = await handle(post('/otp/verify', { email: 'a@b.co', otp: '123456', ref, proof }), env, w2.fetchFn);
    vi.useRealTimers();
    expect(res.status).toBe(401);
    expect(w2.backofficeCalls()).toHaveLength(0);
  });
});

describe('rate limits (review #2, #4)', () => {
  const limiter = (allow: boolean) => {
    const keys: string[] = [];
    return { keys, limit: async ({ key }: { key: string }) => (keys.push(key), { success: allow }) };
  };

  it('429 on /otp/request over the per-email limit, without calling Backoffice', async () => {
    const l = limiter(false);
    const w = world({ backoffice: sent('X') });
    const res = await handle(post('/otp/request', { email: ' A@B.co ' }), { ...env, REQUEST_LIMITER: l }, w.fetchFn);
    expect(res.status).toBe(429);
    expect((await json(res)).error).toBe(MESSAGES.tooMany);
    expect(l.keys).toEqual(['a@b.co']);
    expect(w.backofficeCalls()).toHaveLength(0);
  });

  it('429 on /otp/verify over the per-email limit, without calling Backoffice', async () => {
    const l = limiter(false);
    const w = world({ backoffice: () => new Response('{}') });
    const res = await handle(
      post('/otp/verify', { email: 'a@b.co', otp: '123456', ref: 'R', proof: 'x' }),
      { ...env, VERIFY_LIMITER: l },
      w.fetchFn
    );
    expect(res.status).toBe(429);
    expect(w.backofficeCalls()).toHaveLength(0);
  });
});


describe('employees without an account yet (OTP only)', () => {
  it('creates the account for an active employee, then sends the code', async () => {
    const w = world({ accounts: [null], employee: {}, backoffice: sent('R') });
    const res = await handle(post('/otp/request', { email: 'new@b.co' }), env, w.fetchFn);
    expect(res.status).toBe(200);
    expect(w.created()).toHaveLength(1);
    expect(JSON.parse(w.created()[0].body).email).toBe('new@b.co');
  });

  it('404 and nothing created when the email is not in the directory', async () => {
    const w = world({ accounts: [null], employee: null, backoffice: sent('R') });
    const res = await handle(post('/otp/request', { email: 'stranger@b.co' }), env, w.fetchFn);
    expect(res.status).toBe(404);
    expect(w.created()).toHaveLength(0);
    expect(w.backofficeCalls()).toHaveLength(0);
  });

  it('404 and nothing created for a switched-off employee', async () => {
    const w = world({ accounts: [null], employee: { disabled: true }, backoffice: sent('R') });
    const res = await handle(post('/otp/request', { email: 'gone@b.co' }), env, w.fetchFn);
    expect(res.status).toBe(404);
    expect(w.created()).toHaveLength(0);
  });

  it('404 for a switched-off employee even when the account exists', async () => {
    const w = world({ accounts: [{ uid: 'u1' }], employee: { disabled: true }, backoffice: sent('R') });
    const res = await handle(post('/otp/request', { email: 'gone@b.co' }), env, w.fetchFn);
    expect(res.status).toBe(404);
    expect(w.backofficeCalls()).toHaveLength(0);
  });
});
