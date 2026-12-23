<?php

define('T_TEAMS_SECRET', base64_encode('teams-secret-bytes'));

/** Settings with the server's own store in $dir, holding one article open to everyone. */
function bot_config($dir, $workflow = 'https://workflow.example/post')
{
    $config = array(
        'DATA_DIR' => $dir,
        'DB_DRIVER' => 'sqlite',
        'DB_SERVER' => '',
        'ANTHROPIC_API_KEY' => 'CLAUDEKEY',
        'CLAUDE_MODEL' => '',
        'TEAMS_HMAC_SECRET' => T_TEAMS_SECRET,
        'TEAMS_WORKFLOW_URL' => $workflow,
    );
    data_store($config)->put('kb_articles', array('id' => 'a1', 'data' => array('id' => 'a1',
        'title' => 'ระเบียบการลาป่วยของบริษัท', 'summary' => 'ลาป่วยเกิน 3 วันต้องมีใบรับรองแพทย์', 'tags' => array('ลา'), 'visibility' => 'all')));
    // An unrelated one, so the bot also has other articles to name by title
    data_store($config)->put('kb_articles', array('id' => 'a2', 'data' => array('id' => 'a2',
        'title' => 'Excel shortcuts', 'summary' => 'Ctrl + C copies, Ctrl + V pastes', 'tags' => array('Excel'), 'visibility' => 'all')));
    return $config;
}

function signed($raw)
{
    return 'HMAC ' . base64_encode(hash_hmac('sha256', $raw, base64_decode(T_TEAMS_SECRET), true));
}

function fixed_clock()
{
    return function () {
        return 1000.0;
    };
}

/** A Claude reply: a (hidden) thinking block, then the answer text. */
function claude_reply($text)
{
    return array(200, array(
        'type' => 'message',
        'role' => 'assistant',
        'content' => array(array('type' => 'thinking', 'thinking' => '', 'signature' => 'sig'), array('type' => 'text', 'text' => $text)),
        'stop_reason' => 'end_turn',
    ));
}

/** Claude and the Teams Workflow; $answers answer each Claude call in turn (the last repeats). */
function bot_world($answers, &$calls)
{
    $state = array('answers' => $answers);
    $next = function () use (&$state) {
        return count($state['answers']) > 1 ? array_shift($state['answers']) : $state['answers'][0];
    };
    return fake_http(array(
        array('api.anthropic.com', $next),
        array('workflow.example', array(202, '')),
    ), $calls);
}

function teams_body($text, $name = 'Somchai')
{
    return json_encode(array('type' => 'message', 'text' => $text, 'from' => array('name' => $name)));
}

function calls_matching($calls, $part)
{
    $found = array();
    foreach ($calls as $c) if (strpos($c['url'], $part) !== false) $found[] = $c;
    return $found;
}

test('the bot texts match bot/src/index.ts', function () {
    $expected = json_decode(file_get_contents(__DIR__ . '/fixtures/bot-texts.json'), true);
    foreach ($expected as $key => $text) eq(bot_text($key), $text, $key);
});

test('Teams signature: right, wrong and missing', function () {
    $raw = '{"text":"hi"}';
    eq(verify_teams_signature($raw, signed($raw), T_TEAMS_SECRET), true);
    eq(verify_teams_signature($raw . ' ', signed($raw), T_TEAMS_SECRET), false);
    eq(verify_teams_signature($raw, null, T_TEAMS_SECRET), false);
    eq(verify_teams_signature($raw, signed($raw), ''), false);
});

test('Teams signature matches the Worker', function () {
    // verifyTeamsSignature in bot/src/teams.ts: base64(HMAC-SHA256(base64decode(secret), raw))
    $raw = '{"text":"<at>น้องบอท</at> ลาป่วย"}';
    $secret = base64_encode('0123456789abcdef0123456789abcdef');
    eq(verify_teams_signature($raw, 'HMAC ' . base64_encode(hash_hmac('sha256', $raw, '0123456789abcdef0123456789abcdef', true)), $secret), true);
});

test('question cleanup drops the mention, tags and entities', function () {
    eq(question_from_teams_text('<at>น้องบอท</at>&nbsp;ลาป่วย  ต้อง<b>แนบ</b> &amp; ส่ง?'), 'ลาป่วย ต้อง แนบ & ส่ง?');
});

