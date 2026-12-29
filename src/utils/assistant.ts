import { devActAsHeader } from './devActAs';
import { KnowledgeArticle } from '../types';
import { AssistantNote, buildContext } from './assistantPrompt';
import { rankArticles } from './relevance';

export { articleText } from './assistantPrompt';
export type { AssistantNote } from './assistantPrompt';

// Assistance: answers questions from the Knowledge Base and from sources the person adds
// (web links and pasted text). The page asks the company's own server (server-php, POST /assist),
// which holds the Claude key and has Claude read the links; the browser sends only what the person
// can already read, with their sign-in so nobody else can use the service.

/** POST /assist on the company server: see server-php/lib/assist.php. */
// The same server that serves the page, with the session cookie
const ASSIST_URL = '/assist';

export const MAX_URLS_PER_SOURCE = 20;

/** A set of sources the person keeps for asking questions about (kept in this browser). */
export interface AssistantSource {
  id: string;
  name: string;
  urls: string[];
  notes: AssistantNote[];
}

export type UrlStatus = 'ok' | 'failed' | 'unknown';

export interface AssistantAnswer {
  text: string;
  urls: { url: string; status: UrlStatus }[];
}

interface Sources {
  articles: KnowledgeArticle[];
  urls: string[];
  notes: AssistantNote[];
}

/** An error the server explained in Thai (shown as it is). */
class AssistError extends Error {}

const askServer = async <T>(body: Record<string, unknown>): Promise<T> => {
  const headers: Record<string, string> = { ...devActAsHeader(), 'content-type': 'application/json' };
  const res = await fetch(ASSIST_URL, {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: unknown };
  if (!res.ok) {
    throw new AssistError(typeof data.error === 'string' && data.error ? data.error : 'AI ตอบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
  }
  return data;
};

/** Friendly Thai messages for the errors people are likely to meet. */
export const assistantErrorMessage = (error: unknown): string => {
  if (error instanceof AssistError) return error.message;
  const text = String((error as { message?: string })?.message ?? error);
  if (/network|Failed to fetch|Load failed/i.test(text)) return 'เชื่อมต่อเซิร์ฟเวอร์ AI ไม่ได้ กรุณาลองใหม่';
  return 'AI ตอบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
};

/** Ask one question about the given articles, links and notes. */
export const askAssistant = async (question: string, sources: Sources): Promise<AssistantAnswer> => {
  const answer = await askServer<Partial<AssistantAnswer>>({
    question,
    // The closest articles first, so they still fit when long attachments fill the context
    context: buildContext(rankArticles(question, sources.articles), sources.notes),
    urls: sources.urls.slice(0, MAX_URLS_PER_SOURCE),
  });
  return {
    text: answer.text || 'AI ไม่ได้ส่งคำตอบกลับมา กรุณาลองใหม่',
    urls: Array.isArray(answer.urls) ? answer.urls : [],
  };
};

/** Three or four questions worth asking about these sources. */
export const suggestQuestions = async (sources: Sources): Promise<string[]> => {
  const context = buildContext(sources.articles, sources.notes);
  const urls = sources.urls.slice(0, MAX_URLS_PER_SOURCE);
  if (!context && urls.length === 0) return [];
  const { suggestions } = await askServer<{ suggestions?: unknown }>({ mode: 'suggest', context, urls });
  return Array.isArray(suggestions) ? suggestions.filter((q): q is string => typeof q === 'string' && !!q.trim()) : [];
};
