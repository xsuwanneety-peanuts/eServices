import { KNOWLEDGE_ARTICLES } from '../../src/data/knowledgeBase';
import { buildContext } from '../../src/utils/assistantPrompt';
import { askClaude } from './claude';
import type { Env } from './env';
import { readOpenArticles } from './firestore';
import { handleIncomingEmail, type IncomingEmail } from './emailHandler';
import { relevantArticles } from './relevance';
import { postToWorkflow, questionFromTeamsText, teamsReply, verifyTeamsSignature } from './teams';

// "น้องบอท": the JMI E-Service assistant for Microsoft Teams, on Cloudflare Workers (free plan).
//
//   POST /teams   Teams outgoing webhook. Answers from Knowledge Base articles open to every
//                 department; department-only articles are never used, because the webhook
//                 does not say who is asking.
//   POST /ask     JSON API for other tools: {"question": "..."} -> {"answer": "..."}.
//                 Only when the API_TOKEN secret is set; call with "Authorization: Bearer <token>".
//   GET  /        Health check.

/** Teams drops a webhook reply that takes longer than 5 seconds. */
const TEAMS_BUDGET_MS = 4500;
/** A late answer, posted through the Workflow, may take this long (Workers allow 30 s). */
const LATE_BUDGET_MS = 27_000;

/** The part of Cloudflare's execution context used here: work that continues after replying. */
interface WorkerContext {
  waitUntil(promise: Promise<unknown>): void;
}

const HELP =
  'สวัสดีค่ะ หนูคือผู้ช่วย JMI E-Service 😊 พิมพ์ @ชื่อบอท ตามด้วยคำถามได้เลย เช่น "ลาป่วยต้องแนบใบรับรองแพทย์ไหม" ' +
  'หนูจะตอบจากบทความใน Knowledge Base ที่เปิดให้ทุกหน่วยงานอ่านก่อน ถ้าไม่มีจะตอบจากความรู้ทั่วไปและบอกให้รู้ค่ะ';

/**
 * The Assistance rules answer only from the Knowledge Base. In Teams people also ask everyday
 * questions, so the bot may fall back on general knowledge, labelled as such.
 */
const BOT_INSTRUCTION = `คุณคือ "น้องใจ" ผู้ช่วยของระบบ JMI E-Service ใน Microsoft Teams ตอบเป็นภาษาไทย สุภาพ เป็นกันเอง กระชับ และเป็นระเบียบ แทนตัวเองว่า "หนู" และลงท้ายด้วย "ค่ะ/คะ" เสมอ (ห้ามใช้ "ผม" หรือ "ครับ") ไม่ต้องทักทายหรือแนะนำตัวก่อนตอบ
วิธีตอบ:
1. ดู [บทความ Knowledge Base] ที่ให้มาก่อน ถ้ามีข้อมูลที่ตอบคำถามได้ ให้ตอบจากบทความนั้น และบอกชื่อบทความที่ใช้
2. ถ้าบทความไม่มีคำตอบ หรือไม่มีบทความเลย ห้ามตอบแค่ว่าไม่พบ ให้ขึ้นต้นด้วยบรรทัด "ℹ️ ไม่พบเรื่องนี้ใน Knowledge Base ของบริษัท ข้อมูลต่อไปนี้เป็นความรู้ทั่วไป" แล้วตอบคำถามให้ครบจากความรู้ทั่วไปของคุณ
3. เรื่องระเบียบ สวัสดิการ หรือขั้นตอนเฉพาะของบริษัทที่ไม่มีในบทความ ให้ตอบตามหลักทั่วไป (เช่น กฎหมายแรงงานไทย) แล้วแนะนำให้ตรวจสอบกับหน่วยงานที่รับผิดชอบ ห้ามแต่งว่าเป็นระเบียบของบริษัท
4. ห้ามแต่งชื่อบทความ ชื่อคน เบอร์โทร หรือลิงก์ที่ไม่มีในข้อมูล
5. ใช้ Markdown (ตัวหนา รายการ) ให้อ่านง่ายใน Teams ไม่ต้องใช้หัวข้อใหญ่`;

const FOOTER =
  '\n\n_ตอบจาก Knowledge Base ของ JMI E-Service (บทความที่ทุกหน่วยงานอ่านได้) และความรู้ทั่วไปของ AI โปรดตรวจสอบก่อนนำไปใช้_';

