<?php
// Asks Claude through the Anthropic Messages API (POST /v1/messages).
//
// Plain HTTP with curl rather than the official PHP SDK: the SDK needs Composer and a newer PHP,
// and this server must run without Composer on PHP 5.6 to 8.x.
//
// DRAFT, off by default: used only when config.php sets AI_PROVIDER to 'claude' (the team is still
// deciding who pays for the Claude API). The default is Gemini (lib/gemini.php).

define('CLAUDE_URL', 'https://api.anthropic.com/v1/messages');
define('CLAUDE_MODEL', 'claude-opus-5-5');
define('ANTHROPIC_VERSION', '2026-10-21');
/** If a request is declined by a safety check, the API retries it on another model in the same call. */
define('FALLBACK_BETA', 'server-side-fallback-2026-07-01');
/** Room for the model's own thinking plus a chat-length answer. */
define('CLAUDE_MAX_TOKENS', 4096);
/** Chat answers from a few articles: low effort keeps them quick. */
define('CLAUDE_EFFORT', 'low');
/** Tries per question: a busy or overloaded API often answers the second time. */
define('CLAUDE_ATTEMPTS', 2);

/** Models that take server-side fallback ("fallbacks": "default"); others reject the field. */
function claude_fallback_models()
{
    return array('claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5');
}

/** Statuses worth one more try: rate limit, server error, unavailable, overloaded. */
function claude_retry_statuses()
{
    return array(429, 500, 503, 529);
}

/** The request body (system rules, one question, low effort, server-side fallback where offered). */
function claude_request_body($systemInstruction, $userText, $model)
{
    $request = array(
        'model' => $model,
        'max_tokens' => CLAUDE_MAX_TOKENS,
        'system' => $systemInstruction,
        'messages' => array(array('role' => 'user', 'content' => $userText)),
        'output_config' => array('effort' => CLAUDE_EFFORT),
    );
    if (in_array($model, claude_fallback_models(), true)) $request['fallbacks'] = 'default';
    return json_encode($request, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

/** The text blocks of a reply joined (thinking and fallback blocks are skipped). */
function claude_text($data)
{
    $text = '';
    if (isset($data['content']) && is_array($data['content'])) {
        foreach ($data['content'] as $block) {
            if (isset($block['type'], $block['text']) && $block['type'] === 'text' && is_string($block['text'])) {
                $text .= $block['text'];
            }
        }
    }
    return trim($text);
}

/**
 * The answer text, or one of the Thai "try again" messages. $deadline is a microtime(true)
 * value; $clock returns the current one (tests pass a fake).
 */
function claude_answer($systemInstruction, $userText, $config, $http, $deadline, $clock)
{
    $model = $config['CLAUDE_MODEL'] !== '' ? $config['CLAUDE_MODEL'] : CLAUDE_MODEL;
    $body = claude_request_body($systemInstruction, $userText, $model);
    $headers = array(
        'Content-Type' => 'application/json',
        'x-api-key' => $config['ANTHROPIC_API_KEY'],
        'anthropic-version' => ANTHROPIC_VERSION,
    );
    if (in_array($model, claude_fallback_models(), true)) $headers['anthropic-beta'] = FALLBACK_BETA;
    $res = null;
    for ($try = 1; $try <= CLAUDE_ATTEMPTS; $try++) {
        $left = $deadline - call_user_func($clock);
        if ($left <= 0) throw new BudgetSpent('budget spent');
        try {
            $res = call_user_func($http, 'POST', CLAUDE_URL, $headers, $body, $left);
        } catch (Exception $e) {
            if (call_user_func($clock) >= $deadline) throw new BudgetSpent('budget spent');
            log_line('Claude gave no answer (try ' . $try . ')');
            $res = null;
            continue;
        }
        if (!in_array($res['status'], claude_retry_statuses(), true)) break;
        log_line('Claude unavailable (' . $res['status'] . ', try ' . $try . ')');
    }
    if ($res === null) return 'ตอนนี้ระบบ AI ตอบช้ามาก ลองถามใหม่อีกสักครู่นะคะ';
    if ($res['status'] === 429) return 'ตอนนี้มีคนถามเยอะเกินโควตาของ AI ลองถามใหม่อีกสักครู่นะคะ';
    if (in_array($res['status'], claude_retry_statuses(), true)) return 'ตอนนี้ระบบ AI มีคนใช้งานหนาแน่น ลองถามใหม่อีกสักครู่นะคะ';
    // 400 (bad request), 401 (wrong key), 402 (billing), 403, 404 (model): the bot's sorry message
    // Anthropic's own reason (for example "credit balance is too low") helps selftest.php; it never holds the key
    if ($res['status'] < 200 || $res['status'] >= 300) throw new Exception('Claude error ' . $res['status'] . claude_error_reason($res['body']));
    $data = json_decode($res['body'], true);
    if (!is_array($data)) throw new Exception('Claude bad reply');
    // Declined by a safety check, on every model the fallback tried
    if (isset($data['stop_reason']) && $data['stop_reason'] === 'refusal') {
        return 'ขอโทษค่ะ หนูตอบคำถามนี้ไม่ได้ ลองถามใหม่ด้วยคำอื่น หรือติดต่อหน่วยงานที่รับผิดชอบนะคะ';
    }
    $text = claude_text($data);
    return $text !== '' ? $text : 'ขอโทษค่ะ หนูหาคำตอบไม่ได้ ลองถามใหม่ด้วยคำอื่นนะคะ';
}

/** ': <type>: <message>' from an API error body, cut short; empty when there is none. */
function claude_error_reason($body)
{
    $data = json_decode((string) $body, true);
    if (!isset($data['error']['message']) || !is_string($data['error']['message'])) return '';
    $type = isset($data['error']['type']) && is_string($data['error']['type']) ? $data['error']['type'] . ': ' : '';
    return ': ' . $type . substr($data['error']['message'], 0, 160);
}
