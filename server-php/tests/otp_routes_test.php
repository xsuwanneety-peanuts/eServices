<?php
// The cases of otp-worker/test/routes.test.ts, against the PHP handler.

define('T_ORIGIN', 'http://localhost:3000');
define('T_OTP_URL', 'https://backoffice.example/getOTP.php');
define('T_NOW_MS', 1797300000000.0);

function otp_config($dir)
{
    return array(
        'OTP_API_URL' => T_OTP_URL,
        'ALLOWED_ORIGINS' => T_ORIGIN,
        'DATA_DIR' => $dir,
        'SERVICE_ACCOUNT_JSON' => file_get_contents(__DIR__ . '/fixtures/test-service-account.json'),
    );
}

/**
 * Fake Google + Backoffice. $accounts answers successive lookups (the last one repeats);
 * $employee is the directory entry or null; $backoffice is a function(body) -> array(status, body) or 'down'.
 */
function otp_world($accounts, $employee, $backoffice, &$calls)
{
    $state = array('accounts' => $accounts);
    return fake_http(array(
        array('oauth2.googleapis.com', array(200, array('access_token' => 'at', 'expires_in' => 3600))),
        array('accounts:lookup', function () use (&$state) {
            $a = count($state['accounts']) > 1 ? array_shift($state['accounts']) : $state['accounts'][0];
            return array(200, $a === null ? array() : array('users' => array(array('localId' => $a['uid'], 'disabled' => !empty($a['disabled'])))));
        }),
        array('documents:runQuery', function () use ($employee) {
            return array(200, $employee === null ? array(array('readTime' => 'x'))
                : array(array('document' => array('fields' => array('disabled' => array('booleanValue' => !empty($employee['disabled'])))))));
        }),
        array('/accounts', array(200, array('localId' => 'created-uid'))),
        array(T_OTP_URL, function ($m, $u, $h, $body) use ($backoffice) {
            return is_callable($backoffice) ? call_user_func($backoffice, $body) : $backoffice;
        }),
    ), $calls);
}

function sent_ref($ref)
{
    return function () use ($ref) {
        return array(200, array('status' => 200, 'data' => array('ref' => $ref)));
    };
}

function code_ok()
{
    return function () {
        return array(200, array('status' => 200, 'message' => 'success'));
    };
}

function calls_to($calls, $part)
{
    $n = 0;
    foreach ($calls as $c) if (strpos($c['url'], $part) !== false) $n++;
    return $n;
}

function post_otp($path, $body, $config, $http, $nowMs = T_NOW_MS, $origin = T_ORIGIN)
{
    $GLOBALS['log_sink'] = array();
    $res = otp_handle($path, 'POST', $origin, is_string($body) ? $body : json_encode($body), $config, $http, $nowMs);
    foreach ($GLOBALS['log_sink'] as $line) {
        foreach (array('name@jaymart.co.th', '123456', 'AB12CD', 'eyJ', 'PRIVATE KEY') as $secret) {
            ok(strpos($line, $secret) === false, 'log line holds private text');
        }
    }
    unset($GLOBALS['log_sink']);
    return array('status' => $res[0], 'headers' => $res[1], 'body' => json_decode($res[2], true), 'raw' => $res[2]);
}

function proof_for($config, $email, $ref, $nowMs = T_NOW_MS)
{
    return make_proof($config['SERVICE_ACCOUNT_JSON'], $email, $ref, $nowMs);
}

// ---- /otp/request ----

test('request: asks Backoffice for a code and returns the ref', function () {
    $config = otp_config(temp_dir());
    $res = post_otp('/otp/request', array('email' => 'Name@Jaymart.co.th'), $config, otp_world(array(array('uid' => 'u1')), array(), sent_ref('AB12CD'), $calls));
    eq($res['status'], 200);
    eq($res['body']['ref'], 'AB12CD');
    ok(is_string($res['body']['proof']) && $res['body']['proof'] !== '', 'proof');
    eq($calls[count($calls) - 1]['body'], 'Email=name%40jaymart.co.th');
    eq($res['headers']['Access-Control-Allow-Origin'], T_ORIGIN);
});

