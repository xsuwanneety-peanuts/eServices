// Calls to the DeskOS PHP server (same address as the page, so the session cookie goes along).

import { devActAsHeader } from './devActAs';

const UNAVAILABLE = 'ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง';

/** A refused call: status and the server's message (and its body, e.g. a 409's current row). */
export class ServerError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;
  constructor(status: number, message: string, body: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/** Fired when the server says the session is gone: AuthGate shows the sign-in screen. */
export const SIGNED_OUT_EVENT = 'deskos:signed-out';

/** A JSON call. Writes send JSON, which a form on another site cannot. */
export const serverJson = async <T,>(method: string, path: string, body?: unknown): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { ...devActAsHeader(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ServerError(0, UNAVAILABLE);
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  if (!res.ok) throw new ServerError(res.status, typeof data.error === 'string' ? data.error : UNAVAILABLE, data);
  return data as T;
};

/** Hands a blob to the browser to save under `name`. */
export const saveBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};

/** Uploads one file (POST /api/files); returns its id. The X-DeskOS header is the server's check that the page sent it. */
export const uploadToServer = async (file: File, ownerKind: 'request' | 'article', ownerId: string) => {
  const form = new FormData();
  form.append('file', file);
  form.append('ownerKind', ownerKind);
  form.append('ownerId', ownerId);
  let res: Response;
  try {
    res = await fetch('/api/files', { method: 'POST', credentials: 'same-origin', headers: { ...devActAsHeader(), 'X-DeskOS': '1' }, body: form });
  } catch {
    throw new ServerError(0, UNAVAILABLE);
  }
  const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
  if (res.status === 401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  if (!res.ok || !data.id) throw new ServerError(res.status, data.error || UNAVAILABLE);
  return data.id;
};

/** Downloads a stored file and saves it. */
export const downloadFromServer = async (id: string, name: string) => {
  const res = await fetch(`/api/files/${encodeURIComponent(id)}`, { credentials: 'same-origin', headers: devActAsHeader() });
  if (!res.ok) throw new ServerError(res.status, 'ไม่พบไฟล์');
  saveBlob(await res.blob(), name);
};

export const deleteFromServer = async (id: string) => {
  await serverJson('DELETE', `/api/files/${encodeURIComponent(id)}`).catch(() => undefined);
};
