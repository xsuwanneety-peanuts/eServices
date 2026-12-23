import { describe, expect, it } from 'vitest';
import articles from '../../server-php/tests/fixtures/knowledge.json';
import fixture from '../../server-php/tests/fixtures/relevance.json';
import type { KnowledgeArticle } from '../types';
import { rankArticles, relevantArticles } from './relevance';

// The same sample articles and questions as the PHP tests (server-php/tests/knowledge_test.php), so
// the Assistance page and the Teams bot pick the same articles.
const sample = articles as unknown as KnowledgeArticle[];
const ids = (list: KnowledgeArticle[]) => list.map(a => a.id);

describe('relevantArticles', () => {
  it('picks the same articles as the PHP bot for every sample question', () => {
    for (const pick of fixture.picks) {
      expect(ids(relevantArticles(pick.question, sample)), pick.question).toEqual(pick.ids);
    }
  });

  it('picks nothing for a question that matches no article', () => {
    expect(relevantArticles('zz', sample)).toEqual([]);
  });
});

describe('rankArticles', () => {
  it('puts the closest articles first and keeps every other one after them, in list order', () => {
    const ranked = rankArticles('เชื่อมต่อ VPN จากบ้านยังไง', sample);
    expect(ids(ranked).slice(0, 3)).toEqual(['kb-it-vpn', 'kb-pa-intro', 'kb-pa-approval']);
    expect(ranked).toHaveLength(sample.length);
    const rest = ids(sample).filter(id => !['kb-it-vpn', 'kb-pa-intro', 'kb-pa-approval'].includes(id));
    expect(ids(ranked).slice(3)).toEqual(rest);
  });

  it('keeps the list as it is when there is no question', () => {
    expect(ids(rankArticles('', sample))).toEqual(ids(sample));
  });
});
