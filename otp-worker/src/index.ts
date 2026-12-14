import type { Env, RateLimiter } from './env';
import { createCustomToken, createUser, findEmployee, lookupUser, parseServiceAccount } from './google';
import { checkProof, makeProof } from './proof';
import { MESSAGES, corsHeaders, isOtp, normalizeEmail, parseRequestReply, parseVerifyReply } from './otp';

// Sign-in with the company Backoffice OTP:
//   POST /otp/request {email, resend?} → {ref, proof}     the employee gets a code by email
//   POST /otp/verify  {email, otp, ref, proof} → {token}  a Firebase custom token for their account
// The proof ties the ref to the email for 10 minutes; codes are rate-limited per email.
// Only the web pages in ALLOWED_ORIGINS may call it. Never logs emails, codes, refs or tokens.

const BACKOFFICE_TIMEOUT_MS = 15_000;

class Failure extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const reply = (status: number, body: unknown, cors: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...cors } });

const callBackoffice = async (env: Env, fields: Record<string, string>, fetchFn: typeof fetch) => {
  try {
    const res = await fetchFn(env.OTP_API_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
      signal: AbortSignal.timeout(BACKOFFICE_TIMEOUT_MS),
    });
    return await res.text();
  } catch (error) {
    console.warn('backoffice unreachable', (error as Error)?.name ?? 'Error');
    throw new Failure(502, MESSAGES.unavailable);
  }
};

const withinLimit = async (limiter: RateLimiter | undefined, email: string) => {
  if (limiter && !(await limiter.limit({ key: email })).success) throw new Failure(429, MESSAGES.tooMany);
};

/**
 * The account for this email, or a 404. Who may sign in: anyone with an enabled account, unless the
 * Employee Directory has them switched off. An active employee with no account yet gets one when
 * `create` is set (asking for a code), so admins only add people to the directory.
 */
const activeAccount = async (env: Env, email: string, fetchFn: typeof fetch, create = false) => {
  const sa = parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT);
  const [user, employee] = await Promise.all([lookupUser(sa, email, fetchFn), findEmployee(sa, email, fetchFn)]);
  if (employee?.disabled || user?.disabled) throw new Failure(404, MESSAGES.noAccount);
  if (user) return { sa, uid: user.uid };
  if (!employee || !create) throw new Failure(404, MESSAGES.noAccount);
  return { sa, uid: await createUser(sa, email, fetchFn) };
};

const requestOtp = async (body: Record<string, unknown>, env: Env, fetchFn: typeof fetch) => {
  const email = normalizeEmail(body.email);
  if (!email) throw new Failure(400, MESSAGES.badEmail);
  await withinLimit(env.REQUEST_LIMITER, email);
  await activeAccount(env, email, fetchFn, true);
  const fields: Record<string, string> = { Email: email };
  if (body.resend === true) fields.OtpAgain = 'Y';
  const result = parseRequestReply(await callBackoffice(env, fields, fetchFn));
  if (!result.ok || !result.ref) throw new Failure(502, result.ok ? MESSAGES.unavailable : result.message);
  return { ref: result.ref, proof: await makeProof(env.FIREBASE_SERVICE_ACCOUNT, email, result.ref) };
};

const verifyOtp = async (body: Record<string, unknown>, env: Env, fetchFn: typeof fetch) => {
  const email = normalizeEmail(body.email);
  if (!email) throw new Failure(400, MESSAGES.badEmail);
  await withinLimit(env.VERIFY_LIMITER, email);
  if (!isOtp(body.otp) || typeof body.ref !== 'string' || body.ref === '') throw new Failure(400, MESSAGES.badOtp);
  if (!(await checkProof(env.FIREBASE_SERVICE_ACCOUNT, email, body.ref, body.proof)))
    throw new Failure(401, MESSAGES.wrongOtp);
  const result = parseVerifyReply(await callBackoffice(env, { Email: email, otp: body.otp, ref: body.ref }, fetchFn));
  if (!result.ok) throw new Failure(result.message === MESSAGES.unavailable ? 502 : 401, result.message);
  // Checked again after the code: an account disabled while the code was on its way gets no token
  const { sa, uid } = await activeAccount(env, email, fetchFn);
  return { token: await createCustomToken(sa, uid) };
};

export const handle = async (request: Request, env: Env, fetchFn: typeof fetch = fetch): Promise<Response> => {
  const cors = corsHeaders(request.headers.get('origin'), env.ALLOWED_ORIGINS);
  if (!cors['Access-Control-Allow-Origin']) return new Response('Forbidden', { status: 403 });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

  const path = new URL(request.url).pathname;
  const route = path === '/otp/request' ? requestOtp : path === '/otp/verify' ? verifyOtp : null;
  if (request.method !== 'POST' || !route) return reply(404, { error: 'Not found' }, cors);

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    body = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    body = {};
  }

  try {
    return reply(200, await route(body, env, fetchFn), cors);
  } catch (error) {
    if (error instanceof Failure) return reply(error.status, { error: error.message }, cors);
    // The error's name only: messages can quote input, such as part of the key
    console.error('otp worker failed', (error as Error)?.name ?? 'unknown');
    return reply(502, { error: MESSAGES.unavailable }, cors);
  }
};

export default {
  fetch: (request: Request, env: Env) => handle(request, env),
};
