<?php
// Task 2: signing in with the server's own session (lib/session.php, lib/api.php), AUTH_MODE=session.

define('T_S_OTP_URL', 'https://backoffice.example/getOTP.php');
define('T_S_NOW', 1797300000000.0);
define('T_S_HOUR', 3600000.0);

function s_config($over = array())
{
    return array_merge(config_defaults(), array(
        'AUTH_MODE' => 'session',
        'OTP_API_URL' => T_S_OTP_URL,
        'APP_SECRET' => 'test-app-secret',
        'ADMIN_EMAILS' => ' Boss@JMI.co.th , ',
        'DATA_DIR' => temp_dir(),
    ), $over);
}

/** A store with one active employee (somchai) and one switched off (dao). */
function s_store()
{
    $s = memory_store();
    $s->put('employees', array('id' => 'e1', 'data' => array('id' => 'e1', 'email' => 'somchai@jmi.co.th', 'name' => 'สมชาย', 'role' => 'approver', 'departmentId' => 'it')));
    $s->put('employees', array('id' => 'e2', 'data' => array('id' => 'e2', 'email' => 'dao@jmi.co.th', 'name' => 'ดาว', 'role' => 'employee', 'departmentId' => 'hr', 'disabled' => true)));
    return $s;
}

/** Backoffice answering every request with a ref and every check with $verifyOk. */
function s_http(&$calls, $verifyOk = true)
{
    return fake_http(array(
        array(T_S_OTP_URL, function ($m, $u, $h, $body) use ($verifyOk) {
            parse_str($body, $f);
            if (isset($f['otp'])) return array(200, $verifyOk ? array('status' => 200, 'message' => 'success') : array('status' => 400, 'message' => 'รหัสผิด'));
            return array(200, array('status' => 200, 'data' => array('ref' => 'REF1')));
        }),
    ), $calls);
}

/** One /api call. $req: cookie and content type (JSON unless given). */
function s_api($method, $path, $body, $store, $config, &$calls, $cookie = '', $nowMs = T_S_NOW, $contentType = 'application/json', $verifyOk = true)
{
    return api_handle($method, $path, array('cookie' => $cookie, 'content_type' => $contentType),
        $body === null ? '' : json_encode($body), $config, $store, s_http($calls, $verifyOk), $nowMs);
}

function s_json($reply)
{
    return json_decode($reply[2], true);
}

/** Signs in through request + verify; returns the verify reply. */
function s_sign_in($email, $store, $config, $remember = false, $nowMs = T_S_NOW)
{
    $req = s_api('POST', '/api/otp/request', array('email' => $email), $store, $config, $c1, '', $nowMs);
    eq($req[0], 200, 'request for ' . $email);
    $proof = s_json($req)['proof'];
    return s_api('POST', '/api/otp/verify', array('email' => $email, 'otp' => '123456', 'ref' => 'REF1', 'proof' => $proof, 'remember' => $remember),
        $store, $config, $c2, '', $nowMs);
}

/** "deskos_session=<token>" from a Set-Cookie header, for the next request's Cookie header. */
function s_cookie($reply)
{
    $set = $reply[1]['Set-Cookie'];
    return substr($set, 0, strpos($set, ';'));
}

function s_token($reply)
{
    return substr(s_cookie($reply), strlen('deskos_session='));
}

// ---- AUTH_MODE

test('session: with AUTH_MODE firebase (the default) /api sign-in is not there', function () {
    $config = s_config(array('AUTH_MODE' => 'firebase'));
    eq(s_api('GET', '/api/me', null, s_store(), $config, $calls)[0], 404);
    eq(s_api('POST', '/api/otp/request', array('email' => 'somchai@jmi.co.th'), s_store(), $config, $calls)[0], 404);
    eq(count($calls), 0, 'Backoffice not called');
});

test('session: AUTH_MODE session without APP_SECRET is a server error, not a sign-in', function () {
    $reply = s_api('POST', '/api/otp/request', array('email' => 'somchai@jmi.co.th'), s_store(), s_config(array('APP_SECRET' => '')), $calls);
    eq($reply[0], 500);
    eq(count($calls), 0);
});

// ---- who may sign in

