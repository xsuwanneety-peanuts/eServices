import type { KnowledgeArticle } from '../types';
import { articleText } from './assistantPrompt';

// Which Knowledge Base articles are closest to a question. Same scoring as the Teams bot
// (server-php/lib/knowledge.php, relevant_articles), checked against the same sample questions.

interface Pieces {
  thai: Set<string>;
  words: Set<string>;
}

/** Thai two-letter pieces and English/number words of a text. */
const textPieces = (text: string): Pieces => {
  const thai = new Set<string>();
  for (const run of text.match(/[\u0E00-\u0E7F]+/g) ?? []) {
    const letters = Array.from(run);
    for (let i = 0; i < letters.length - 1; i++) thai.add(letters[i] + letters[i + 1]);
  }
  const words = new Set(text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []);
  return { thai, words };
};

/** How much of the question appears in the article; title, summary and tags count double. */
const articleScore = (asked: Pieces, article: KnowledgeArticle): number => {
  const head = textPieces(`${article.title ?? ''} ${article.summary ?? ''} ${(article.tags ?? []).join(' ')}`);
  const body = textPieces(articleText(article));
  let total = 0;
  asked.thai.forEach(piece => {
    total += head.thai.has(piece) ? 2 : body.thai.has(piece) ? 1 : 0;
  });
  // A whole English word says more than a pair of Thai letters
  asked.words.forEach(word => {
    total += head.words.has(word) ? 6 : body.words.has(word) ? 3 : 0;
  });
  return total;
};

/** The articles most related to the question, best first (at most `limit`); ties keep list order. */
export const relevantArticles = (question: string, articles: KnowledgeArticle[], limit = 3): KnowledgeArticle[] => {
  const asked = textPieces(question);
  return articles
    .map((article, index) => ({ article, index, score: articleScore(asked, article) }))
    .filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map(row => row.article);
};

/**
 * Every article, the ones closest to the question first. The context has room for about 60,000
 * characters, so with long attachments the articles at the end may not fit: those should be the least related.
 */
export const rankArticles = (question: string, articles: KnowledgeArticle[], limit = 3): KnowledgeArticle[] => {
  if (!question.trim()) return articles;
  const first = relevantArticles(question, articles, limit);
  return [...first, ...articles.filter(a => !first.includes(a))];
};
