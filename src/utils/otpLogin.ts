// Sign-in with the company OTP: the DeskOS server makes the code and sends it by JMI Core Email
// (/api/auth/*, company manual). A right code opens a session (cookie) on the server.

const UNAVAILABLE = 'ระบบส่งรหัส OTP ขัดข้อง กรุณาลองใหม่อีกครั้ง';

/** The resend button waits this long after each code. */
export const RESEND_AFTER_MS = 60_000;
/** A code waiting longer than this is dropped: the page starts again from the email. */
const PENDING_MAX_AGE_MS = 10 * 60_000;
const PENDING_KEY = 'otpPending';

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

/** Asks for a code. The answer is the same whether or not the email has an account. */
export const sendCode = (email: string) => callAuth<{ ok: true }>('/api/auth/send-otp', { email });

/** Checks the code; the server sets the session cookie (remember = stay signed in 30 days). */
export const checkCode = (email: string, code: string, remember: boolean) =>
  callAuth<{ user: unknown }>('/api/auth/verify-otp', { email, code, remember });

/** A code on its way, kept for this tab so a refresh does not lose it. */
export interface PendingOtp {
  email: string;
  sentAt: number;
  /** "จดจำการเข้าสู่ระบบ" as ticked on the email step (not shown on the code step). */
  remember: boolean;
}

export const loadPending = (): PendingOtp | null => {
  try {
    const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null') as PendingOtp | null;
    if (!pending?.email || Date.now() - pending.sentAt > PENDING_MAX_AGE_MS) return null;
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
