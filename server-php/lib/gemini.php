<?php
// Asks Gemini (same as `answer` in bot/src/index.ts). Free-tier models are sometimes busy (503),
// out of quota (429), gone (404) or silent; the next model on the list usually still answers.
// The default AI for the Teams bot (AI_PROVIDER 'gemini'); lib/claude.php is the other choice.

define('ASSISTANT_MODEL', 'gemini-3.1-flash-lite');
/** Longest wait for one model before asking the next (answers normally take 1–3 s). */
define('MODEL_TIMEOUT', 8);

function fallback_models()
{
    return array('gemini-flash-lite-latest', 'gemini-flash-latest');
}

function retry_statuses()
{
    return array(404, 429, 500, 503);
}

/** The models to try, in order: the main one, the fallbacks, then the main one once more. */
function gemini_models($main)
{
    $list = array_values(array_unique(array_merge(array($main), fallback_models())));
    $list[] = $main;
    return $list;
}

/**
 * The answer text, or one of the Thai "try again" messages. $deadline is a microtime(true)
 * value; $clock returns the current one (tests pass a fake).
 */
function gemini_answer($systemInstruction, $userText, $config, $http, $deadline, $clock)
{
    $body = json_encode(array(
        'systemInstruction' => array('parts' => array(array('text' => $systemInstruction))),
        'contents' => array(array('role' => 'user', 'parts' => array(array('text' => $userText)))),
        // A chat reply, not a report: shorter answers also come back faster
        'generationConfig' => array('maxOutputTokens' => 1500),
    ), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $main = $config['GEMINI_MODEL'] !== '' ? $config['GEMINI_MODEL'] : ASSISTANT_MODEL;
    $res = null;
    foreach (gemini_models($main) as $model) {
        $left = $deadline - call_user_func($clock);
        if ($left <= 0) throw new BudgetSpent('budget spent');
        try {
            $res = call_user_func($http, 'POST',
                'https://generativelanguage.googleapis.com/v1beta/models/' . $model . ':generateContent',
                array('Content-Type' => 'application/json', 'x-goog-api-key' => $config['GEMINI_API_KEY']),
                $body, min(MODEL_TIMEOUT, $left));
        } catch (Exception $e) {
            if (call_user_func($clock) >= $deadline) throw new BudgetSpent('budget spent');
            log_line($model . ' gave no answer, trying the next model');
            $res = null;
            continue;
        }
        if (($res['status'] >= 200 && $res['status'] < 300) || !in_array($res['status'], retry_statuses(), true)) break;
        log_line($model . ' unavailable (' . $res['status'] . ')');
    }
    if ($res === null) return 'ตอนนี้ระบบ AI ของ Google ตอบช้ามาก ลองถามใหม่อีกสักครู่นะคะ';
    if ($res['status'] === 429) return 'ตอนนี้มีคนถามเยอะเกินโควตาฟรีของ AI ลองถามใหม่อีกสักครู่นะคะ';
    if (in_array($res['status'], retry_statuses(), true)) return 'ตอนนี้ระบบ AI ของ Google มีคนใช้งานหนาแน่น ลองถามใหม่อีกสักครู่นะคะ';
    if ($res['status'] < 200 || $res['status'] >= 300) throw new Exception('Gemini error ' . $res['status']);
    $data = json_decode($res['body'], true);
    $text = '';
    if (isset($data['candidates'][0]['content']['parts']) && is_array($data['candidates'][0]['content']['parts'])) {
        foreach ($data['candidates'][0]['content']['parts'] as $part) {
            if (isset($part['text']) && is_string($part['text'])) $text .= $part['text'];
        }
    }
    $text = trim($text);
    return $text !== '' ? $text : 'ขอโทษค่ะ หนูหาคำตอบไม่ได้ ลองถามใหม่ด้วยคำอื่นนะคะ';
}
