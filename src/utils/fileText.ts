import type { FileTextStatus } from '../types';

// Reads the words of a file attached to a Knowledge Base article, in the browser, so the AI can answer
// from it. PDF and Word readers are part of this web (no outside service) and load only when needed.

/** The most text kept per file: what the AI reads as context in one question. */
export const MAX_FILE_TEXT_CHARS = 60000;

/** File types whose words are read. */
export const READABLE_FILE_TYPES = ['.pdf', '.docx', '.txt'];

export interface FileText {
  status: FileTextStatus;
  text: string;
  /** True when the text was longer than MAX_FILE_TEXT_CHARS and was cut. */
  cut: boolean;
}

const extensionOf = (name: string) => name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? '';

/** Same line breaks everywhere, no spaces at line ends, no runs of empty lines. */
const tidy = (text: string) =>
  text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.replace(/[ \t\u00A0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const readPdf = async (file: File): Promise<string> => {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    // The worker file is bundled with the web by Vite
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      pages.push(
        content.items.map(item => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join('')
      );
    }
    return pages.join('\n\n');
  } finally {
    await task.destroy();
  }
};

const readDocx = async (file: File): Promise<string> => {
  const mammoth = await import('mammoth');
  const data = await file.arrayBuffer();
  // The browser build takes an ArrayBuffer; the Node build (tests) a Buffer
  const NodeBuffer = (globalThis as { Buffer?: { from: (data: ArrayBuffer) => unknown } }).Buffer;
  const input = NodeBuffer ? { buffer: NodeBuffer.from(data) } : { arrayBuffer: data };
  const result = await mammoth.extractRawText(input as { arrayBuffer: ArrayBuffer });
  return result.value;
};

/** The words of a PDF, Word (.docx) or .txt file, or why there are none. Never throws. */
export const extractFileText = async (file: File): Promise<FileText> => {
  const none = (status: FileTextStatus): FileText => ({ status, text: '', cut: false });
  const extension = extensionOf(file.name);
  if (!READABLE_FILE_TYPES.includes(extension)) return none('unsupported');
  let raw: string;
  try {
    raw = extension === '.pdf' ? await readPdf(file) : extension === '.docx' ? await readDocx(file) : await file.text();
  } catch (error) {
    console.warn('Could not read the file text:', error);
    return none('error');
  }
  const text = tidy(raw);
  if (!text) return none('empty');
  return text.length > MAX_FILE_TEXT_CHARS
    ? { status: 'ok', text: text.slice(0, MAX_FILE_TEXT_CHARS), cut: true }
    : { status: 'ok', text, cut: false };
};
