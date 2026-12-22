<?php
// POST /assist: the web Assistance page asks Claude through the server (lib/assist.php).

define('T_ASSIST_ORIGIN', 'http://localhost:3000');
define('T_ASSIST_NOW', 1797300000);

/** A key pair and certificate standing in for Google's token signing key (made once). */
function t_signing_key()
{
    static $key = null;
    if ($key === null) {
        $private = openssl_pkey_new(array('private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA));
        $csr = openssl_csr_new(array('commonName' => 'securetoken'), $private);
        $cert = openssl_csr_sign($csr, null, $private, 1);
        openssl_x509_export($cert, $pem);
        $key = array('private' => $private, 'cert' => $pem);
    }
    return $key;
}

/** A Firebase ID token for project test-project, signed with the test key; $over changes claims. */
function t_id_token($over = array(), $kid = 'k1', $alg = 'RS256')
{
    $claims = array_merge(array(
        'iss' => 'https://securetoken.google.com/test-project',
        'aud' => 'test-project',
        'sub' => 'uid-123',
        'iat' => T_ASSIST_NOW - 60,
        'exp' => T_ASSIST_NOW + 3000,
        'auth_time' => T_ASSIST_NOW - 120,
        'email' => 'somchai@jaymart.co.th',
    ), $over);
    $input = b64url_json(array('alg' => $alg, 'kid' => $kid, 'typ' => 'JWT')) . '.' . b64url_json($claims);
    $key = t_signing_key();
    openssl_sign($input, $signature, $key['private'], OPENSSL_ALGO_SHA256);
    return $input . '.' . b64url($signature);
}

function assist_config($dir)
{
    return array(
        'ALLOWED_ORIGINS' => T_ASSIST_ORIGIN,
        'DATA_DIR' => $dir,
        'SERVICE_ACCOUNT_JSON' => file_get_contents(__DIR__ . '/fixtures/test-service-account.json'),
        'ANTHROPIC_API_KEY' => 'CLAUDEKEY',
        'ASSIST_MODEL' => '',
    );
}

/** A Claude reply with these content blocks. */
function t_message($content, $stop = 'end_turn', $extra = array())
{
    return array(200, array_merge(array('type' => 'message', 'role' => 'assistant', 'content' => $content, 'stop_reason' => $stop), $extra));
}

function t_text($text)
{
    return array('type' => 'text', 'text' => $text);
}

/** Google's certificates and Claude; $answers answer each Claude call in turn (the last repeats). */
function assist_world($answers, &$calls)
{
    $state = array('answers' => $answers);
    $key = t_signing_key();
    return fake_http(array(
        array('securetoken@system.gserviceaccount.com', array(200, array('k1' => $key['cert']))),
        array('api.anthropic.com', function () use (&$state) {
            return count($state['answers']) > 1 ? array_shift($state['answers']) : $state['answers'][0];
        }),
    ), $calls);
}

function t_assist($body, $answers, &$calls, $auth = null, $dir = null, $origin = T_ASSIST_ORIGIN, $method = 'POST')
{
    $clock = function () {
        return 1000.0;
    };
    return assist_handle($method, $origin, $auth === null ? 'Bearer ' . t_id_token() : $auth, json_encode($body),
        assist_config($dir === null ? temp_dir() : $dir), assist_world($answers, $calls), T_ASSIST_NOW, $clock);
}

function t_sent($calls)
{
    $sent = array();
    foreach (calls_matching($calls, 'api.anthropic.com') as $c) $sent[] = json_decode($c['body'], true);
    return $sent;
}

function t_json($reply)
{
    return json_decode($reply[2], true);
}

// ---- who may call

test('assist: preflight from an allowed page; other pages are refused', function () {
    $ok = t_assist(array(), array(t_message(array())), $calls, null, null, T_ASSIST_ORIGIN, 'OPTIONS');
    eq($ok[0], 204);
    eq($ok[1]['Access-Control-Allow-Origin'], T_ASSIST_ORIGIN);
    ok(stripos($ok[1]['Access-Control-Allow-Headers'], 'authorization') !== false, 'allows the Authorization header');
    eq(t_assist(array('question' => 'x'), array(t_message(array())), $calls, null, null, 'https://evil.example')[0], 403);
});

test('assist: no token, a forged one, an expired one or another project gets 401 and Claude is not asked', function () {
    $key = t_signing_key();
    $forged = explode('.', t_id_token());
    $forged[1] = b64url_json(array('sub' => 'someone-else', 'aud' => 'test-project'));
    $cases = array(
        'none' => '',
        'not bearer' => 'Basic abc',
        'garbage' => 'Bearer abc.def.ghi',
        'forged' => 'Bearer ' . implode('.', $forged),
        'expired' => 'Bearer ' . t_id_token(array('exp' => T_ASSIST_NOW - 1)),
        'issued later' => 'Bearer ' . t_id_token(array('iat' => T_ASSIST_NOW + 600)),
        'other project' => 'Bearer ' . t_id_token(array('aud' => 'other', 'iss' => 'https://securetoken.google.com/other')),
        'wrong issuer' => 'Bearer ' . t_id_token(array('iss' => 'https://evil.example')),
        'no user' => 'Bearer ' . t_id_token(array('sub' => '')),
        'unknown key' => 'Bearer ' . t_id_token(array(), 'k9'),
        'alg none' => 'Bearer ' . t_id_token(array(), 'k1', 'none'),
    );
    foreach ($cases as $name => $auth) {
        $reply = t_assist(array('question' => 'ลาป่วย'), array(t_message(array(t_text('x')))), $calls, $auth);
        eq($reply[0], 401, $name);
        eq(count(calls_matching($calls, 'api.anthropic.com')), 0, $name . ': Claude not asked');
    }
});

test("assist: Google's certificates are fetched once and cached", function () {
    $dir = temp_dir();
    t_assist(array('question' => 'a'), array(t_message(array(t_text('x')))), $c1, null, $dir);
    t_assist(array('question' => 'b'), array(t_message(array(t_text('x')))), $c2, null, $dir);
    eq(count(calls_matching($c1, 'securetoken')), 1);
    eq(count(calls_matching($c2, 'securetoken')), 0, 'second call uses the cache');
});

test('assist: more than 10 questions a minute from one person gets 429', function () {
    $dir = temp_dir();
    for ($i = 0; $i < 10; $i++) eq(t_assist(array('question' => 'q'), array(t_message(array(t_text('x')))), $calls, null, $dir)[0], 200);
    $reply = t_assist(array('question' => 'q'), array(t_message(array(t_text('x')))), $calls, null, $dir);
    eq($reply[0], 429);
    eq(count(calls_matching($calls, 'api.anthropic.com')), 0);
});

test('assist: no Claude key on the server is a 503 with a Thai message', function () {
    $dir = temp_dir();
    $config = assist_config($dir);
    $config['ANTHROPIC_API_KEY'] = '';
    $reply = assist_handle('POST', T_ASSIST_ORIGIN, 'Bearer ' . t_id_token(), json_encode(array('question' => 'q')),
        $config, assist_world(array(t_message(array())), $calls), T_ASSIST_NOW, function () {
            return 1000.0;
        });
    eq($reply[0], 503);
    ok(t_json($reply)['error'] !== '', 'says why');
});

// ---- answers

test('assist: asks Haiku with the Assistance rules, the question and the context', function () {
    $reply = t_assist(array('question' => 'ลาป่วยต้องมีใบรับรองแพทย์ไหม', 'context' => '[บทความ Knowledge Base: ระเบียบการลา]\nลาป่วยเกิน 3 วันต้องมีใบรับรองแพทย์'),
        array(t_message(array(t_text('ต้องมีค่ะ')))), $calls);
    eq($reply[0], 200);
    eq(t_json($reply), array('text' => 'ต้องมีค่ะ', 'urls' => array()));
    $sent = t_sent($calls);
    eq(count($sent), 1);
    eq($sent[0]['model'], 'claude-haiku-5-5');
    ok(strpos($sent[0]['system'], 'DeskOS') !== false, 'Assistance rules');
    ok(strpos($sent[0]['messages'][0]['content'], 'ลาป่วยต้องมีใบรับรองแพทย์ไหม') !== false, 'question');
    ok(strpos($sent[0]['messages'][0]['content'], 'ลาป่วยเกิน 3 วัน') !== false, 'context');
    ok(!isset($sent[0]['tools']), 'no tools without links');
    ok(!isset($sent[0]['fallbacks']), 'Haiku takes no server-side fallback');
    $headers = calls_matching($calls, 'api.anthropic.com')[0]['headers'];
    eq($headers['x-api-key'], 'CLAUDEKEY');
});

test('assist: ASSIST_MODEL picks another model', function () {
    $dir = temp_dir();
    $config = assist_config($dir);
    $config['ASSIST_MODEL'] = 'claude-sonnet-5-5';
    assist_handle('POST', T_ASSIST_ORIGIN, 'Bearer ' . t_id_token(), json_encode(array('question' => 'q')),
        $config, assist_world(array(t_message(array(t_text('x')))), $calls), T_ASSIST_NOW, function () {
            return 1000.0;
        });
    eq(t_sent($calls)[0]['model'], 'claude-sonnet-5-5');
});

test('assist: a question is required, and over-long context is cut', function () {
    eq(t_assist(array('question' => '  '), array(t_message(array())), $calls)[0], 400);
    t_assist(array('question' => 'q', 'context' => str_repeat('ก', 70000)), array(t_message(array(t_text('x')))), $calls);
    ok(mb_strlen(t_sent($calls)[0]['messages'][0]['content'], 'UTF-8') < 61000, 'context cut to about 60,000 characters');
});

test('assist: links are read with web fetch, and each link says whether it could be read', function () {
    $urls = array('https://a.example/policy', 'https://b.example/down', 'https://c.example/never', 'ftp://x.example/no', 'not a url');
    $reply = t_assist(array('question' => 'สรุปให้หน่อย', 'urls' => $urls), array(t_message(array(
        t_text('ขอเปิดอ่านก่อนนะคะ'),
        array('type' => 'server_tool_use', 'id' => 'srv1', 'name' => 'web_fetch', 'input' => array('url' => 'https://a.example/policy')),
        array('type' => 'web_fetch_tool_result', 'tool_use_id' => 'srv1', 'content' => array('type' => 'web_fetch_result', 'url' => 'https://a.example/policy', 'content' => array('type' => 'document'))),
        array('type' => 'server_tool_use', 'id' => 'srv2', 'name' => 'web_fetch', 'input' => array('url' => 'https://b.example/down')),
        array('type' => 'web_fetch_tool_result', 'tool_use_id' => 'srv2', 'content' => array('type' => 'web_fetch_tool_result_error', 'error_code' => 'url_not_accessible')),
        t_text('สรุป: ข้อ 1'),
        t_text(' และข้อ 2'),
    ))), $calls);
    eq($reply[0], 200);
    eq(t_json($reply), array(
        'text' => 'สรุป: ข้อ 1 และข้อ 2',
        'urls' => array(
            array('url' => 'https://a.example/policy', 'status' => 'ok'),
            array('url' => 'https://b.example/down', 'status' => 'failed'),
            array('url' => 'https://c.example/never', 'status' => 'unknown'),
        ),
    ));
    $sent = t_sent($calls)[0];
    eq($sent['tools'][0]['type'], 'web_fetch_20260318');
    eq($sent['tools'][0]['name'], 'web_fetch');
    eq($sent['tools'][0]['max_uses'], 3, 'one fetch per link');
    ok(strpos($sent['messages'][0]['content'], 'https://c.example/never') !== false, 'links are in the user message (web fetch reads only those)');
    ok(strpos($sent['messages'][0]['content'], 'ftp://') === false, 'only http(s) links');
});

test('assist: at most 20 links', function () {
    $urls = array();
    for ($i = 0; $i < 25; $i++) $urls[] = 'https://x.example/' . $i;
    t_assist(array('question' => 'q', 'urls' => $urls), array(t_message(array(t_text('x')))), $calls);
    eq(t_sent($calls)[0]['tools'][0]['max_uses'], 20);
});

test('assist: a paused turn is resumed with the same tools and container, keeping the earlier content', function () {
    $first = array(
        array('type' => 'server_tool_use', 'id' => 'srv1', 'name' => 'web_fetch', 'input' => array('url' => 'https://a.example/')),
    );
    $reply = t_assist(array('question' => 'q', 'urls' => array('https://a.example/')), array(
        t_message($first, 'pause_turn', array('container' => array('id' => 'cntr_1'))),
        t_message(array(
            array('type' => 'web_fetch_tool_result', 'tool_use_id' => 'srv1', 'content' => array('type' => 'web_fetch_result', 'url' => 'https://a.example/')),
            t_text('ได้แล้วค่ะ'),
        )),
    ), $calls);
    eq(t_json($reply)['text'], 'ได้แล้วค่ะ');
    eq(t_json($reply)['urls'], array(array('url' => 'https://a.example/', 'status' => 'ok')));
    $sent = t_sent($calls);
    eq(count($sent), 2);
    eq($sent[1]['messages'][1], array('role' => 'assistant', 'content' => $first), 'paused content sent back as is');
    eq(count($sent[1]['messages']), 2, 'no extra user message');
    eq($sent[1]['container'], 'cntr_1');
    eq($sent[1]['tools'], $sent[0]['tools']);
});

test('assist: a turn that keeps pausing stops after 3 resumes', function () {
    t_assist(array('question' => 'q', 'urls' => array('https://a.example/')), array(t_message(array(), 'pause_turn')), $calls);
    eq(count(t_sent($calls)), 4);
});

test('assist: a declined question gets a polite Thai answer', function () {
    $reply = t_assist(array('question' => 'q'), array(t_message(array(), 'refusal')), $calls);
    eq($reply[0], 200);
    ok(strpos(t_json($reply)['text'], 'ตอบคำถามนี้ไม่ได้') !== false, 'polite refusal');
});

test('assist: busy, rate-limited or unreachable Claude gives an error with a Thai message', function () {
    foreach (array(529 => 503, 429 => 503) as $status => $want) {
        $reply = t_assist(array('question' => 'q'), array(array($status, 'busy')), $calls);
        eq($reply[0], $want, 'status ' . $status);
        ok(preg_match('/\p{Thai}/u', t_json($reply)['error']) === 1, 'Thai message for ' . $status);
        eq(count(calls_matching($calls, 'api.anthropic.com')), 2, 'one retry for ' . $status);
    }
    eq(t_assist(array('question' => 'q'), array('down'), $calls)[0], 503);
});

test('assist: a wrong key or no credit is a 502, logged with the reason and never the key', function () {
    $GLOBALS['log_sink'] = array();
    $body = json_encode(array('type' => 'error', 'error' => array('type' => 'invalid_request_error', 'message' => 'Your credit balance is too low')));
    $reply = t_assist(array('question' => 'คำถามลับ'), array(array(400, $body)), $calls);
    eq($reply[0], 502);
    $log = implode("\n", $GLOBALS['log_sink']);
    ok(strpos($log, 'credit balance') !== false, 'reason logged');
    ok(strpos($log, 'CLAUDEKEY') === false && strpos($log, 'คำถามลับ') === false, 'no key or question in the log');
    unset($GLOBALS['log_sink']);
});

// ---- suggested questions

test('assist: suggest gives up to 4 questions from the JSON in the answer', function () {
    $reply = t_assist(array('mode' => 'suggest', 'context' => 'เนื้อหา'),
        array(t_message(array(t_text("```json\n{\"suggestions\": [\"ข้อ 1\", \" \", \"ข้อ 2\", \"ข้อ 3\", \"ข้อ 4\", \"ข้อ 5\"]}\n```")))), $calls);
    eq($reply[0], 200);
    eq(t_json($reply), array('suggestions' => array('ข้อ 1', 'ข้อ 2', 'ข้อ 3', 'ข้อ 4')));
    ok(strpos(t_sent($calls)[0]['messages'][0]['content'], 'เนื้อหา') !== false, 'context sent');
});

test('assist: suggest with nothing to read asks nothing; an unreadable answer gives none', function () {
    $reply = t_assist(array('mode' => 'suggest'), array(t_message(array(t_text('x')))), $calls);
    eq(t_json($reply), array('suggestions' => array()));
    eq(count(calls_matching($calls, 'api.anthropic.com')), 0);
    eq(t_json(t_assist(array('mode' => 'suggest', 'context' => 'c'), array(t_message(array(t_text('ไม่ใช่ JSON')))), $calls)),
        array('suggestions' => array()));
});

// ---- session mode (data on the company server, no Firebase)

test('assist accepts a session in session mode', function () {
    $config = assist_config(temp_dir());
    $config['AUTH_MODE'] = 'session';
    $who = function ($person) {
        return function () use ($person) {
            return $person === null ? null : array('email' => $person);
        };
    };
    $clock = function () {
        return 1000.0;
    };
    $answer = array(t_message(array(array('type' => 'text', 'text' => 'ok'))));
    $calls = array();
    $signed = assist_handle('POST', T_ASSIST_ORIGIN, '', json_encode(array('question' => 'q')), $config,
        assist_world($answer, $calls), T_ASSIST_NOW, $clock, $who('a@x.co'));
    eq($signed[0], 200, 'a session is enough, no Firebase token');
    $calls = array();
    $none = assist_handle('POST', T_ASSIST_ORIGIN, 'Bearer ' . t_id_token(), json_encode(array('question' => 'q')), $config,
        assist_world($answer, $calls), T_ASSIST_NOW, $clock, $who(null));
    eq($none[0], 401, 'no session: a Firebase token is not accepted in session mode');
    eq(count(calls_matching($calls, 'api.anthropic.com')), 0);
});
