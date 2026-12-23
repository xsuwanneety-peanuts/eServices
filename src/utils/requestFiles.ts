import { formatFileSize } from './kbFiles';
import { deleteFromServer, downloadFromServer, uploadToServer } from './serverApi';

// Files attached to requests, kept on the DeskOS server (/api/files). A file is saved the moment
// it is picked, so drafts keep it.

export const MAX_REQUEST_FILE_BYTES = 5 * 1024 * 1024;

/** What a request (or a draft) keeps about an attached file. */
export interface RequestFile {
  name: string;
  /** Shown as text, e.g. "720 KB". */
  size: string;
  type: string;
  /** Stored file; missing on attachments from before upload existed (name only). */
  id?: string;
  /** Always 1 for files on the server (older files were stored in pieces). */
  chunks?: number;
  /** Which document this file is, when the form asks for each one in its own slot (e.g. ภ.พ.20). */
  label?: string;
}

/** Save a picked file and return what the form keeps about it. */
export const uploadRequestFile = async (file: File): Promise<RequestFile> => {
  const id = await uploadToServer(file, 'request', '');
  return { id, chunks: 1, name: file.name, size: formatFileSize(file.size), type: file.type || 'application/octet-stream' };
};

/** Read a file back and hand it to the browser to save. */
export const downloadRequestFile = async (file: RequestFile): Promise<void> => {
  if (!file.id || !file.chunks) throw new Error('not stored');
  return downloadFromServer(file.id, file.name);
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
  return deleteFromServer(file.id);
};