test('session: an active employee gets a code; unknown and switched-off people do not', function () {
    $ok = s_api('POST', '/api/otp/request', array('email' => ' Somchai@JMI.co.th '), s_store(), s_config(), $calls);
    eq($ok[0], 200);
    eq(s_json($ok)['ref'], 'REF1');
    ok(s_json($ok)['proof'] !== '', 'proof');
    foreach (array('nobody@jmi.co.th', 'dao@jmi.co.th') as $email) {
        $reply = s_api('POST', '/api/otp/request', array('email' => $email), s_store(), s_config(), $calls);
        eq($reply[0], 404, $email);
        eq(s_json($reply)['error'], otp_message('noAccount'), $email);
        eq(count($calls), 0, $email . ': Backoffice not called');
    }
});

test('session: an admin email may sign in before anyone is in the directory', function () {
    $store = memory_store();
    $reply = s_sign_in('boss@jmi.co.th', $store, s_config());
    eq($reply[0], 200);
    $me = s_api('GET', '/api/me', null, $store, s_config(), $calls, s_cookie($reply));
    eq($me[0], 200);
    eq(s_json($me)['isAdmin'], true);
    eq(s_json($me)['role'], 'system_admin');
    eq(s_json($me)['email'], 'boss@jmi.co.th');
});

// ---- the cookie and the session row

test('session: a verified code sets an HttpOnly, Secure, SameSite=Lax cookie and stores only its hash', function () {
    $store = s_store();
    $reply = s_sign_in('somchai@jmi.co.th', $store, s_config());
    eq($reply[0], 200);
    $set = $reply[1]['Set-Cookie'];
    ok(strpos($set, 'deskos_session=') === 0, 'cookie name');
    foreach (array('HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/') as $part) ok(strpos($set, $part) !== false, $part);
    ok(strpos($set, 'Max-Age') === false, 'no Max-Age: gone when the browser closes');
    $token = s_token($reply);
    ok(strlen($token) >= 40, 'long random token');
    eq($store->session_get($token), null, 'the token itself is not stored');
    $row = $store->session_get(hash('sha256', $token));
    eq($row['email'], 'somchai@jmi.co.th');
    eq($row['expires_at'], (int) (T_S_NOW + 8 * T_S_HOUR), 'without "remember": 8 hours at most (company manual SESSION_TTL)');
    eq(s_json($reply)['user']['email'], 'somchai@jmi.co.th');
    ok(strpos($reply[2], $token) === false, 'token not in the body');
});

test('session: "remember" keeps it REMEMBER_DAYS days (30 by default)', function () {
    $store = s_store();
    $reply = s_sign_in('somchai@jmi.co.th', $store, s_config(), true);
    ok(strpos($reply[1]['Set-Cookie'], 'Max-Age=' . (30 * 86400)) !== false, 'cookie kept 30 days');
    eq($store->session_get(hash('sha256', s_token($reply)))['expires_at'], (int) (T_S_NOW + 30 * 24 * T_S_HOUR));
    $seven = s_sign_in('somchai@jmi.co.th', $store, s_config(array('REMEMBER_DAYS' => '7')), true);
    ok(strpos($seven[1]['Set-Cookie'], 'Max-Age=' . (7 * 86400)) !== false, 'REMEMBER_DAYS 7');
});

test('session: a wrong code or a forged proof opens no session', function () {
    $store = s_store();
    $config = s_config();
    $req = s_api('POST', '/api/otp/request', array('email' => 'somchai@jmi.co.th'), $store, $config, $calls);
    $proof = s_json($req)['proof'];
    $wrong = s_api('POST', '/api/otp/verify', array('email' => 'somchai@jmi.co.th', 'otp' => '000000', 'ref' => 'REF1', 'proof' => $proof),
        $store, $config, $calls, '', T_S_NOW, 'application/json', false);
    eq($wrong[0], 401);
    ok(!isset($wrong[1]['Set-Cookie']), 'no cookie');
    $forged = s_api('POST', '/api/otp/verify', array('email' => 'somchai@jmi.co.th', 'otp' => '123456', 'ref' => 'REF1', 'proof' => '9999999999999.abc'),
        $store, $config, $calls);
    eq($forged[0], 401);
    ok(!isset($forged[1]['Set-Cookie']), 'no cookie');
});

// ---- /api/me and current_user