test('request: adds OtpAgain=Y on resend', function () {
    $config = otp_config(temp_dir());
    post_otp('/otp/request', array('email' => 'a@b.co', 'resend' => true), $config, otp_world(array(array('uid' => 'u1')), array(), sent_ref('R'), $calls));
    eq($calls[count($calls) - 1]['body'], 'Email=a%40b.co&OtpAgain=Y');
});

test('request: rejects a bad email without calling anyone', function () {
    $config = otp_config(temp_dir());
    $res = post_otp('/otp/request', array('email' => 'nope'), $config, otp_world(array(array('uid' => 'u1')), array(), sent_ref('R'), $calls));
    eq($res['status'], 400);
    eq($res['body']['error'], otp_message('badEmail'));
    eq(count($calls), 0);
});

test('request: a body that is not a JSON object is a bad email', function () {
    foreach (array('"x"', '[]', '{', '') as $raw) {
        $res = post_otp('/otp/request', $raw, otp_config(temp_dir()), otp_world(array(array('uid' => 'u1')), array(), sent_ref('R'), $calls));
        eq($res['status'], 400, 'body ' . $raw);
    }
});

test('request: 502 when Backoffice answers HTML', function () {
    $res = post_otp('/otp/request', array('email' => 'a@b.co'), otp_config(temp_dir()), otp_world(array(array('uid' => 'u1')), array(), array(200, '<html>'), $calls));
    eq($res['status'], 502);
    eq($res['body']['error'], otp_message('unavailable'));
});

test('request: 502 when Backoffice cannot be reached', function () {
    $res = post_otp('/otp/request', array('email' => 'a@b.co'), otp_config(temp_dir()), otp_world(array(array('uid' => 'u1')), array(), 'down', $calls));
    eq($res['status'], 502);
    eq($res['body']['error'], otp_message('unavailable'));
});

test('request: 502 with Backoffice\'s own message when it refuses', function () {
    $res = post_otp('/otp/request', array('email' => 'a@b.co'), otp_config(temp_dir()), otp_world(array(array('uid' => 'u1')), array(),
        function () { return array(200, array('status' => 400, 'message' => 'ไม่พบผู้ใช้')); }, $calls));
    eq($res['status'], 502);
    eq($res['body']['error'], 'ไม่พบผู้ใช้');
});

test('request: creates the account for an active employee, then sends the code', function () {
    $res = post_otp('/otp/request', array('email' => 'a@b.co'), otp_config(temp_dir()), otp_world(array(null), array(), sent_ref('R'), $calls));
    eq($res['status'], 200);
    eq(calls_to($calls, '/v1/projects/test-project/accounts') - calls_to($calls, 'accounts:lookup'), 1);
    eq(calls_to($calls, T_OTP_URL), 1);
});

test('request: 404 and nothing created when the email is not in the directory', function () {
    $res = post_otp('/otp/request', array('email' => 'a@b.co'), otp_config(temp_dir()), otp_world(array(null), null, sent_ref('R'), $calls));
    eq($res['status'], 404);
    eq($res['body']['error'], otp_message('noAccount'));
    eq(calls_to($calls, T_OTP_URL), 0);
    eq(calls_to($calls, '/accounts') - calls_to($calls, 'accounts:lookup'), 0);
});

test('request: 404 for a switched-off employee, with or without an account', function () {
    $res = post_otp('/otp/request', array('email' => 'a@b.co'), otp_config(temp_dir()), otp_world(array(null), array('disabled' => true), sent_ref('R'), $calls));
    eq($res['status'], 404);
    $res = post_otp('/otp/request', array('email' => 'a@b.co'), otp_config(temp_dir()), otp_world(array(array('uid' => 'u1')), array('disabled' => true), sent_ref('R'), $calls));
    eq($res['status'], 404);
    eq(calls_to($calls, T_OTP_URL), 0);
});

