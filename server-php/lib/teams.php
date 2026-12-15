<?php
// Microsoft Teams outgoing webhook (same as bot/src/teams.ts): Teams POSTs the message that
// @mentioned the bot, signed with HMAC-SHA256 over the raw body using the security token shown
// when the webhook was made.

/** True when the request really comes from the Teams webhook that holds this secret. */
function verify_teams_signature($rawBody, $authHeader, $secret)
{
    if (!is_string($authHeader) || !preg_match('/^HMAC\s+(.+)$/i', $authHeader, $m)) return false;
    if (!is_string($secret) || $secret === '') return false;
    $key = base64_decode($secret, true);
    if ($key === false) return false;
    $expected = base64_encode(hash_hmac('sha256', (string) $rawBody, $key, true));
    return hash_equals($expected, $m[1]);
}

/** The question without the @mention of the bot and the HTML Teams wraps around it. */
function question_from_teams_text($text)
{
    $text = preg_replace('/<at>.*?<\/at>/iu', ' ', (string) $text);
    $text = preg_replace('/<[^>]+>/u', ' ', $text);
    $text = str_replace(array('&nbsp;', '&amp;', '&lt;', '&gt;'), array(' ', '&', '<', '>'), $text);
    // Like JavaScript's \s, also the no-break and other Unicode spaces
    return trim(preg_replace('/[\s\x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}]+/u', ' ', $text));
}

/** The reply Teams shows in the thread. */
function teams_reply($text)
{
    return reply(200, array('type' => 'message', 'text' => $text));
}

/**
 * The message a Teams Workflow made from "Post to a channel when a webhook request is received"
 * expects: an Adaptive Card wrapped in a message.
 */
function workflow_payload($asker, $question, $answer)
{
    $card = array(
        'type' => 'AdaptiveCard',
        '$schema' => 'http://adaptivecards.io/schemas/adaptive-card.json',
        'version' => '1.4',
        'body' => array(
            array('type' => 'TextBlock', 'text' => 'คำตอบสำหรับ' . ($asker !== '' ? ' คุณ' . $asker : ''), 'weight' => 'Bolder', 'wrap' => true),
            array('type' => 'TextBlock', 'text' => '❓ ' . $question, 'isSubtle' => true, 'wrap' => true, 'spacing' => 'None'),
            array('type' => 'TextBlock', 'text' => $answer, 'wrap' => true, 'spacing' => 'Medium'),
        ),
    );
    return array(
        'type' => 'message',
        'attachments' => array(array('contentType' => 'application/vnd.microsoft.card.adaptive', 'contentUrl' => null, 'content' => $card)),
    );
}

function post_to_workflow($http, $workflowUrl, $asker, $question, $answer)
{
    $res = call_user_func($http, 'POST', $workflowUrl, array('Content-Type' => 'application/json'),
        json_encode(workflow_payload($asker, $question, $answer), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 15);
    if ($res['status'] < 200 || $res['status'] >= 300) throw new Exception('Workflow returned ' . $res['status']);
}
