<?php
// /api/auth/* routes of the new OTP (lib/api.php api_auth_handle)

define('AUTH_T0_MS', 1800000000000.0);

function auth_config($over = array())
{
    return array_merge(array(
        'AUTH_MODE' => 'firebase',
        'OTP_FLOW' => 'core',
        'APP_ENV' => 'uat',
        'ALLOWED_EMAIL_DOMAIN' => 'jaymartinsurance.co.th',
        'OTP_HMAC_SECRET' => str_repeat('k', 40),
        'MAIL_MODE' => 'outbox',
        'MAIL_REDIRECT' => '',
        'APP_SECRET' => 'app-secret',
        'ADMIN_EMAILS' => '',
        'REMEMBER_DAYS' => '30',
        'TRUSTED_PROXIES' => '172.28.250.0/28',
        'DATA_DIR' => temp_dir(),
        'SERVICE_ACCOUNT_JSON' => file_get_contents(__DIR__ . '/fixtures/test-service-account.json'),
    ), $over);
}

/** One /api/auth call; runs the part after the reply too. Returns the reply. */
function auth_call($path, $body, $config, $deps, $nowMs = AUTH_T0_MS, $req = array())
{
    $req = array_merge(array('cookie' => '', 'content_type' => 'application/json', 'remote_addr' => '172.28.250.1', 'xff' => '10.9.9.9', 'ua' => 'UA'), $req);
    $out = api_auth_handle('POST', $path, $req, is_string($body) ? $body : json_encode($body), $config, $deps, $nowMs);
    if ($out['after'] !== null) call_user_func($out['after']);
    return $out['reply'];
}

/** The code written to the outbox for the last mail. */
function outbox_code($config)
{
    $files = glob($config['DATA_DIR'] . '/outbox/*.html');
    sort($files);
    preg_match('#class="otp-code"[^>]*>(\d+)<#', file_get_contents($files[count($files) - 1]), $m);
    return $m[1];
}

function auth_deps($http, $store = null)
{
    return array('http' => $http, 'store' => $store, 'early_reply' => true);
}

test('auth routes 404 unless core', function () {
    $http = fake_http(array(), $calls);
    $reply = auth_call('/api/auth/send-otp', array('email' => 'a@jaymartinsurance.co.th'), auth_config(array('OTP_FLOW' => 'backoffice')), auth_deps($http));
    eq($reply[0], 404);
    eq(auth_call('/api/auth/other', array(), auth_config(), auth_deps($http))[0], 404);
});

test('send-otp needs json', function () {
    $http = fake_http(array(), $calls);
    $reply = auth_call('/api/auth/send-otp', 'email=a', auth_config(), auth_deps($http), AUTH_T0_MS, array('content_type' => 'application/x-www-form-urlencoded'));
    eq($reply[0], 415);
});

test('stage 1 send and verify returns a firebase token', function () {
    $config = auth_config();
    $http = otp_world(array(array('uid' => 'uid-a')), array('disabled' => false), null, $calls);
    eq(auth_call('/api/auth/send-otp', array('email' => 'a@jaymartinsurance.co.th'), $config, auth_deps($http))[0], 200);
    $reply = auth_call('/api/auth/verify-otp', array('email' => 'a@jaymartinsurance.co.th', 'code' => outbox_code($config)), $config, auth_deps($http), AUTH_T0_MS + 5000);
    eq($reply[0], 200);
    $body = json_decode($reply[2], true);
    eq($body['ok'], true);
    ok(substr_count($body['token'], '.') === 2, 'a signed custom token');
});

test('the client ip is the last forwarded address', function () {
    $config = auth_config();
    $http = otp_world(array(null), null, null, $calls);
    auth_call('/api/auth/send-otp', array('email' => 'x@jaymartinsurance.co.th'), $config, auth_deps($http), AUTH_T0_MS, array('xff' => '6.6.6.6, 10.1.2.3'));
    $rows = otp_store_open($config['DATA_DIR'] . '/otp.sqlite')->audit_rows();
    eq($rows[0]['ip'], '10.1.2.3');
});

test('session verify sets cookie', function () {
    $config = auth_config(array('AUTH_MODE' => 'session'));
    $store = memory_store();
    $store->put('employees', array('id' => 'e1', 'data' => array('id' => 'e1', 'email' => 'a@jaymartinsurance.co.th', 'name' => 'เอ', 'role' => 'employee')));
    $http = fake_http(array(), $calls);
    auth_call('/api/auth/send-otp', array('email' => 'a@jaymartinsurance.co.th'), $config, auth_deps($http, $store));
    $reply = auth_call('/api/auth/verify-otp', array('email' => 'a@jaymartinsurance.co.th', 'code' => outbox_code($config), 'remember' => true), $config, auth_deps($http, $store), AUTH_T0_MS + 5000);
    eq($reply[0], 200);
    ok(strpos($reply[1]['Set-Cookie'], 'deskos_session=') === 0, 'session cookie');
    ok(strpos($reply[1]['Set-Cookie'], 'Max-Age=' . (30 * 86400)) !== false, 'remembered 30 days');
    eq(json_decode($reply[2], true)['user']['email'], 'a@jaymartinsurance.co.th');
});

test('session: disabled employee gets no mail and no sign-in', function () {
    $config = auth_config(array('AUTH_MODE' => 'session'));
    $store = memory_store();
    $store->put('employees', array('id' => 'e2', 'data' => array('id' => 'e2', 'email' => 'off@jaymartinsurance.co.th', 'disabled' => true)));
    $http = fake_http(array(), $calls);
    eq(auth_call('/api/auth/send-otp', array('email' => 'off@jaymartinsurance.co.th'), $config, auth_deps($http, $store))[0], 200);
    eq(glob($config['DATA_DIR'] . '/outbox/*.html'), array());
});

test('logout clears cookie', function () {
    $config = auth_config(array('AUTH_MODE' => 'session'));
    $http = fake_http(array(), $calls);
    $reply = auth_call('/api/auth/logout', array(), $config, auth_deps($http, memory_store()), AUTH_T0_MS, array('cookie' => 'deskos_session=abc'));
    eq($reply[0], 200);
    ok(strpos($reply[1]['Set-Cookie'], 'Max-Age=0') !== false, 'cookie removed');
    $stage1 = auth_call('/api/auth/logout', array(), auth_config(), auth_deps($http));
    eq($stage1[0], 200);
});

test('auth routes 503 when settings are missing', function () {
    $http = fake_http(array(), $calls);
    $reply = auth_call('/api/auth/send-otp', array('email' => 'a@jaymartinsurance.co.th'), auth_config(array('OTP_HMAC_SECRET' => '')), auth_deps($http));
    eq($reply[0], 503);
    $prod = auth_config(array('APP_ENV' => 'production', 'MAIL_MODE' => ''));
    eq(auth_call('/api/auth/verify-otp', array('email' => 'a@jaymartinsurance.co.th', 'code' => '123456'), $prod, auth_deps($http))[0], 503, 'production without Core Email');
});

test('auth routes 503 without an early reply', function () {
    // Without fastcgi_finish_request the mail would go out before the reply, and its time would tell
    // whether the email has an account (manual S5)
    $http = fake_http(array(), $calls);
    $deps = auth_deps($http);
    $deps['early_reply'] = false;
    eq(auth_call('/api/auth/send-otp', array('email' => 'a@jaymartinsurance.co.th'), auth_config(), $deps)[0], 503);
});
