<?php
// send-otp / verify-otp rules from the company manual (lib/otp_core.php)

define('CORE_T0', 1800000000);
define('CORE_SECRET', 'hmac-secret-0123456789-0123456789');
define('CORE_401', 'รหัส OTP ไม่ถูกต้องหรือหมดอายุ หากลองหลายครั้งแล้ว กรุณารอ 15 นาที');

/**
 * A world for the rules: $accounts = emails that may sign in (others get "no account"),
 * mail answers $mailReply. Returns an object-like array; $w['mails'] are the sent codes by email.
 */
function core_world($accounts = array('a@jaymartinsurance.co.th'), $mailReply = null)
{
    $w = array('mails' => array(), 'calls' => array(), 'signed' => array());
    $w['store'] = otp_store_open(temp_dir() . '/otp.sqlite');
    $w['config'] = array(
        'APP_ENV' => 'uat',
        'ALLOWED_EMAIL_DOMAIN' => 'jaymartinsurance.co.th',
        'OTP_HMAC_SECRET' => CORE_SECRET,
        'CORE_EMAIL_URL' => 'https://core-mail.test/send',
        'CORE_EMAIL_TOKEN' => 'core-token-xyz',
        'CORE_EMAIL_SERVICE_NAME' => 'deskos',
        'MAIL_REDIRECT' => '',
        'MAIL_MODE' => '',
        'DATA_DIR' => temp_dir(),
    );
    $mails = &$w['mails'];
    $calls = &$w['calls'];
    $w['http'] = function ($method, $url, $headers, $body) use (&$mails, &$calls, $mailReply) {
        $calls[] = $body;
        $sent = json_decode($body, true);
        if (preg_match('#class="otp-code"[^>]*>(\d+)<#', $sent['data']['body'], $m)) $mails[$sent['data']['email'][0]['to']][] = $m[1];
        return array('status' => 200, 'body' => json_encode($mailReply === null ? array(array('status' => 200)) : $mailReply));
    };
    $w['account'] = function ($email, $create) use ($accounts) {
        if (!in_array($email, $accounts, true)) throw new OtpFailure(404, 'no account');
        return 'uid-' . $email;
    };
    $signed = &$w['signed'];
    $w['signed_in'] = function ($email, $uid) use (&$signed) {
        $signed[] = $uid;
        return array('cookie' => 'deskos_session=for-' . $uid . '; HttpOnly', 'user' => array('email' => $email));
    };
    return $w;
}

function core_ctx(&$w, $now, $ip = '10.0.0.1')
{
    return array(
        'config' => $w['config'], 'http' => $w['http'], 'store' => $w['store'],
        'ip' => $ip, 'ua' => 'TestBrowser', 'now' => $now,
        'account' => $w['account'], 'signed_in' => $w['signed_in'],
    );
}

/** One send-otp, with its background part run. Returns the reply. */
function core_send(&$w, $email, $now, $ip = '10.0.0.1')
{
    $out = otp_send(array('email' => $email), core_ctx($w, $now, $ip));
    if ($out['after'] !== null) call_user_func($out['after']);
    return $out['reply'];
}

function core_verify(&$w, $email, $code, $now, $ip = '10.0.0.1')
{
    return otp_check(array('email' => $email, 'code' => $code), core_ctx($w, $now, $ip));
}

function core_body($reply)
{
    return json_decode($reply[2], true);
}

function last_code(&$w, $email)
{
    $list = isset($w['mails'][$email]) ? $w['mails'][$email] : array();
    return $list ? $list[count($list) - 1] : null;
}

test('real email gets 200 and a mail', function () {
    $w = core_world();
    $reply = core_send($w, '  A@JaymartInsurance.co.th ', CORE_T0);
    eq($reply[0], 200);
    eq(core_body($reply), array('ok' => true));
    ok(preg_match('/^\d{6}$/', last_code($w, 'a@jaymartinsurance.co.th')) === 1, 'six digits sent');
});