/** Ask Claude with the bot rules and the open Knowledge Base. */
const answer = async (question: string, env: Env, signal: AbortSignal): Promise<string> => {
  const stored = await readOpenArticles(env, signal);
  const all = [...stored, ...KNOWLEDGE_ARTICLES];
  // Only the closest articles go to Claude (a whole Knowledge Base is too slow and costly for Teams);
  // the titles of the rest let it point people to them
  const picked = relevantArticles(question, all);
  const others = all.filter(a => !picked.includes(a)).map(a => `- ${a.title}`);
  const context = [
    buildContext(picked, []),
    others.length ? `[บทความอื่นใน Knowledge Base (มีแค่ชื่อ)]\n${others.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');
  const userText = `คำถามของผู้ใช้:\n${question}\n\nข้อมูลอ้างอิงทั้งหมด:\n${context}`;
  return askClaude(BOT_INSTRUCTION, userText, env, signal);
};

/** Answer within the time budget, or say so instead of letting Teams time out. */
const answerInTime = async (question: string, env: Env, budgetMs: number) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), budgetMs);
  try {
    return await answer(question, env, controller.signal);
  } catch (error) {
    if (controller.signal.aborted) {
      console.warn(`answer timed out after ${budgetMs}ms`, error);
      return 'หนูใช้เวลาค้นนานเกินไปค่ะ ลองถามอีกครั้งนะคะ (ครั้งถัดไปจะเร็วขึ้น)';
    }
    console.error('answer failed', error);
    return 'ขอโทษค่ะ ตอนนี้หนูตอบไม่ได้ ลองใหม่อีกครั้ง หรือติดต่อฝ่าย Information Technology นะคะ';
  } finally {
    clearTimeout(timer);
  }
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

export default {
  async fetch(request: Request, env: Env, ctx: WorkerContext): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/') {
      return json({ ok: true, service: 'JMI E-Service Teams bot' });
    }

    if (request.method === 'POST' && url.pathname === '/teams') {
      const raw = await request.text();
      if (!(await verifyTeamsSignature(raw, request.headers.get('authorization'), env.TEAMS_HMAC_SECRET))) {
        return new Response('Unauthorized', { status: 401 });
      }
      let activity: { text?: string; from?: { name?: string } };
      try {
        activity = JSON.parse(raw);
      } catch {
        return new Response('Bad request', { status: 400 });
      }
      const question = questionFromTeamsText(activity.text ?? '');
      if (question.length < 2) return teamsReply(HELP);

      // Without a Workflow to post late answers, the answer has to fit in Teams' 5 seconds
      if (!env.TEAMS_WORKFLOW_URL) {
        return teamsReply((await answerInTime(question, env, TEAMS_BUDGET_MS)) + FOOTER);
      }
      // With one: every answer goes to the channel itself as a card through the Workflow, so
      // people see it without opening the thread. The webhook reply (always in the thread) is
      // only a short note.
      const asker = activity.from?.name?.trim() || '';
      ctx.waitUntil(
        answerInTime(question, env, LATE_BUDGET_MS)
          .then(text => postToWorkflow(env.TEAMS_WORKFLOW_URL!, asker, question, text + FOOTER))
          .catch(error => console.error('posting the answer failed', error))
      );
      return teamsReply('รับคำถามแล้วค่ะ คำตอบจะขึ้นเป็นข้อความใหม่ในแชนเนลในไม่กี่วินาทีนะคะ 👇');
    }

    if (request.method === 'POST' && url.pathname === '/ask') {
      if (!env.API_TOKEN || request.headers.get('authorization') !== `Bearer ${env.API_TOKEN}`) {
        return json({ error: 'unauthorized' }, 401);
      }
      const body = (await request.json().catch(() => ({}))) as { question?: unknown };
      const question = typeof body.question === 'string' ? body.question.trim() : '';
      if (!question) return json({ error: 'question is required' }, 400);
      return json({ answer: await answerInTime(question, env, 25_000) });
    }

    return new Response('Not found', { status: 404 });
  },

  /** Email Routing: mail to the ticket address becomes a ticket (see bot/README.md). */
  async email(message: IncomingEmail, env: Env): Promise<void> {
    try {
      console.log('email-to-ticket', await handleIncomingEmail(message, env));
    } catch (error) {
      // Refusing tells the sender's mail server it was not delivered, instead of losing it quietly
      console.error('email-to-ticket failed', error);
      message.setReject('The ticket system could not take this email. Please try again later.');
    }
  },
};
