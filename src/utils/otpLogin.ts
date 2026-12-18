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

/** A code on its way, kept for this tab so a refresh does not lose it. */
export interface PendingOtp {
  email: string;
  ref: string;
  proof: string;
  sentAt: number;
  /** "จดจำการเข้าสู่ระบบ" as ticked on the email step (not shown on the code step). */
  remember: boolean;
}

export const loadPending = (): PendingOtp | null => {
  try {
    const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null') as PendingOtp | null;
    if (!pending?.email || !pending.ref || !pending.proof || Date.now() - pending.sentAt > PENDING_MAX_AGE_MS) return null;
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
