<?php
// "น้องบอท": the DeskOS assistant for Microsoft Teams (same as bot/src/index.ts).
//   POST /teams  Teams outgoing webhook. Answers from Knowledge Base articles open to every
//                department; department-only articles are never used, because the webhook does
//                not say who is asking.
//   GET  /       Health check (index.php).

/** Teams drops a webhook reply that takes longer than 5 seconds. */
define('TEAMS_BUDGET', 4.5);
/** A late answer, posted through the Workflow, may take this long. */
define('LATE_BUDGET', 27);
/** Employee-written articles open to every department, from the server's own store. */
function read_open_articles($config)
{
    return store_open_articles(data_store($config));
}

/** Articles open to every department (visibility 'all', or none set) from the server's store. */
function store_open_articles($store)
{
    $articles = array();
    foreach ($store->rows('kb_articles', 0) as $row) {
        if (!empty($row['deleted']) || !is_array($row['data'])) continue;
        $data = $row['data'];
        $visibility = isset($data['visibility']) && is_string($data['visibility']) ? $data['visibility'] : 'all';
        if ($visibility !== 'all') continue;
        $articles[] = array_merge($data, array(
            'id' => $row['id'],
            'title' => isset($data['title']) && is_string($data['title']) ? $data['title'] : '',
            'summary' => isset($data['summary']) && is_string($data['summary']) ? $data['summary'] : '',
            'sections' => isset($data['sections']) && is_array($data['sections']) ? $data['sections'] : array(),
            'tags' => isset($data['tags']) && is_array($data['tags']) ? $data['tags'] : array(),
        ));
    }
    return $articles;
}

/** The line under every answer: which AI answered. */
function bot_footer($config)
{
    return bot_text(bot_uses_jmt($config) ? 'FOOTER_JMT' : 'FOOTER');
}

/** True when the bot answers through the JMT Bot API (its key is set). */
function bot_uses_jmt($config)
{
    return isset($config['JMT_BOT_KEY']) && $config['JMT_BOT_KEY'] !== '';
}

/**
 * Ask the JMT Bot API (น้องใจ-DeskOS, its own knowledge). Returns the answer plus up to 3 of its
 * sources. Throws BudgetSpent past $deadline, Exception on any other failure (never with the key).
 */
function jmt_answer($question, $config, $http, $deadline, $clock)
{
    $left = $deadline - call_user_func($clock);
    if ($left <= 0) throw new BudgetSpent('budget spent');
    $headers = array('Content-Type' => 'application/json', 'Authorization' => 'Bearer ' . $config['JMT_BOT_KEY']);
    $body = json_encode(array('message' => $question, 'stream' => false), JSON_UNESCAPED_UNICODE);
    try {
        $res = call_user_func($http, 'POST', $config['JMT_BOT_URL'], $headers, $body, $left);
    } catch (Exception $e) {
        if (call_user_func($clock) >= $deadline) throw new BudgetSpent('budget spent');
        throw new Exception('jmt unreachable');
    }
    if (call_user_func($clock) >= $deadline) throw new BudgetSpent('budget spent');
    if ($res['status'] !== 200) throw new Exception('jmt status ' . (int) $res['status']);
    $data = json_decode($res['body'], true);
    $answer = is_array($data) && isset($data['answer']) && is_string($data['answer']) ? trim($data['answer']) : '';
    if ($answer === '') throw new Exception('jmt empty answer');
    $sources = array();
    foreach (isset($data['citations']) && is_array($data['citations']) ? $data['citations'] : array() as $c) {
        $s = is_array($c) && isset($c['source']) && is_string($c['source']) ? trim($c['source']) : '';
        if ($s !== '' && !in_array($s, $sources, true)) $sources[] = $s;
    }
    return $sources ? $answer . "\n\nอ้างอิง: " . implode(', ', array_slice($sources, 0, 3)) : $answer;
}