test('401 without a valid signature, and nothing is called', function () {
    $raw = teams_body('<at>บอท</at> ลาป่วย');
    $out = bot_handle($raw, 'HMAC wrong', bot_config(temp_dir()), bot_world(array(claude_reply('x')), $calls), 1000, fixed_clock());
    eq($out['reply'][0], 401);
    eq(count($calls), 0);
});

test('a short question gets the help text', function () {
    $raw = teams_body('<at>บอท</at> ?');
    $out = bot_handle($raw, signed($raw), bot_config(temp_dir()), bot_world(array(claude_reply('x')), $calls), 1000, fixed_clock());
    eq(json_decode($out['reply'][2], true), array('type' => 'message', 'text' => bot_text('HELP')));
    eq($out['later'], null);
});

test('with a Workflow: replies at once, then posts the answer card', function () {
    $raw = teams_body('<at>บอท</at> ลาป่วยต้องมีใบรับรองแพทย์ไหม');
    $out = bot_handle($raw, signed($raw), bot_config(temp_dir()), bot_world(array(claude_reply('ต้องมีค่ะ')), $calls), 1000, fixed_clock());
    eq(json_decode($out['reply'][2], true), array('type' => 'message', 'text' => bot_text('RECEIVED')));
    eq(count($calls), 0, 'nothing asked before the reply');
    call_user_func($out['later']);
    $posts = calls_matching($calls, 'workflow.example');
    eq(count($posts), 1);
    $card = json_decode($posts[0]['body'], true);
    eq($card['attachments'][0]['contentType'], 'application/vnd.microsoft.card.adaptive');
    $blocks = $card['attachments'][0]['content']['body'];
    eq($blocks[0]['text'], 'คำตอบสำหรับ คุณSomchai');
    eq($blocks[1]['text'], '❓ ลาป่วยต้องมีใบรับรองแพทย์ไหม');
    eq($blocks[2]['text'], 'ต้องมีค่ะ' . bot_text('FOOTER'));
});

test('without a Workflow: the answer is the reply', function () {
    $raw = teams_body('<at>บอท</at> ลาป่วยต้องมีใบรับรองแพทย์ไหม');
    $out = bot_handle($raw, signed($raw), bot_config(temp_dir(), ''), bot_world(array(claude_reply('ต้องมีค่ะ')), $calls), 1000, fixed_clock());
    eq($out['later'], null);
    eq(json_decode($out['reply'][2], true), array('type' => 'message', 'text' => 'ต้องมีค่ะ' . bot_text('FOOTER')));
});

// ---- Claude ----

test('Claude gets the bot rules, the closest article in full and the others by title', function () {
    $answer = bot_answer('ลาป่วยต้องมีใบรับรองแพทย์ไหม', bot_config(temp_dir()), bot_world(array(claude_reply('ok')), $calls), temp_dir(), 1000, 30, fixed_clock());
    eq($answer, 'ok');
    $asked = calls_matching($calls, 'api.anthropic.com');
    eq(count($asked), 1);
    eq($asked[0]['url'], 'https://api.anthropic.com/v1/messages');
    eq($asked[0]['method'], 'POST');
    eq($asked[0]['headers']['x-api-key'], 'CLAUDEKEY');
    eq($asked[0]['headers']['anthropic-version'], '2026-10-21');
    eq($asked[0]['headers']['anthropic-beta'], 'server-side-fallback-2026-07-01');
    $sent = json_decode($asked[0]['body'], true);
    eq($sent['model'], 'claude-opus-5-5');
    eq($sent['system'], bot_text('BOT_INSTRUCTION'));
    eq($sent['max_tokens'], 4096);
    eq($sent['output_config'], array('effort' => 'low'));
    eq($sent['fallbacks'], 'default');
    // Rejected by the API version used: sampling settings and a thinking budget
    foreach (array('temperature', 'top_p', 'top_k', 'thinking') as $field) ok(!isset($sent[$field]), $field . ' must not be sent');
    eq(count($sent['messages']), 1);
    eq($sent['messages'][0]['role'], 'user');
    $text = $sent['messages'][0]['content'];
    ok(strpos($text, "คำถามของผู้ใช้:\nลาป่วยต้องมีใบรับรองแพทย์ไหม") === 0, 'question first');
    ok(strpos($text, '[บทความ Knowledge Base: ระเบียบการลาป่วยของบริษัท]') !== false, 'stored article in full');
    ok(strpos($text, '[บทความอื่นใน Knowledge Base (มีแค่ชื่อ)]') !== false, 'other titles');
    ok(strpos($text, '- Excel shortcuts') !== false, 'the other stored article by title');
});

