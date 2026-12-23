import type { KnowledgeArticle } from '../types';

// The context the Assistance page sends to the server (server-php/lib/assist.php, which holds the
// rules and asks Claude), shared with the Microsoft Teams bot (bot/src/index.ts) and copied by the
// PHP bot (server-php/lib/knowledge.php), so all of them read the Knowledge Base the same way.

/** How much text is sent as context at most (the server cuts at the same length). */
export const MAX_CONTEXT_CHARS = 60000;

export interface AssistantNote {
  id: string;
  title: string;
  content: string;
}

/** An article as plain text: built-in ones are sections, employee-written ones have a body. */
export const articleText = (article: KnowledgeArticle): string => {
  const parts = [article.title, article.summary];
  if (article.body) parts.push(article.body);
  article.sections.forEach(section => {
    parts.push(`## ${section.heading}`);
    section.paragraphs?.forEach(p => parts.push(p));
    section.steps?.forEach((step, i) => parts.push(`${i + 1}. ${step}`));
    if (section.tip) parts.push(`เคล็ดลับ: ${section.tip}`);
  });
  // Words read from the attached files (PDF, Word, .txt) belong to the article too
  article.attachments?.forEach(file => {
    if (file.text?.trim()) parts.push(`[ไฟล์แนบ: ${file.name}]\n${file.text.trim()}`);
  });
  return parts.filter(Boolean).join('\n');
};

/**
 * Everything sent as context, cut to MAX_CONTEXT_CHARS: what the person pasted for this question
 * first, then the articles. Last in a long context is the easiest for the model to miss, and the
 * first to be cut. (Links are read by the server, not sent as text.)
 */
export const buildContext = (articles: KnowledgeArticle[], notes: AssistantNote[]): string => {
  const sections: string[] = [];
  let total = 0;
  const add = (label: string, text: string) => {
    const room = MAX_CONTEXT_CHARS - total;
    if (room <= 0) return;
    const snippet = text.trim().slice(0, room);
    total += snippet.length;
    sections.push(`[${label}]\n${snippet}`);
  };
  notes.forEach(n => add(`ข้อความอ้างอิง: ${n.title.trim() || 'เอกสารเพิ่มเติม'}`, n.content));
  articles.forEach(a => add(`บทความ Knowledge Base: ${a.title}`, articleText(a)));
  return sections.join('\n\n---\n\n');
};
