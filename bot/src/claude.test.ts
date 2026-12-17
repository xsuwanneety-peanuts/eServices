// npm test (in bot/): askClaude against a fake network, so no key and no cost.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { askClaude } from './claude.ts';
import type { Env } from './env.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

interface Call {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
}

/** Answers every request with the next of $replies (status, JSON body), recording each call. */
const fakeApi = (...replies: [number, unknown][]) => {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body ?? '{}')),
    });
    const [status, body] = replies[Math.min(calls.length, replies.length) - 1];
    return new Response(JSON.stringify(body), {
      status,
      // No waiting between tries in tests
      headers: { 'content-type': 'application/json', 'retry-after-ms': '0' },
    });
  }) as typeof fetch;
  return calls;
};

const message = (content: unknown[], stopReason = 'end_turn') => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  content,
  stop_reason: stopReason,
  usage: { input_tokens: 10, output_tokens: 5 },
});

const env = (extra: Partial<Env> = {}) => ({ ANTHROPIC_API_KEY: 'test-key', ...extra }) as Env;
const ask = (e = env()) => askClaude('กฎของบอท', 'คำถาม', e, new AbortController().signal);

test('returns the text blocks joined, skipping thinking', async () => {
  fakeApi([200, message([{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: ' ลาป่วยได้ 30 วันค่ะ ' }])]);
  assert.equal(await ask(), 'ลาป่วยได้ 30 วันค่ะ');
});

test('sends the system rules, the question, low effort and the key', async () => {
  const calls = fakeApi([200, message([{ type: 'text', text: 'ok' }])]);
  await ask();
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/v1\/messages/);
  // The SDK picks the header (1.22 sends Authorization: Bearer); only that the key goes out matters
  const auth = calls[0].headers.get('x-api-key') ?? calls[0].headers.get('authorization');
  assert.match(auth ?? '', /test-key/);
  assert.equal(calls[0].body.model, 'claude-opus-5-5');
  assert.equal(calls[0].body.system, 'กฎของบอท');
  assert.deepEqual(calls[0].body.messages, [{ role: 'user', content: 'คำถาม' }]);
  assert.deepEqual(calls[0].body.output_config, { effort: 'low' });
});

test('the default model asks for server-side fallback on a refusal', async () => {
  const calls = fakeApi([200, message([{ type: 'text', text: 'ok' }])]);
  await ask();
  assert.equal(calls[0].body.fallbacks, 'default');
  assert.match(calls[0].headers.get('anthropic-beta') ?? '', /server-side-fallback-2026-07-01/);
});

test('a model without fallback support (Haiku) sends neither the field nor the beta', async () => {
  const calls = fakeApi([200, message([{ type: 'text', text: 'ok' }])]);
  await ask(env({ CLAUDE_MODEL: 'claude-haiku-5-5' }));
  assert.equal(calls[0].body.model, 'claude-haiku-5-5');
  assert.equal('fallbacks' in calls[0].body, false);
  assert.doesNotMatch(calls[0].headers.get('anthropic-beta') ?? '', /fallback/);
});

test('a refusal gives the polite Thai message', async () => {
  fakeApi([200, message([], 'refusal')]);
  assert.match(await ask(), /ตอบคำถามนี้ไม่ได้/);
});

test('overloaded (529) twice: one retry, then "busy"', async () => {
  const calls = fakeApi([529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }]);
  assert.match(await ask(), /หนาแน่น/);
  assert.equal(calls.length, 2, 'one retry');
});

test('overloaded once, then an answer', async () => {
  fakeApi([529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }], [200, message([{ type: 'text', text: 'ได้แล้วค่ะ' }])]);
  assert.equal(await ask(), 'ได้แล้วค่ะ');
});

test('rate limited (429): the quota message', async () => {
  fakeApi([429, { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }]);
  assert.match(await ask(), /โควตา/);
});

test('no credit or a wrong key is thrown, so the Worker log shows why', async () => {
  fakeApi([400, { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low' } }]);
  await assert.rejects(ask(), /credit balance is too low/);
});

test('an empty answer gives the "could not find" message', async () => {
  fakeApi([200, message([])]);
  assert.match(await ask(), /หาคำตอบไม่ได้/);
});
