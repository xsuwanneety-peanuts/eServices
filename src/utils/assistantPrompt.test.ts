import { describe, expect, it } from 'vitest';
import type { KnowledgeArticle } from '../types';
import { articleText } from './assistantPrompt';

const article = (attachments: KnowledgeArticle['attachments']): KnowledgeArticle =>
  ({
    id: 'kb-1',
    title: 'ระเบียบการลา',
    summary: 'สรุป',
    departmentId: 'hr',
    tags: [],
    updatedAt: '23.12.2026',
    readMinutes: 1,
    sections: [],
    body: 'เนื้อหาบทความ',
    attachments,
  }) as KnowledgeArticle;

describe('articleText', () => {
  it('adds the text read from each attachment, under its file name', () => {
    const text = articleText(
      article([
        { id: 'f1', name: 'ระเบียบ.pdf', size: 10, type: 'application/pdf', chunks: 1, text: 'ลาป่วยเกิน 3 วันต้องมีใบรับรองแพทย์' },
        { id: 'f2', name: 'รูป.png', size: 10, type: 'image/png', chunks: 1 },
      ])
    );
    expect(text).toBe('ระเบียบการลา\nสรุป\nเนื้อหาบทความ\n[ไฟล์แนบ: ระเบียบ.pdf]\nลาป่วยเกิน 3 วันต้องมีใบรับรองแพทย์');
  });

  it('is the article alone when no attachment has text', () => {
    expect(articleText(article(undefined))).toBe('ระเบียบการลา\nสรุป\nเนื้อหาบทความ');
  });
});