test('request: 429 over the per-email limit, without calling Backoffice', function () {
    $config = otp_config(temp_dir());
    post_otp('/otp/request', array('email' => 'a@b.co'), $config, otp_world(array(array('uid' => 'u1')), array(), sent_ref('R'), $calls));
    $res = post_otp('/otp/request', array('email' => 'a@b.co'), $config, otp_world(array(array('uid' => 'u1')), array(), sent_ref('R'), $calls), T_NOW_MS + 5000);
    eq($res['status'], 429);
    eq($res['body']['error'], otp_message('tooMany'));
    eq(calls_to($calls, T_OTP_URL), 0);
});

// ---- /otp/verify ----

test('verify: returns a custom token for the existing uid', function () {
    $config = otp_config(temp_dir());
    $res = post_otp('/otp/verify', array('email' => 'a@b.co', 'otp' => '123456', 'ref' => 'R1', 'proof' => proof_for($config, 'a@b.co', 'R1')),
        $config, otp_world(array(array('uid' => 'u1')), array(), code_ok(), $calls));
    eq($res['status'], 200);
    $claims = jwt_part($res['body']['token'], 1);
    eq($claims['uid'], 'u1');
    eq($claims['aud'], CUSTOM_TOKEN_AUD);
});

test('verify: 400 for a code that is not six digits or an empty ref', function () {
    $config = otp_config(temp_dir());
    $res = post_otp('/otp/verify', array('email' => 'a@b.co', 'otp' => '12345', 'ref' => 'R1', 'proof' => 'x'), $config, otp_world(array(array('uid' => 'u1')), array(), code_ok(), $calls));
    eq($res['status'], 400);
    eq($res['body']['error'], otp_message('badOtp'));
    $res = post_otp('/otp/verify', array('email' => 'a@b.co', 'otp' => '123456', 'ref' => '', 'proof' => 'x'), $config, otp_world(array(array('uid' => 'u1')), array(), code_ok(), $calls));
    eq($res['status'], 400);
});

test('verify: 401 with Backoffice\'s message when the code is wrong', function () {
    $config = otp_config(temp_dir());
    $res = post_otp('/otp/verify', array('email' => 'a@b.co', 'otp' => '123456', 'ref' => 'R1', 'proof' => proof_for($config, 'a@b.co', 'R1')),
        $config, otp_world(array(array('uid' => 'u1')), array(), function () { return array(200, array('status' => 400, 'message' => 'OTP ไม่ถูกต้อง')); }, $calls));
    eq($res['status'], 401);
    eq($res['body']['error'], 'OTP ไม่ถูกต้อง');
});

test('verify: 404 and no token when the account was disabled meanwhile', function () {
    $config = otp_config(temp_dir());
    $res = post_otp('/otp/verify', array('email' => 'a@b.co', 'otp' => '123456', 'ref' => 'R1', 'proof' => proof_for($config, 'a@b.co', 'R1')),
        $config, otp_world(array(array('uid' => 'u1', 'disabled' => true)), array(), code_ok(), $calls));
    eq($res['status'], 404);
    ok(!isset($res['body']['token']), 'no token');
});

test("verify: rejects someone else's ref and proof used with another email, without calling Backoffice", function () {
    $config = otp_config(temp_dir());
    $proof = proof_for($config, 'attacker@b.co', 'R1');
    $res = post_otp('/otp/verify', array('email' => 'victim@b.co', 'otp' => '123456', 'ref' => 'R1', 'proof' => $proof),
        $config, otp_world(array(array('uid' => 'u1')), array(), code_ok(), $calls));
    eq($res['status'], 401);
    eq($res['body']['error'], otp_message('wrongOtp'));
    eq(calls_to($calls, T_OTP_URL), 0);
});

test('verify: rejects a missing proof, an old proof and a proof from another key', function () {
    $config = otp_config(temp_dir());
    $world = otp_world(array(array('uid' => 'u1')), array(), code_ok(), $calls);
    eq(post_otp('/otp/verify', array('email' => 'a@b.co', 'otp' => '123456', 'ref' => 'R1'), $config, $world)['status'], 401, 'missing');
    $old = proof_for($config, 'a@b.co', 'R1', T_NOW_MS - PROOF_TTL_MS - 1000);
    eq(post_otp('/otp/verify', array('email' => 'b@b.co', 'otp' => '123456', 'ref' => 'R1', 'proof' => $old), $config, $world)['status'], 401, 'old');
    $foreign = make_proof('another key file', 'c@b.co', 'R1', T_NOW_MS);
    eq(post_otp('/otp/verify', array('email' => 'c@b.co', 'otp' => '123456', 'ref' => 'R1', 'proof' => $foreign), $config, $world)['status'], 401, 'other key');
    eq(calls_to($calls, T_OTP_URL), 0);
});

