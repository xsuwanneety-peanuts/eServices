import { Bytes, doc, getDoc, writeBatch } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { formatFileSize } from './kbFiles';
import { ON_SERVER } from '../lib/backend';
import { deleteFromServer, downloadFromServer, uploadToServer } from './serverApi';

// Files attached to requests, stored in Firestore like Knowledge Base files (no Cloud
// Storage bucket, which needs a paid plan): each file is split into chunks saved as
// requestFiles/{fileId}_{index}. A file is saved the moment it is picked, so drafts keep it.
const COLLECTION = 'requestFiles';
const CHUNK_BYTES = 900 * 1024;

export const MAX_REQUEST_FILE_BYTES = 5 * 1024 * 1024;

/** What a request (or a draft) keeps about an attached file. */
export interface RequestFile {
  name: string;
  /** Shown as text, e.g. "720 KB". */
  size: string;
  type: string;
  /** Stored file; missing on attachments from before upload existed (name only). */
  id?: string;
  chunks?: number;
  /** Which document this file is, when the form asks for each one in its own slot (e.g. ภ.พ.20). */
  label?: string;
}

const chunkId = (fileId: string, index: number) => `${fileId}_${index}`;

/** Save a picked file and return what the form keeps about it. */
export const uploadRequestFile = async (file: File): Promise<RequestFile> => {
  if (ON_SERVER) {
    // One file on the server; chunks: 1 keeps the shape every form and draft already reads
    const id = await uploadToServer(file, 'request', '');
    return { id, chunks: 1, name: file.name, size: formatFileSize(file.size), type: file.type || 'application/octet-stream' };
  }
  const createdBy = (auth.currentUser?.email ?? '').toLowerCase();
  const id = `rqf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const data = new Uint8Array(await file.arrayBuffer());
  const chunks = Math.max(1, Math.ceil(data.length / CHUNK_BYTES));
  const batch = writeBatch(db);
  for (let i = 0; i < chunks; i++) {
    batch.set(doc(db, COLLECTION, chunkId(id, i)), {
      fileId: id,
      index: i,
      createdBy,
      name: file.name,
      data: Bytes.fromUint8Array(data.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES)),
    });
  }
  await batch.commit();
  return { id, chunks, name: file.name, size: formatFileSize(file.size), type: file.type || 'application/octet-stream' };
};

/** Read a file back and hand it to the browser to save. */
export const downloadRequestFile = async (file: RequestFile): Promise<void> => {
  if (!file.id || !file.chunks) throw new Error('not stored');
  if (ON_SERVER) return downloadFromServer(file.id, file.name);
  const parts = await Promise.all(
    Array.from({ length: file.chunks }, (_, i) => getDoc(doc(db, COLLECTION, chunkId(file.id!, i))))
  );
  const blob = new Blob(
    parts.map(snap => {
      if (!snap.exists()) throw new Error('missing chunk');
      return (snap.get('data') as Bytes).toUint8Array() as Uint8Array<ArrayBuffer>;
    }),
    { type: file.type }
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};

/** Stored files anywhere inside a saved draft's state (each form keeps its own shape). */
export const filesInDraftState = (state: string): RequestFile[] => {
  const found: RequestFile[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') {
      const v = value as Partial<RequestFile>;
      if (typeof v.id === 'string' && v.id.startsWith('rqf-') && typeof v.chunks === 'number') found.push(v as RequestFile);
      else Object.values(value).forEach(walk);
    }
  };
  try {
    walk(JSON.parse(state));
  } catch {
    // Not JSON: nothing to find
  }
  return found;
};

/** Remove a file that was taken off a form before it was sent. */
export const deleteRequestFile = async (file: RequestFile): Promise<void> => {
  if (!file.id || !file.chunks) return;
  if (ON_SERVER) return deleteFromServer(file.id);
  const batch = writeBatch(db);
  for (let i = 0; i < file.chunks; i++) batch.delete(doc(db, COLLECTION, chunkId(file.id, i)));
  await batch.commit();
};
