<?php
// Asks Claude through the Anthropic Messages API (POST /v1/messages).
//
// Plain HTTP with curl rather than the official PHP SDK: the SDK needs Composer, and this server
// runs without Composer (section 15.1 of the design).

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

/** The bot's request (system rules, one question, low effort, server-side fallback where offered). */
function claude_request($systemInstruction, $userText, $model)
{
    $request = array(
        'model' => $model,
        'max_tokens' => CLAUDE_MAX_TOKENS,
        'system' => $systemInstruction,
        'messages' => array(array('role' => 'user', 'content' => $userText)),
        'output_config' => array('effort' => CLAUDE_EFFORT),
    );
    if (in_array($model, claude_fallback_models(), true)) $request['fallbacks'] = 'default';
    return $request;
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
 * Sends one Messages API request (an array) and returns array('data' => decoded reply, 'message' => null),
 * or array('data' => null, 'message' => Thai "try again" text) when Claude is busy, out of quota or
 * silent after two tries. Throws BudgetSpent when $deadline (a microtime(true) value; $clock returns
 * the current one) has passed, and Exception for errors that need IT (wrong key, no credit, bad request).
 */
function claude_post($request, $config, $http, $deadline, $clock)
{
    $headers = array(
        'Content-Type' => 'application/json',
        'x-api-key' => $config['ANTHROPIC_API_KEY'],
        'anthropic-version' => ANTHROPIC_VERSION,
    );
    if (isset($request['fallbacks'])) $headers['anthropic-beta'] = FALLBACK_BETA;
    $body = json_encode($request, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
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
    if ($res === null) return array('data' => null, 'message' => 'ตอนนี้ระบบ AI ตอบช้ามาก ลองถามใหม่อีกสักครู่นะคะ');
    if ($res['status'] === 429) return array('data' => null, 'message' => 'ตอนนี้มีคนถามเยอะเกินโควตาของ AI ลองถามใหม่อีกสักครู่นะคะ');
    if (in_array($res['status'], claude_retry_statuses(), true)) {
        return array('data' => null, 'message' => 'ตอนนี้ระบบ AI มีคนใช้งานหนาแน่น ลองถามใหม่อีกสักครู่นะคะ');
    }
    // 400 (bad request), 401 (wrong key), 402 (billing), 403, 404 (model)
    // Anthropic's own reason (for example "credit balance is too low") helps selftest.php; it never holds the key
    if ($res['status'] < 200 || $res['status'] >= 300) throw new Exception('Claude error ' . $res['status'] . claude_error_reason($res['body']));
    $data = json_decode($res['body'], true);
    if (!is_array($data)) throw new Exception('Claude bad reply');
    return array('data' => $data, 'message' => null);
}

/** The answer text, or one of the Thai "try again" messages (the Teams bot). */
function claude_answer($systemInstruction, $userText, $config, $http, $deadline, $clock)
{
    $model = $config['CLAUDE_MODEL'] !== '' ? $config['CLAUDE_MODEL'] : CLAUDE_MODEL;
    $result = claude_post(claude_request($systemInstruction, $userText, $model), $config, $http, $deadline, $clock);
    if ($result['message'] !== null) return $result['message'];
    $data = $result['data'];
    // Declined by a safety check, on every model the fallback tried
    if (isset($data['stop_reason']) && $data['stop_reason'] === 'refusal') return claude_refusal_text();
    $text = claude_text($data);
    return $text !== '' ? $text : 'ขอโทษค่ะ หนูหาคำตอบไม่ได้ ลองถามใหม่ด้วยคำอื่นนะคะ';
}

function claude_refusal_text()
{
    return 'ขอโทษค่ะ หนูตอบคำถามนี้ไม่ได้ ลองถามใหม่ด้วยคำอื่น หรือติดต่อหน่วยงานที่รับผิดชอบนะคะ';
}

/** ': <type>: <message>' from an API error body, cut short; empty when there is none. */
function claude_error_reason($body)
{
    $data = json_decode((string) $body, true);
    if (!isset($data['error']['message']) || !is_string($data['error']['message'])) return '';
    $type = isset($data['error']['type']) && is_string($data['error']['type']) ? $data['error']['type'] . ': ' : '';
    return ': ' . $type . substr($data['error']['message'], 0, 160);
}