test('CLAUDE_MODEL picks another model', function () {
    $config = bot_config(temp_dir());
    $config['CLAUDE_MODEL'] = 'claude-sonnet-5-5';
    bot_answer('ลาป่วย', $config, bot_world(array(claude_reply('ok')), $calls), temp_dir(), 1000, 30, fixed_clock());
    $asked = calls_matching($calls, 'api.anthropic.com');
    $sent = json_decode($asked[0]['body'], true);
    eq($sent['model'], 'claude-sonnet-5-5');
});

test('models without server-side fallback get neither the field nor its beta header', function () {
    $config = bot_config(temp_dir());
    $config['CLAUDE_MODEL'] = 'claude-haiku-5-5';
    bot_answer('ลาป่วย', $config, bot_world(array(claude_reply('ok')), $calls), temp_dir(), 1000, 30, fixed_clock());
    $asked = calls_matching($calls, 'api.anthropic.com');
    $sent = json_decode($asked[0]['body'], true);
    eq($sent['model'], 'claude-haiku-5-5');
    ok(!isset($sent['fallbacks']), 'no fallbacks field');
    ok(!isset($asked[0]['headers']['anthropic-beta']), 'no beta header');
});

test("an API error gives Anthropic's reason, never the key", function () {
    $body = json_encode(array('type' => 'error', 'error' => array('type' => 'invalid_request_error', 'message' => 'Your credit balance is too low to access the Anthropic API.')));
    try {
        claude_answer('s', 'q', bot_config(temp_dir()), bot_world(array(array(400, $body)), $calls), 2000.0, fixed_clock());
        ok(false, 'no exception');
    } catch (Exception $e) {
        eq($e->getMessage(), 'Claude error 400: invalid_request_error: Your credit balance is too low to access the Anthropic API.');
    }
    eq(claude_error_reason('<html>'), '');
});

test('only text blocks make the answer (thinking and fallback blocks are skipped)', function () {
    $reply = array(200, array('content' => array(
        array('type' => 'thinking', 'thinking' => 'ไม่ควรเห็น', 'signature' => 's'),
        array('type' => 'fallback', 'from' => array('model' => 'a'), 'to' => array('model' => 'b')),
        array('type' => 'text', 'text' => 'ส่วนแรก '),
        array('type' => 'text', 'text' => 'ส่วนหลัง'),
    ), 'stop_reason' => 'end_turn'));
    eq(bot_answer('ลาป่วย', bot_config(temp_dir()), bot_world(array($reply), $calls), temp_dir(), 1000, 30, fixed_clock()), 'ส่วนแรก ส่วนหลัง');
});

test('a declined question gets a polite Thai answer', function () {
    $reply = array(200, array('content' => array(), 'stop_reason' => 'refusal', 'stop_details' => array('type' => 'refusal', 'category' => null)));
    eq(bot_answer('ลาป่วย', bot_config(temp_dir()), bot_world(array($reply), $calls), temp_dir(), 1000, 30, fixed_clock()),
        'ขอโทษค่ะ หนูตอบคำถามนี้ไม่ได้ ลองถามใหม่ด้วยคำอื่น หรือติดต่อหน่วยงานที่รับผิดชอบนะคะ');
});

test('an empty answer asks to rephrase', function () {
    eq(bot_answer('ลาป่วย', bot_config(temp_dir()), bot_world(array(claude_reply('  ')), $calls), temp_dir(), 1000, 30, fixed_clock()),
        'ขอโทษค่ะ หนูหาคำตอบไม่ได้ ลองถามใหม่ด้วยคำอื่นนะคะ');
});

test('a busy or overloaded API is asked once more', function () {
    foreach (array(429, 500, 503, 529) as $status) {
        $answer = bot_answer('ลาป่วย', bot_config(temp_dir()), bot_world(array(array($status, 'busy'), claude_reply('ตอบรอบสอง')), $calls), temp_dir(), 1000, 30, fixed_clock());
        eq($answer, 'ตอบรอบสอง', 'status ' . $status);
        eq(count(calls_matching($calls, 'api.anthropic.com')), 2, 'status ' . $status);
    }
});

