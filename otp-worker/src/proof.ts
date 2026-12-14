// A proof handed out with each code: HMAC over email|ref|expiry, keyed from the service-account key.
// Verify accepts only the email and ref it was issued for, within 10 minutes, so the Worker does
// not rely on Backoffice tying a ref to its email.

const PROOF_TTL_MS = 10 * 60_000;

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const keyFor = async (secret: string) => {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`otp-proof|${secret}`));
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
};

const sign = async (secret: string, email: string, ref: string, expiresAt: number) =>
  b64url(
    new Uint8Array(
      await crypto.subtle.sign('HMAC', await keyFor(secret), new TextEncoder().encode(`${email}|${ref}|${expiresAt}`))
    )
  );

export const makeProof = async (secret: string, email: string, ref: string, now = Date.now()) => {
  const expiresAt = now + PROOF_TTL_MS;
  return `${expiresAt}.${await sign(secret, email, ref, expiresAt)}`;
};

export const checkProof = async (secret: string, email: string, ref: string, proof: unknown, now = Date.now()) => {
  if (typeof proof !== 'string') return false;
  const [expiry, signature] = proof.split('.');
  const expiresAt = Number(expiry);
  if (!signature || !Number.isFinite(expiresAt) || expiresAt < now) return false;
  const expected = await sign(secret, email, ref, expiresAt);
  // Constant-time comparison
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
};