/** Ask the JMT Bot API when its key is set; otherwise Claude with the bot's rules and the open Knowledge Base. */
function bot_ai_answer($question, $config, $http, $dir, $now, $deadline, $clock)
{
    if (bot_uses_jmt($config)) return jmt_answer($question, $config, $http, $deadline, $clock);
    $all = array_merge(read_open_articles($config), builtin_articles());
    // Only the closest articles go to the AI; the titles of the rest let it point people to them
    $picked = relevant_articles($question, $all);
    $others = array();
    foreach ($all as $article) {
        if (!in_array($article, $picked, true)) $others[] = '- ' . $article['title'];
    }
    $parts = array();
    $context = build_context($picked);
    if ($context !== '') $parts[] = $context;
    if (!empty($others)) $parts[] = "[บทความอื่นใน Knowledge Base (มีแค่ชื่อ)]\n" . implode("\n", $others);
    $userText = "คำถามของผู้ใช้:\n" . $question . "\n\nข้อมูลอ้างอิงทั้งหมด:\n" . implode("\n\n---\n\n", $parts);
    return claude_answer(bot_text('BOT_INSTRUCTION'), $userText, $config, $http, $deadline, $clock);
}

/** Answer within the time budget, or say so instead of letting Teams time out. */
function bot_answer($question, $config, $http, $dir, $now, $budget, $clock)
{
    $deadline = call_user_func($clock) + $budget;
    try {
        return bot_ai_answer($question, $config, $http, $dir, $now, $deadline, $clock);
    } catch (BudgetSpent $e) {
        log_line('answer timed out');
        return bot_text('TOO_SLOW');
    } catch (Exception $e) {
        // The class and a short label only: never the question or any part of a secret
        log_line('answer failed: ' . get_class($e) . ' ' . substr(preg_replace('/[^a-z0-9 ]/i', '', $e->getMessage()), 0, 30));
        return bot_text('FAILED');
    }
}

/**
 * Handles one Teams call. Returns array('reply' => reply array, 'later' => callable or null):
 * 'later' is work to run after the reply has gone (posting the answer through the Workflow).
 */
function bot_handle($rawBody, $authHeader, $config, $http, $now, $clock)
{
    if (!verify_teams_signature($rawBody, $authHeader, $config['TEAMS_HMAC_SECRET'])) {
        return array('reply' => text_reply(401, 'Unauthorized'), 'later' => null);
    }
    $activity = json_decode((string) $rawBody, true);
    if (json_last_error() !== JSON_ERROR_NONE) return array('reply' => text_reply(400, 'Bad request'), 'later' => null);
    // Valid JSON that is not an object has no text: the help reply, as in the Worker
    if (!is_array($activity)) $activity = array();
    $question = question_from_teams_text(isset($activity['text']) && is_string($activity['text']) ? $activity['text'] : '');
    if (mb_strlen($question, 'UTF-8') < 2) return array('reply' => teams_reply(bot_text('HELP')), 'later' => null);

    // Without a Workflow to post late answers, the answer has to fit in Teams' 5 seconds
    if ($config['TEAMS_WORKFLOW_URL'] === '') {
        $answer = bot_answer($question, $config, $http, $config['DATA_DIR'], $now, TEAMS_BUDGET, $clock);
        return array('reply' => teams_reply($answer . bot_footer($config)), 'later' => null);
    }
    // With one: every answer goes to the channel itself as a card through the Workflow, so people
    // see it without opening the thread. The webhook reply (always in the thread) is a short note.
    $asker = isset($activity['from']['name']) && is_string($activity['from']['name']) ? trim($activity['from']['name']) : '';
    $later = function () use ($question, $asker, $config, $http, $now, $clock) {
        $answer = bot_answer($question, $config, $http, $config['DATA_DIR'], $now, LATE_BUDGET, $clock);
        try {
            post_to_workflow($http, $config['TEAMS_WORKFLOW_URL'], $asker, $question, $answer . bot_footer($config));
        } catch (Exception $e) {
            log_line('posting the answer failed: ' . get_class($e));
        }
    };
    return array('reply' => teams_reply(bot_text('RECEIVED')), 'later' => $later);
}
