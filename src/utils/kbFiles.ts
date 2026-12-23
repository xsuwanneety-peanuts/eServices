import { KbAttachment } from '../types';
import { deleteFromServer, downloadFromServer, uploadToServer } from './serverApi';

// Knowledge Base attachments, kept on the DeskOS server (/api/files). The server lets only the
// article's readers download them.

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_FILES_PER_ARTICLE = 5;

export const formatFileSize = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Save a file and return what the article keeps about it. */
export const uploadKbFile = async (file: File, _createdBy: string, articleId: string): Promise<KbAttachment> => {
  const id = await uploadToServer(file, 'article', articleId);
  return { id, name: file.name, size: file.size, type: file.type || 'application/octet-stream', chunks: 1 };
};

/** Read a file back and hand it to the browser to open or save. */
export const downloadKbFile = async (attachment: KbAttachment): Promise<void> =>
  downloadFromServer(attachment.id, attachment.name);

/** Remove files (when an attachment or its whole article is deleted). */
export const deleteKbFiles = async (attachments: KbAttachment[]): Promise<void> => {
  await Promise.all(attachments.map(a => deleteFromServer(a.id)));
};