test('unknown, disabled and locked emails get identical 200 and no mail', function () {
    $w = core_world(array('a@jaymartinsurance.co.th', 'locked@jaymartinsurance.co.th'));
    $w['store']->add_failure('locked@jaymartinsurance.co.th', 1, CORE_T0 + 900);
    $known = core_send($w, 'a@jaymartinsurance.co.th', CORE_T0, '10.0.0.1');
    $unknown = core_send($w, 'nobody@jaymartinsurance.co.th', CORE_T0, '10.0.0.2');
    $locked = core_send($w, 'locked@jaymartinsurance.co.th', CORE_T0, '10.0.0.3');
    eq($unknown, $known);
    eq($locked, $known);
    eq(count($w['calls']), 1, 'only the active, unlocked email gets a mail');
});

test('wrong domain 400', function () {
    $w = core_world();
    $reply = core_send($w, 'a@gmail.com', CORE_T0);
    eq($reply[0], 400);
    eq(core_body($reply), array('error' => 'กรุณาระบุอีเมลบริษัทให้ถูกต้อง'));
    eq(core_send($w, '', CORE_T0)[0], 400);
    eq(core_send($w, 'a@sub.jaymartinsurance.co.th', CORE_T0)[0], 400);
});

test('second request within 60 s 429 with secondsLeft', function () {
    $w = core_world();
    foreach (array('a@jaymartinsurance.co.th', 'nobody@jaymartinsurance.co.th') as $email) {
        eq(core_send($w, $email, CORE_T0)[0], 200);
        $again = core_send($w, $email, CORE_T0 + 20);
        eq($again[0], 429);
        eq(core_body($again), array('error' => 'กรุณารอ 40 วินาที', 'secondsLeft' => 40));
        eq(core_send($w, $email, CORE_T0 + 60)[0], 200, 'after the cooldown');
    }
});

test('6th request in an hour 429', function () {
    $w = core_world();
    for ($i = 0; $i < 5; $i++) eq(core_send($w, 'a@jaymartinsurance.co.th', CORE_T0 + $i * 61)[0], 200, 'request ' . ($i + 1));
    $sixth = core_send($w, 'a@jaymartinsurance.co.th', CORE_T0 + 5 * 61);
    eq($sixth[0], 429);
    eq(core_body($sixth), array('error' => 'ขอรหัสบ่อยเกินไป กรุณาลองใหม่ภายหลัง'));
    eq(core_send($w, 'a@jaymartinsurance.co.th', CORE_T0 + 3601)[0], 200, 'an hour after the first');
});

test('21st request from one IP 429', function () {
    $w = core_world();
    for ($i = 0; $i < 20; $i++) eq(core_send($w, "u$i@jaymartinsurance.co.th", CORE_T0, '1.2.3.4')[0], 200);
    eq(core_send($w, 'u20@jaymartinsurance.co.th', CORE_T0, '1.2.3.4')[0], 429);
    eq(core_send($w, 'u20@jaymartinsurance.co.th', CORE_T0, '1.2.3.5')[0], 200, 'another IP');
});

test('right code 200', function () {
    $w = core_world();
    core_send($w, 'a@jaymartinsurance.co.th', CORE_T0);
    $reply = core_verify($w, 'A@jaymartinsurance.co.th', last_code($w, 'a@jaymartinsurance.co.th'), CORE_T0 + 30);
    eq($reply[0], 200);
    eq(core_body($reply), array('user' => array('email' => 'a@jaymartinsurance.co.th')));
    eq($reply[1]['Set-Cookie'], 'deskos_session=for-uid-a@jaymartinsurance.co.th; HttpOnly');
});

test('session mode sets the cookie', function () {
    $w = core_world();
    $w['signed_in'] = function ($email, $uid) {
        return array('cookie' => 'deskos_session=abc; HttpOnly', 'user' => array('email' => $email));
    };
    core_send($w, 'a@jaymartinsurance.co.th', CORE_T0);
    $reply = core_verify($w, 'a@jaymartinsurance.co.th', last_code($w, 'a@jaymartinsurance.co.th'), CORE_T0 + 30);
    eq($reply[0], 200);
    eq(core_body($reply), array('user' => array('email' => 'a@jaymartinsurance.co.th')));
    eq($reply[1]['Set-Cookie'], 'deskos_session=abc; HttpOnly');
});

