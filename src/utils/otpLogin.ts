// Sign-in with the company Backoffice OTP, through the OTP Worker (otp-worker/). The Worker
// checks the code and returns a Firebase custom token for the person's existing account.

const UNAVAILABLE = 'ระบบส่งรหัส OTP ขัดข้อง กรุณาลองใหม่อีกครั้ง';

/** The resend button waits this long after each code. */
export const RESEND_AFTER_MS = 60_000;
/** A code waiting longer than this is dropped: the page starts again from the email. */
const PENDING_MAX_AGE_MS = 10 * 60_000;
const PENDING_KEY = 'otpPending';

const call = async <T,>(path: string, body: unknown): Promise<T> => {
  // "/" means the server that serves this page (the DeskOS image); otherwise a full address
  const raw = import.meta.env.VITE_OTP_API_URL ?? '';
  const base = raw.replace(/\/+$/, '');
  if (!base && raw !== '/') throw new Error(UNAVAILABLE);
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(UNAVAILABLE);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || UNAVAILABLE);
  return data;
};

/** Asks for a code by email; returns Backoffice's reference (shown next to the code box) and the
 * Worker's proof that ties it to this email. */
export const requestOtp = (email: string, resend: boolean) =>
  call<{ ref: string; proof: string }>('/otp/request', { email, resend });

/** Checks the code; returns the Firebase custom token to sign in with. */
export const verifyOtp = async (email: string, otp: string, ref: string, proof: string) =>
  (await call<{ token: string }>('/otp/verify', { email, otp, ref, proof })).token;

/**
 * Which sign-in the page uses. 'core' (the DeskOS image): the server makes the code and sends it by
 * JMI Core Email (/api/auth/*, company manual). 'backoffice' (GitHub Pages UAT): Backoffice's OTP.
 */
export const OTP_FLOW: 'core' | 'backoffice' =
  import.meta.env.VITE_OTP_FLOW === 'core' || import.meta.env.VITE_BACKEND === 'server' ? 'core' : 'backoffice';

/** A refused call; secondsLeft when the server says how long to wait before asking again. */
export class OtpError extends Error {
  readonly secondsLeft?: number;
  constructor(message: string, secondsLeft?: number) {
    super(message);
    this.secondsLeft = secondsLeft;
  }
}

const callAuth = async <T,>(path: string, body: unknown): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    });
  } catch {
    throw new OtpError(UNAVAILABLE);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; secondsLeft?: number };
  if (!res.ok) throw new OtpError(data.error || UNAVAILABLE, typeof data.secondsLeft === 'number' ? data.secondsLeft : undefined);
  return data;
};

/** New flow: asks for a code. The answer is the same whether or not the email has an account. */
export const sendCode = (email: string) => callAuth<{ ok: true }>('/api/auth/send-otp', { email });

/** Server build: checks the code; the server sets the session cookie (remember = stay signed in 30 days). */
export const checkCodeSession = (email: string, code: string, remember: boolean) =>
  callAuth<{ user: unknown }>('/api/auth/verify-otp', { email, code, remember });

/** New flow: checks the code; returns the Firebase custom token to sign in with. */
export const checkCode = async (email: string, code: string) =>
  (await callAuth<{ token: string }>('/api/auth/verify-otp', { email, code })).token;

/** A code on its way, kept for this tab so a refresh does not lose it. */
export interface PendingOtp {
  email: string;
  /** Backoffice flow only: its reference and the server's proof. */
  ref?: string;
  proof?: string;
  sentAt: number;
  /** "จดจำการเข้าสู่ระบบ" as ticked on the email step (not shown on the code step). */
  remember: boolean;
}

export const loadPending = (): PendingOtp | null => {
  try {
    const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null') as PendingOtp | null;
    if (!pending?.email || (OTP_FLOW === 'backoffice' && (!pending.ref || !pending.proof)) || Date.now() - pending.sentAt > PENDING_MAX_AGE_MS) return null;
    return pending;
  } catch {
    return null;
  }
};

export const savePending = (pending: PendingOtp | null) => {
  try {
    if (pending) sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    else sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Storage blocked (private window): a refresh starts again from the email
  }
};
