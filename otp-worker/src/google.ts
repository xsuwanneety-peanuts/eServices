// Google calls made with the Firebase service-account key: OAuth access tokens, account lookup,
// and Firebase custom tokens. WebCrypto only, so it runs on Cloudflare Workers without libraries.

export interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

/** The key file (JSON) as saved from the Firebase console; throws when a field is missing. */
export const parseServiceAccount = (json: string): ServiceAccount => {
  let data: Partial<ServiceAccount>;
  try {
    data = JSON.parse(json) as Partial<ServiceAccount>;
  } catch {
    // JSON.parse messages quote the input: never let them carry part of the key
    throw new Error('service account is not valid JSON');
  }
  if (!data.project_id || !data.client_email || !data.private_key) throw new Error('service account incomplete');
  return { project_id: data.project_id, client_email: data.client_email, private_key: data.private_key };
};

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlJson = (value: unknown) => b64url(new TextEncoder().encode(JSON.stringify(value)));

const keyCache = new Map<string, Promise<CryptoKey>>();
const importKey = (pem: string) => {
  let key = keyCache.get(pem);
  if (!key) {
    const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    const der = Uint8Array.from(atob(body), c => c.charCodeAt(0));
    key = crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    keyCache.set(pem, key);
  }
  return key;
};

/** A JWT signed with RS256. */
export const signJwt = async (claims: Record<string, unknown>, privateKeyPem: string): Promise<string> => {
  const input = `${b64urlJson({ alg: 'RS256', typ: 'JWT' })}.${b64urlJson(claims)}`;
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    await importKey(privateKeyPem),
    new TextEncoder().encode(input)
  );
  return `${input}.${b64url(new Uint8Array(signature))}`;
};

const CUSTOM_TOKEN_AUD = 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit';

/** Firebase custom token for an existing account; the web app passes it to signInWithCustomToken. */
export const createCustomToken = (sa: ServiceAccount, uid: string, now = Math.floor(Date.now() / 1000)) =>
  signJwt(
    { iss: sa.client_email, sub: sa.client_email, aud: CUSTOM_TOKEN_AUD, iat: now, exp: now + 3600, uid },
    sa.private_key
  );

const SCOPES = 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/cloud-platform';
let cachedToken: { key: string; token: string; expiresAt: number } | undefined;

/** OAuth access token for Google admin APIs, reused until a minute before it expires. */
export const getAccessToken = async (sa: ServiceAccount, fetchFn: typeof fetch = fetch): Promise<string> => {
  if (cachedToken && cachedToken.key === sa.client_email && cachedToken.expiresAt > Date.now() + 60_000)
    return cachedToken.token;
  const now = Math.floor(Date.now() / 1000);
  const assertion = await signJwt(
    { iss: sa.client_email, scope: SCOPES, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 },
    sa.private_key
  );
  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
  });
  if (!res.ok) throw new Error(`token ${res.status}`);
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { key: sa.client_email, token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return data.access_token;
};

/** The Firebase account with this email, or null when there is none. Throws when Google fails. */
export const lookupUser = async (
  sa: ServiceAccount,
  email: string,
  fetchFn: typeof fetch = fetch
): Promise<{ uid: string; disabled: boolean } | null> => {
  const token = await getAccessToken(sa, fetchFn);
  const res = await fetchFn(`https://identitytoolkit.googleapis.com/v1/projects/${sa.project_id}/accounts:lookup`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email: [email] }),
  });
  if (!res.ok) throw new Error(`lookup ${res.status}`);
  const data = (await res.json()) as { users?: { localId: string; disabled?: boolean }[] };
  const user = data.users?.[0];
  return user ? { uid: user.localId, disabled: user.disabled === true } : null;
};

/**
 * The Employee Directory entry with this email (Firestore `employees`), read with the service
 * account, or null when there is none. Throws when Google fails.
 */
export const findEmployee = async (
  sa: ServiceAccount,
  email: string,
  fetchFn: typeof fetch = fetch
): Promise<{ disabled: boolean } | null> => {
  const token = await getAccessToken(sa, fetchFn);
  const res = await fetchFn(
    `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents:runQuery`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'employees' }],
          where: { fieldFilter: { field: { fieldPath: 'email' }, op: 'EQUAL', value: { stringValue: email } } },
          limit: 1,
        },
      }),
    }
  );
  if (!res.ok) throw new Error(`employees ${res.status}`);
  const rows = (await res.json()) as { document?: { fields?: { disabled?: { booleanValue?: boolean } } } }[];
  const doc = rows.find(r => r.document)?.document;
  return doc ? { disabled: doc.fields?.disabled?.booleanValue === true } : null;
};

/** Creates a sign-in account with no password (its email is proven by the OTP); returns its uid. */
export const createUser = async (sa: ServiceAccount, email: string, fetchFn: typeof fetch = fetch): Promise<string> => {
  const token = await getAccessToken(sa, fetchFn);
  const res = await fetchFn(`https://identitytoolkit.googleapis.com/v1/projects/${sa.project_id}/accounts`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email, emailVerified: true }),
  });
  if (!res.ok) throw new Error(`create ${res.status}`);
  return ((await res.json()) as { localId: string }).localId;
};

/**
 * Signs an existing account in with a custom token, for server code such as the Teams bot, so it
 * needs no password. Returns the ID token (Firestore rules apply to it as to the person).
 */
export const signInWithServiceAccount = async (
  sa: ServiceAccount,
  email: string,
  apiKey: string,
  fetchFn: typeof fetch = fetch
): Promise<{ idToken: string; expiresIn: number }> => {
  const user = await lookupUser(sa, email, fetchFn);
  if (!user || user.disabled) throw new Error('account missing or disabled');
  const res = await fetchFn(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${apiKey}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: await createCustomToken(sa, user.uid), returnSecureToken: true }),
  });
  if (!res.ok) throw new Error(`custom sign-in ${res.status}`);
  const data = (await res.json()) as { idToken: string; expiresIn: string };
  return { idToken: data.idToken, expiresIn: Number(data.expiresIn) };
};