test('missing data 400', function () {
    $w = core_world();
    eq(core_verify($w, 'a@jaymartinsurance.co.th', '', CORE_T0)[0], 400);
    eq(core_verify($w, '', '123456', CORE_T0)[0], 400);
    eq(core_body(core_verify($w, 'a@jaymartinsurance.co.th', '12a456', CORE_T0)), array('error' => 'กรุณาระบุอีเมลและรหัส OTP 6 หลัก'));
});

test('same code twice 401', function () {
    $w = core_world();
    core_send($w, 'a@jaymartinsurance.co.th', CORE_T0);
    $code = last_code($w, 'a@jaymartinsurance.co.th');
    eq(core_verify($w, 'a@jaymartinsurance.co.th', $code, CORE_T0 + 1)[0], 200);
    $again = core_verify($w, 'a@jaymartinsurance.co.th', $code, CORE_T0 + 2);
    eq($again[0], 401);
    eq(core_body($again), array('error' => CORE_401));
});

test('expired code 401', function () {
    $w = core_world();
    core_send($w, 'a@jaymartinsurance.co.th', CORE_T0);
    eq(core_verify($w, 'a@jaymartinsurance.co.th', last_code($w, 'a@jaymartinsurance.co.th'), CORE_T0 + 601)[0], 401);
});

test('old code after new one 401', function () {
    $w = core_world();
    core_send($w, 'a@jaymartinsurance.co.th', CORE_T0);
    $old = last_code($w, 'a@jaymartinsurance.co.th');
    core_send($w, 'a@jaymartinsurance.co.th', CORE_T0 + 61);
    $new = last_code($w, 'a@jaymartinsurance.co.th');
    if ($old === $new) return; // one in a million: both codes the same
    eq(core_verify($w, 'a@jaymartinsurance.co.th', $old, CORE_T0 + 62)[0], 401);
    eq(core_verify($w, 'a@jaymartinsurance.co.th', $new, CORE_T0 + 63)[0], 200);
});

test('unknown email 401 without checking', function () {
    $w = core_world();
    eq(core_body(core_verify($w, 'nobody@jaymartinsurance.co.th', '123456', CORE_T0)), array('error' => CORE_401));
});

test('5 wrong codes lock, right code 401 until 15 min', function () {
    $w = core_world();
    core_send($w, 'a@jaymartinsurance.co.th', CORE_T0);
    $code = last_code($w, 'a@jaymartinsurance.co.th');
    $wrong = $code === '000000' ? '111111' : '000000';
    for ($i = 0; $i < 5; $i++) eq(core_verify($w, 'a@jaymartinsurance.co.th', $wrong, CORE_T0 + 10 + $i)[0], 401);
    eq(core_verify($w, 'a@jaymartinsurance.co.th', $code, CORE_T0 + 20)[0], 401, 'locked');
    // Still locked: asking for a code sends nothing
    $mailsBefore = count($w['calls']);
    eq(core_send($w, 'a@jaymartinsurance.co.th', CORE_T0 + 100)[0], 200);
    eq(count($w['calls']), $mailsBefore);
    // After 15 minutes a new code works
    core_send($w, 'a@jaymartinsurance.co.th', CORE_T0 + 15 + 901);
    eq(core_verify($w, 'a@jaymartinsurance.co.th', last_code($w, 'a@jaymartinsurance.co.th'), CORE_T0 + 15 + 902)[0], 200);
});

test('verify cap per IP 429', function () {
    $w = core_world();
    for ($i = 0; $i < 60; $i++) core_verify($w, 'nobody@jaymartinsurance.co.th', '123456', CORE_T0 + $i, '9.9.9.9');
    $reply = core_verify($w, 'nobody@jaymartinsurance.co.th', '123456', CORE_T0 + 60, '9.9.9.9');
    eq($reply[0], 429);
    eq(core_body($reply), array('error' => 'ทำรายการบ่อยเกินไป กรุณาลองใหม่ภายหลัง'));
});

