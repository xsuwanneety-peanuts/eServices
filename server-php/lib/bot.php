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

/** Ask Claude with the bot's rules and the open Knowledge Base. */
function bot_ai_answer($question, $config, $http, $dir, $now, $deadline, $clock)
{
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
        return array('reply' => teams_reply($answer . bot_text('FOOTER')), 'later' => null);
    }
    // With one: every answer goes to the channel itself as a card through the Workflow, so people
    // see it without opening the thread. The webhook reply (always in the thread) is a short note.
    $asker = isset($activity['from']['name']) && is_string($activity['from']['name']) ? trim($activity['from']['name']) : '';
    $later = function () use ($question, $asker, $config, $http, $now, $clock) {
        $answer = bot_answer($question, $config, $http, $config['DATA_DIR'], $now, LATE_BUDGET, $clock);
        try {
            post_to_workflow($http, $config['TEAMS_WORKFLOW_URL'], $asker, $question, $answer . bot_text('FOOTER'));
        } catch (Exception $e) {
            log_line('posting the answer failed: ' . get_class($e));
        }
    };
    return array('reply' => teams_reply(bot_text('RECEIVED')), 'later' => $later);
}
