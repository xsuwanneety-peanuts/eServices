// npm run export:knowledge
// Writes the built-in Knowledge Base articles (src/data/knowledgeBase.ts) to
// server-php/data/knowledge.json for the PHP Teams bot. Run it again after changing those articles.
// Also writes server-php/tests/fixtures/relevance.json: what the TypeScript code picks for sample
// questions, so the PHP tests check that the bot picks the same articles.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const load = async path => (await runnerImport(resolve(root, path), { configFile: false, logLevel: 'error' })).module;

const { KNOWLEDGE_ARTICLES } = await load('src/data/knowledgeBase.ts');
const { articleText, buildContext } = await load('src/utils/assistantPrompt.ts');
const { relevantArticles } = await load('bot/src/relevance.ts');

const write = (path, data) => {
  const file = resolve(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  console.log(`wrote ${path}`);
};

// Only what the bot reads
const articles = KNOWLEDGE_ARTICLES.map(a => ({
  id: a.id,
  title: a.title,
  summary: a.summary,
  tags: a.tags,
  sections: a.sections,
  ...(a.body ? { body: a.body } : {}),
}));
write('server-php/data/knowledge.json', articles);

const questions = [
  'ลาป่วยต้องแนบใบรับรองแพทย์ไหม',
  'เชื่อมต่อ VPN จากบ้านยังไง',
  'เบิกค่าเดินทางต้องใช้ใบเสร็จอะไรบ้าง',
  'Power Automate flow failed how to fix',
  'ส่งอีเมลสรุปงานค้างอัตโนมัติ',
  'วันนี้อากาศเป็นยังไง',
];
write('server-php/tests/fixtures/relevance.json', {
  picks: questions.map(q => ({ question: q, ids: relevantArticles(q, KNOWLEDGE_ARTICLES).map(a => a.id) })),
  texts: KNOWLEDGE_ARTICLES.slice(0, 2).map(a => ({ id: a.id, text: articleText(a) })),
  context: { ids: KNOWLEDGE_ARTICLES.slice(0, 2).map(a => a.id), text: buildContext(KNOWLEDGE_ARTICLES.slice(0, 2), []) },
});