test('still busy, out of quota or silent after two tries gives the matching Thai message', function () {
    eq(bot_answer('ลาป่วย', bot_config(temp_dir()), bot_world(array(array(529, 'overloaded')), $c1), temp_dir(), 1000, 30, fixed_clock()),
        'ตอนนี้ระบบ AI มีคนใช้งานหนาแน่น ลองถามใหม่อีกสักครู่นะคะ');
    eq(count(calls_matching($c1, 'api.anthropic.com')), 2, 'two tries only');
    eq(bot_answer('ลาป่วย', bot_config(temp_dir()), bot_world(array(array(429, 'quota')), $c2), temp_dir(), 1000, 30, fixed_clock()),
        'ตอนนี้มีคนถามเยอะเกินโควตาของ AI ลองถามใหม่อีกสักครู่นะคะ');
    eq(bot_answer('ลาป่วย', bot_config(temp_dir()), bot_world(array('down'), $c3), temp_dir(), 1000, 30, fixed_clock()),
        'ตอนนี้ระบบ AI ตอบช้ามาก ลองถามใหม่อีกสักครู่นะคะ');
});

test('a wrong key, billing problem or bad request gives the sorry message once, without retrying', function () {
    foreach (array(400, 401, 402, 403, 404) as $status) {
        $GLOBALS['log_sink'] = array();
        eq(bot_answer('ลาป่วย', bot_config(temp_dir()), bot_world(array(array($status, array('type' => 'error'))), $calls), temp_dir(), 1000, 30, fixed_clock()),
            bot_text('FAILED'), 'status ' . $status);
        eq(count(calls_matching($calls, 'api.anthropic.com')), 1, 'status ' . $status);
        ok(strpos(implode("\n", $GLOBALS['log_sink']), 'CLAUDEKEY') === false, 'key in log');
        unset($GLOBALS['log_sink']);
    }
});

test('a spent budget says it took too long', function () {
    $ticks = array(1000.0);
    $clock = function () use (&$ticks) {
        $t = $ticks[0];
        $ticks[0] += 10;
        return $t;
    };
    eq(bot_answer('ลาป่วย', bot_config(temp_dir()), bot_world(array(claude_reply('late')), $calls), temp_dir(), 1000, 5, $clock), bot_text('TOO_SLOW'));
});

test('a failure reading articles gives the sorry message and logs no question', function () {
    $GLOBALS['log_sink'] = array();
    $config = bot_config(temp_dir());
    $config['DATA_DIR'] = temp_dir() . '/missing/deeper';
    $http = bot_world(array(claude_reply('x')), $calls);
    eq(bot_answer('คำถามลับมาก', $config, $http, temp_dir(), 1000, 30, fixed_clock()), bot_text('FAILED'));
    eq(count(calls_matching($calls, 'api.anthropic.com')), 0, 'Claude not asked');
    ok(strpos(implode("\n", $GLOBALS['log_sink']), 'คำถามลับมาก') === false, 'question in log');
    unset($GLOBALS['log_sink']);
});

// ---- articles from the server's own store ----

test('the bot reads open articles from SQLite and never calls Google', function () {
    $dir = temp_dir();
    $config = bot_config($dir);
    $store = data_store($config);
    $store->put('kb_articles', array('id' => 'open', 'data' => array('id' => 'open', 'title' => 'ระเบียบการลาป่วยของบริษัท',
        'summary' => 'ลาป่วยเกิน 3 วันต้องมีใบรับรองแพทย์', 'tags' => array('ลา'), 'visibility' => 'all')));
    $store->put('kb_articles', array('id' => 'nofield', 'data' => array('id' => 'nofield', 'title' => 'บทความไม่มีช่องการมองเห็น')));
    $store->put('kb_articles', array('id' => 'hr', 'data' => array('id' => 'hr', 'title' => 'เงินเดือนลับฝ่ายบุคคล',
        'visibility' => 'department', 'visibleDepartmentId' => 'hr')));
    $store->put('kb_articles', array('id' => 'gone', 'data' => array('id' => 'gone', 'title' => 'บทความที่ลบแล้ว', 'visibility' => 'all')));
    $store->remove('kb_articles', 'gone');
    $calls = array();
    $answer = bot_answer('ลาป่วยต้องมีใบรับรองแพทย์ไหม', $config, bot_world(array(claude_reply('ok')), $calls), $dir, 1000, 30, fixed_clock());
    eq($answer, 'ok');
    eq(count(calls_matching($calls, 'googleapis')), 0, 'no Google or Firestore call');
    $asked = calls_matching($calls, 'api.anthropic.com');
    $text = json_decode($asked[0]['body'], true)['messages'][0]['content'];
    ok(strpos($text, 'ระเบียบการลาป่วยของบริษัท') !== false, 'open article sent');
    ok(strpos($text, 'บทความไม่มีช่องการมองเห็น') !== false, 'no visibility field counts as all');
    ok(strpos($text, 'เงินเดือนลับฝ่ายบุคคล') === false, 'department-only article not sent');
    ok(strpos($text, 'บทความที่ลบแล้ว') === false, 'deleted article not sent');
});