test('verify: 429 over the per-email limit, without calling Backoffice', function () {
    $config = otp_config(temp_dir());
    $body = array('email' => 'a@b.co', 'otp' => '123456', 'ref' => 'R1', 'proof' => 'bad');
    for ($i = 0; $i < 5; $i++) post_otp('/otp/verify', $body, $config, otp_world(array(array('uid' => 'u1')), array(), code_ok(), $calls));
    $res = post_otp('/otp/verify', $body, $config, otp_world(array(array('uid' => 'u1')), array(), code_ok(), $calls));
    eq($res['status'], 429);
    eq(calls_to($calls, T_OTP_URL), 0);
});

test('request then verify: the proof from request is accepted by verify', function () {
    $config = otp_config(temp_dir());
    $req = post_otp('/otp/request', array('email' => 'a@b.co'), $config, otp_world(array(array('uid' => 'u1')), array(), sent_ref('R9'), $calls));
    $res = post_otp('/otp/verify', array('email' => 'a@b.co', 'otp' => '123456', 'ref' => $req['body']['ref'], 'proof' => $req['body']['proof']),
        $config, otp_world(array(array('uid' => 'u1')), array(), code_ok(), $calls), T_NOW_MS + 60000);
    eq($res['status'], 200);
});

// ---- CORS and errors ----

test('403 for an origin not on the list, without CORS headers', function () {
    $res = otp_handle('/otp/request', 'POST', 'https://evil.example', '{}', otp_config(temp_dir()), otp_world(array(), array(), sent_ref('R'), $calls), T_NOW_MS);
    eq($res[0], 403);
    ok(!isset($res[1]['Access-Control-Allow-Origin']), 'no CORS header');
});

test('answers the preflight', function () {
    $res = otp_handle('/otp/request', 'OPTIONS', T_ORIGIN, '', otp_config(temp_dir()), otp_world(array(), array(), sent_ref('R'), $calls), T_NOW_MS);
    eq($res[0], 204);
    eq($res[1]['Access-Control-Allow-Methods'], 'POST, OPTIONS');
});

test('404 for an unknown path', function () {
    $res = otp_handle('/otp/other', 'POST', T_ORIGIN, '{}', otp_config(temp_dir()), otp_world(array(), array(), sent_ref('R'), $calls), T_NOW_MS);
    eq($res[0], 404);
});

test('502 and never logs any part of a broken key', function () {
    $config = otp_config(temp_dir());
    $config['SERVICE_ACCOUNT_JSON'] = 'SECRETKEYMATERIAL-----';
    $GLOBALS['log_sink'] = array();
    $res = otp_handle('/otp/request', 'POST', T_ORIGIN, '{"email":"a@b.co"}', $config, otp_world(array(), array(), sent_ref('R'), $calls), T_NOW_MS);
    eq($res[0], 502);
    ok(strpos(implode("\n", $GLOBALS['log_sink']), 'SECRETKEYM') === false, 'key in log');
    ok(strpos($res[2], 'SECRETKEYM') === false, 'key in reply');
    unset($GLOBALS['log_sink']);
});

test('old otp routes closed once the new OTP is on', function () {
    $config = otp_config(temp_dir());
    $config['OTP_FLOW'] = 'core';
    $http = otp_world(array(array('uid' => 'u1')), null, sent_ref('AB12CD'), $calls);
    eq(post_otp('/otp/request', array('email' => 'name@jaymart.co.th'), $config, $http)['status'], 404);
    eq(post_otp('/otp/verify', array('email' => 'name@jaymart.co.th'), $config, $http)['status'], 404);
    eq(count($calls), 0, 'Backoffice not called');
});
