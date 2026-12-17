import Anthropic from '@anthropic-ai/sdk';
import type { Env } from './env';

// Asks Claude (Anthropic Messages API) through the official SDK, with the same choices as
// server-php/lib/claude.php, so the bot answers alike after the move.

/** Default model: the current Opus. CLAUDE_MODEL can name another, e.g. claude-haiku-5-5 (cheaper). */
export const CLAUDE_DEFAULT_MODEL = 'claude-opus-5-5';
/** Room for the model's own thinking plus a chat-length answer. */
const MAX_TOKENS = 4096;
/** Chat answers from a few articles: low effort keeps them quick and cheap. */
const EFFORT = 'low';
/** One more try (two in all) on 429/5xx/529; the SDK waits between tries itself. */
const MAX_RETRIES = 1;
/** Longest wait for one try; the caller's signal still ends everything at its own budget. */
const TRY_TIMEOUT_MS = 15_000;
/**
 * Models that take server-side fallback: if a safety check declines the request, the API retries
 * it on another model in the same call. Other models reject the field.
 */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);

/** The answer text, or one of the Thai "try again" messages. Throws only for errors that need IT. */
export const askClaude = async (system: string, userText: string, env: Env, signal: AbortSignal): Promise<string> => {
  const model = env.CLAUDE_MODEL || CLAUDE_DEFAULT_MODEL;
  const withFallback = FALLBACK_MODELS.has(model);
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: MAX_RETRIES, timeout: TRY_TIMEOUT_MS });
  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await client.beta.messages.create(
      {
        model,
        max_tokens: MAX_TOKENS,
        system,
        messages: [{ role: 'user', content: userText }],
        output_config: { effort: EFFORT },
        ...(withFallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      },
      { signal }
    );
  } catch (error) {
    // The caller's own time budget ran out: let it say so
    if (signal.aborted) throw error;
    if (error instanceof Anthropic.RateLimitError) {
      console.warn('Claude rate limited (429)');
      return 'ตอนนี้มีคนถามเยอะเกินโควตาของ AI ลองถามใหม่อีกสักครู่นะคะ';
    }
    if (error instanceof Anthropic.APIConnectionTimeoutError || error instanceof Anthropic.APIConnectionError) {
      console.warn('Claude gave no answer', error.message);
      return 'ตอนนี้ระบบ AI ตอบช้ามาก ลองถามใหม่อีกสักครู่นะคะ';
    }
    if (error instanceof Anthropic.InternalServerError || (error instanceof Anthropic.APIError && error.status === 529)) {
      console.warn(`Claude unavailable (${error.status})`);
      return 'ตอนนี้ระบบ AI มีคนใช้งานหนาแน่น ลองถามใหม่อีกสักครู่นะคะ';
    }
    // 400, 401 (wrong key), 402/403 (billing, e.g. "credit balance is too low"), 404 (model):
    // the bot's sorry message, and the reason in the Worker log (never the key)
    throw error;
  }
  // Declined by a safety check on every model the fallback tried
  if (response.stop_reason === 'refusal') {
    return 'ขอโทษค่ะ หนูตอบคำถามนี้ไม่ได้ ลองถามใหม่ด้วยคำอื่น หรือติดต่อหน่วยงานที่รับผิดชอบนะคะ';
  }
  const text = response.content
    .map(block => (block.type === 'text' ? block.text : ''))
    .join('')
    .trim();
  return text || 'ขอโทษค่ะ หนูหาคำตอบไม่ได้ ลองถามใหม่ด้วยคำอื่นนะคะ';
};