test('core email status 500 leaves no code', function () {
    $w = core_world(array('a@jaymartinsurance.co.th'), array(array('status' => 500, 'message' => 'fail')));
    eq(core_send($w, 'a@jaymartinsurance.co.th', CORE_T0)[0], 200);
    eq($w['store']->latest_code('a@jaymartinsurance.co.th', CORE_T0), null);
    $actions = array();
    foreach ($w['store']->audit_rows() as $row) $actions[] = $row['action'] . ':' . $row['reason'];
    ok(in_array('send_failed:status_500', $actions, true), 'audit has the failure: ' . implode(',', $actions));
});

test('audit never has the code', function () {
    $w = core_world();
    core_send($w, 'a@jaymartinsurance.co.th', CORE_T0);
    $code = last_code($w, 'a@jaymartinsurance.co.th');
    core_verify($w, 'a@jaymartinsurance.co.th', '999999' === $code ? '888888' : '999999', CORE_T0 + 5);
    core_verify($w, 'a@jaymartinsurance.co.th', $code, CORE_T0 + 6);
    $all = json_encode($w['store']->audit_rows());
    ok(strpos($all, $code) === false, 'code in audit');
    ok(strpos($all, 'core-token-xyz') === false, 'token in audit');
    ok(strpos($all, 'firebase-token') === false, 'session token in audit');
    ok(strpos($all, 'verify_ok') !== false && strpos($all, 'send_ok') !== false, 'audit written');
});

test('codes are stored as hmac only', function () {
    $w = core_world();
    core_send($w, 'a@jaymartinsurance.co.th', CORE_T0);
    $code = last_code($w, 'a@jaymartinsurance.co.th');
    $row = $w['store']->latest_code('a@jaymartinsurance.co.th', CORE_T0);
    eq($row['otp_hash'], hash_hmac('sha256', $code, CORE_SECRET));
});

test('a code starting with 0 works (kept as a string end to end)', function () {
    $w = core_world();
    core_send($w, 'a@jaymartinsurance.co.th', CORE_T0);
    // Replace the sent code with one that starts with zeros, as random_int can give
    $w['store']->replace_code('a@jaymartinsurance.co.th', hash_hmac('sha256', '000123', CORE_SECRET), CORE_T0 + 600, CORE_T0 + 1);
    eq(core_verify($w, 'a@jaymartinsurance.co.th', '123', CORE_T0 + 2)[0], 400, 'a number without its zeros is not a code');
    eq(core_verify($w, 'a@jaymartinsurance.co.th', '000123', CORE_T0 + 3)[0], 200);
});

test('generated codes keep their leading zeros', function () {
    $w = core_world();
    for ($i = 0; $i < 300; $i++) {
        $code = otp_core_code($w['config']);
        ok(strlen($code) === 6 && ctype_digit($code), 'six digits: ' . $code);
    }
});

test('mail greets the employee by name', function () {
    $w = core_world();
    $out = otp_send(array('email' => 'a@jaymartinsurance.co.th'), array_merge(core_ctx($w, CORE_T0), array(
        'name_of' => function ($email) { return 'สมชาย ใจดี'; },
    )));
    call_user_func($out['after']);
    ok(strpos($w['calls'][0], 'สวัสดี สมชาย ใจดี') !== false, 'greeting');
});

test('a failing name lookup still sends the code', function () {
    $w = core_world();
    $out = otp_send(array('email' => 'a@jaymartinsurance.co.th'), array_merge(core_ctx($w, CORE_T0), array(
        'name_of' => function ($email) { throw new Exception('directory down'); },
    )));
    call_user_func($out['after']);
    ok(last_code($w, 'a@jaymartinsurance.co.th') !== null, 'code sent without a name');
});
