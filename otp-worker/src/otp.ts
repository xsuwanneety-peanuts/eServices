// Pure helpers: input checks, Backoffice OTP API replies, CORS. No network here.

/** Thai messages shown on the login page as they are. */
export const MESSAGES = {
  badEmail: 'กรุณาระบุอีเมลให้ถูกต้อง',
  noAccount: 'ไม่พบอีเมลนี้ในระบบ กรุณาติดต่อผู้ดูแลระบบ',
  badOtp: 'กรุณาระบุรหัส OTP 6 หลัก',
  wrongOtp: 'รหัส OTP ไม่ถูกต้องหรือหมดอายุ',
  unavailable: 'ระบบส่งรหัส OTP ขัดข้อง กรุณาลองใหม่อีกครั้ง',
  tooMany: 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่',
} as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The email trimmed and lower-cased, or null when it is not an email. */
export const normalizeEmail = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return EMAIL.test(email) ? email : null;
};

/** Exactly six digits. */
export const isOtp = (raw: unknown): raw is string => typeof raw === 'string' && /^\d{6}$/.test(raw);

export type BackofficeResult = { ok: true; ref?: string } | { ok: false; message: string };

interface Reply {
  status?: unknown;
  message?: unknown;
  data?: { ref?: unknown };
}

const readJson = (body: string): Reply | null => {
  try {
    const data: unknown = JSON.parse(body);
    return data && typeof data === 'object' ? (data as Reply) : null;
  } catch {
    return null;
  }
};

const replyMessage = (reply: Reply, fallback: string) =>
  typeof reply.message === 'string' && reply.message.trim() ? reply.message : fallback;

/** Reply to "send me a code": ok only with status 200 and a ref. */
export const parseRequestReply = (body: string): BackofficeResult => {
  const reply = readJson(body);
  if (!reply) return { ok: false, message: MESSAGES.unavailable };
  const ref = reply.data?.ref;
  if (Number(reply.status) === 200 && typeof ref === 'string' && ref !== '') return { ok: true, ref };
  return { ok: false, message: replyMessage(reply, MESSAGES.unavailable) };
};

/** Reply to "check this code": ok only with status 200 and message "success". */
export const parseVerifyReply = (body: string): BackofficeResult => {
  const reply = readJson(body);
  if (!reply) return { ok: false, message: MESSAGES.unavailable };
  if (Number(reply.status) === 200 && reply.message === 'success') return { ok: true };
  return { ok: false, message: replyMessage(reply, MESSAGES.wrongOtp) };
};

/** CORS headers for a listed origin; nothing for any other. */
export const corsHeaders = (origin: string | null, allowed: string): Record<string, string> => {
  const list = allowed.split(',').map(o => o.trim()).filter(Boolean);
  if (!origin || !list.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
};