test('session: /api/me gives the person, their role and department, and pollSeconds', function () {
    $store = s_store();
    $cookie = s_cookie(s_sign_in('somchai@jmi.co.th', $store, s_config()));
    $me = s_api('GET', '/api/me', null, $store, s_config(), $calls, $cookie);
    eq($me[0], 200);
    eq(s_json($me), array(
        'email' => 'somchai@jmi.co.th', 'name' => 'สมชาย', 'employeeId' => 'e1', 'role' => 'approver',
        'departmentId' => 'it', 'isAdmin' => false, 'pollSeconds' => 12,
    ));
    eq(s_json(s_api('GET', '/api/me', null, $store, s_config(array('POLL_SECONDS' => '15')), $calls, $cookie))['pollSeconds'], 15);
});

test('session: no cookie, a made-up one or an expired session is 401', function () {
    $store = s_store();
    $reply = s_sign_in('somchai@jmi.co.th', $store, s_config());
    eq(s_api('GET', '/api/me', null, $store, s_config(), $calls)[0], 401);
    eq(s_api('GET', '/api/me', null, $store, s_config(), $calls, 'deskos_session=madeup')[0], 401);
    eq(s_api('GET', '/api/me', null, $store, s_config(), $calls, 'other=1; ' . s_cookie($reply), T_S_NOW + 13 * T_S_HOUR)[0], 401, 'expired');
});

test('session: switching an account off ends its sessions at the next request', function () {
    $store = s_store();
    $cookie = s_cookie(s_sign_in('somchai@jmi.co.th', $store, s_config()));
    $store->put('employees', array('id' => 'e1', 'data' => array('id' => 'e1', 'email' => 'somchai@jmi.co.th', 'role' => 'approver', 'disabled' => true)));
    $ctx = array('store' => $store, 'config' => s_config(), 'cookie' => $cookie, 'nowMs' => T_S_NOW);
    eq(current_user($ctx), null);
    eq($store->session_get(hash('sha256', substr($cookie, strlen('deskos_session=')))), null, 'session deleted');
});

test('session: current_user gives email, role, departmentId and isAdmin', function () {
    $store = s_store();
    $store->put('employees', array('id' => 'e9', 'data' => array('id' => 'e9', 'email' => 'boss@jmi.co.th', 'role' => 'director', 'departmentId' => 'exec')));
    $cookie = s_cookie(s_sign_in('boss@jmi.co.th', $store, s_config()));
    $user = current_user(array('store' => $store, 'config' => s_config(), 'cookie' => $cookie, 'nowMs' => T_S_NOW));
    eq($user['email'], 'boss@jmi.co.th');
    eq($user['role'], 'director', 'the directory role stays');
    eq($user['departmentId'], 'exec');
    eq($user['isAdmin'], true, 'ADMIN_EMAILS makes an admin');
});

// ---- logout and request rules

test('session: logout deletes the session and clears the cookie', function () {
    $store = s_store();
    $reply = s_sign_in('somchai@jmi.co.th', $store, s_config());
    $cookie = s_cookie($reply);
    $out = s_api('POST', '/api/logout', array(), $store, s_config(), $calls, $cookie);
    eq($out[0], 200);
    ok(strpos($out[1]['Set-Cookie'], 'Max-Age=0') !== false, 'cookie cleared');
    eq($store->session_get(hash('sha256', s_token($reply))), null);
    eq(s_api('GET', '/api/me', null, $store, s_config(), $calls, $cookie)[0], 401);
    eq(s_api('POST', '/api/logout', array(), $store, s_config(), $calls)[0], 200, 'logging out twice is fine');
});

test('session: a POST that is not JSON is refused (a form from another site cannot send one)', function () {
    eq(s_api('POST', '/api/otp/request', array('email' => 'somchai@jmi.co.th'), s_store(), s_config(), $calls, '', T_S_NOW, 'application/x-www-form-urlencoded')[0], 415);
    eq(s_api('POST', '/api/logout', array(), s_store(), s_config(), $calls, '', T_S_NOW, 'text/plain')[0], 415);
    eq(count($calls), 0);
});

test('session: unknown /api paths and wrong methods are 404', function () {
    eq(s_api('GET', '/api/otp/request', null, s_store(), s_config(), $calls)[0], 404);
    eq(s_api('POST', '/api/nothing', array(), s_store(), s_config(), $calls)[0], 404);
});