// ---- JMT Bot API (น้องใจ-DeskOS on ai.jmtnetwork.co.th) instead of Claude, when its key is set ----

function jmt_config($dir, $workflow = 'https://workflow.example/post')
{
    $config = bot_config($dir, $workflow);
    $config['JMT_BOT_KEY'] = 'bot_sk_test123';
    $config['JMT_BOT_URL'] = 'https://ai.jmtnetwork.co.th/portal/api/v1/bot/chat';
    return $config;
}

function jmt_world($reply, &$calls)
{
    return fake_http(array(
        array('ai.jmtnetwork.co.th', $reply),
        array('api.anthropic.com', claude_reply('claude should not be asked')),
        array('workflow.example', array(202, '')),
    ), $calls);
}

test('with JMT_BOT_KEY the bot asks the JMT Bot API, not Claude, and lists its sources', function () {
    $reply = array(200, array('answer' => 'ลาป่วยเกิน 3 วันต้องมีใบรับรองแพทย์ค่ะ',
        'citations' => array(array('source' => 'ระเบียบการลา'), array('source' => 'ระเบียบการลา'), array('source' => 'คู่มือพนักงาน')),
        'session_id' => 's1', 'usage' => array()));
    $answer = bot_answer('ลาป่วยต้องมีใบรับรองแพทย์ไหม', jmt_config(temp_dir()), jmt_world($reply, $calls), temp_dir(), 1000, 30, fixed_clock());
    ok(strpos($answer, 'ลาป่วยเกิน 3 วันต้องมีใบรับรองแพทย์ค่ะ') === 0, 'answer first');
    ok(strpos($answer, 'ระเบียบการลา, คู่มือพนักงาน') !== false, 'sources once each');
    eq(count(calls_matching($calls, 'api.anthropic.com')), 0, 'Claude not asked');
    $asked = calls_matching($calls, 'ai.jmtnetwork.co.th');
    eq(count($asked), 1);
    eq($asked[0]['method'], 'POST');
    eq($asked[0]['headers']['Authorization'], 'Bearer bot_sk_test123');
    $sent = json_decode($asked[0]['body'], true);
    eq($sent['message'], 'ลาป่วยต้องมีใบรับรองแพทย์ไหม');
    eq($sent['stream'], false);
});

test('JMT Bot API errors give the sorry message, and the key never reaches the log', function () {
    foreach (array(array(401, array('error' => 'bad key')), array(500, 'oops'), array(200, array('answer' => '')), 'down') as $reply) {
        $GLOBALS['log_sink'] = array();
        eq(bot_answer('ลาป่วย', jmt_config(temp_dir()), jmt_world($reply, $calls), temp_dir(), 1000, 30, fixed_clock()), bot_text('FAILED'));
        ok(strpos(implode("\n", $GLOBALS['log_sink']), 'bot_sk_test123') === false, 'key in log');
        unset($GLOBALS['log_sink']);
    }
});

test('a JMT Bot API answer past the time budget says it took too long', function () {
    $ticks = array(1000.0);
    $clock = function () use (&$ticks) {
        $t = $ticks[0];
        $ticks[0] += 10;
        return $t;
    };
    eq(bot_answer('ลาป่วย', jmt_config(temp_dir()), jmt_world(array(200, array('answer' => 'late')), $calls), temp_dir(), 1000, 5, $clock), bot_text('TOO_SLOW'));
});

test('Teams replies from the JMT Bot API carry its own footer', function () {
    $raw = teams_body('<at>น้องใจ</at> ลาป่วย');
    $out = bot_handle($raw, signed($raw), jmt_config(temp_dir(), ''), jmt_world(array(200, array('answer' => 'ตอบค่ะ')), $calls), 1000, fixed_clock());
    eq(json_decode($out['reply'][2], true)['text'], 'ตอบค่ะ' . bot_text('FOOTER_JMT'));
});
