<?php
// /api/*: the web app's own API on the same address as the web (api.php sends every call here).
//   POST /api/auth/send-otp   {email}                  -> {ok:true}   (mail goes out after the reply)
//   POST /api/auth/verify-otp {email, code, remember?} -> {user}, and the session cookie
//   POST /api/auth/logout                              -> {ok:true}, and the cookie removed
//   GET  /api/me                                       -> the signed-in person and pollSeconds
//   POST /api/logout                                   -> {ok}, and the cookie removed
// Same address as the web, so no CORS: a page on another site cannot read any of it. Every POST
// must be JSON, which a form on another site cannot send. Never logs emails, codes or tokens.

/**
 * /api/auth/*: the OTP of the company manual. $req: cookie, content_type, remote_addr, xff, ua.
 * $deps: http, store (the data store), early_reply (true when the reply can be sent before 'after'
 * runs: fastcgi_finish_request). Returns array('reply' => reply array, 'after' => callable|null):
 * run 'after' once the reply is sent.
 */
function api_auth_handle($method, $path, $req, $rawBody, $config, $deps, $nowMs)
{
    $routes = array('/api/auth/send-otp', '/api/auth/verify-otp', '/api/auth/logout');
    $none = function ($reply) {
        return array('reply' => $reply, 'after' => null);
    };
    if ($method !== 'POST' || !in_array($path, $routes, true)) return $none(reply(404, array('error' => 'Not found')));
    if (!is_json_type($req['content_type'])) return $none(reply(415, array('error' => 'Content-Type must be application/json')));
    // Checked on every call too, not only at container start (S9), e.g. on a server without start.sh
    $problems = otp_problems($config);
    if ($problems) {
        log_line('auth: settings missing: ' . implode(', ', $problems));
        return $none(reply(503, array('error' => otp_message('unavailable'))));
    }
    // Without an early reply the mail would go out first, and the reply time would tell whether
    // the email has an account (S5): refuse rather than leak
    if (empty($deps['early_reply'])) {
        log_line('auth: no fastcgi_finish_request on this server');
        return $none(reply(503, array('error' => otp_message('unavailable'))));
    }
    $store = $deps['store'];

    if ($path === '/api/auth/logout') {
        session_close($store, isset($req['cookie']) ? (string) $req['cookie'] : '');
        return $none(reply(200, array('ok' => true), array('Set-Cookie' => session_cookie('', 0))));
    }

    $body = json_body($rawBody);
    $now = (int) floor($nowMs / 1000);
    $remember = isset($body['remember']) && $body['remember'] === true;
    $ctx = array(
        'config' => $config,
        'http' => $deps['http'],
        'store' => otp_store_open(rtrim((string) $config['DATA_DIR'], '/\\') . '/otp.sqlite'),
        'ip' => client_ip(isset($req['remote_addr']) ? $req['remote_addr'] : '', isset($req['xff']) ? $req['xff'] : '', $config['TRUSTED_PROXIES']),
        'ua' => isset($req['ua']) ? (string) $req['ua'] : '',
        'now' => $now,
        'account' => function ($email, $create) use ($store, $config) {
            if (session_user($store, $config, $email) === null) throw new OtpFailure(404, otp_message('noAccount'));
            return $email;
        },
        'name_of' => function ($email) use ($store, $config) {
            $user = session_user($store, $config, $email);
            return $user === null ? '' : $user['name'];
        },
        'signed_in' => function ($email, $uid) use ($store, $config, $remember, $nowMs) {
            return array('cookie' => session_open($store, $config, $email, $remember, $nowMs), 'user' => session_user($store, $config, $email));
        },
    );
    if ($path === '/api/auth/send-otp') return otp_send($body, $ctx);
    return $none(otp_check($body, $ctx));
}

/** True for an application/json content type (charset allowed). */
function is_json_type($contentType)
{
    return preg_match('#^application/json\s*(;|$)#i', trim((string) $contentType)) === 1;
}

/**
 * GET /api/me and POST /api/logout. $req: cookie (the Cookie header), content_type. $store: the data
 * store. Returns a reply array.
 */
function api_handle($method, $path, $req, $rawBody, $config, $store, $http, $nowMs)
{
    $routes = array('POST /api/logout', 'GET /api/me');
    if (!in_array($method . ' ' . $path, $routes, true)) return reply(404, array('error' => 'Not found'));
    if ($method === 'POST' && !is_json_type($req['content_type'])) {
        return reply(415, array('error' => 'Content-Type must be application/json'));
    }
    if (!isset($config['APP_SECRET']) || $config['APP_SECRET'] === '') {
        log_line('api: APP_SECRET is not set');
        return reply(500, array('error' => otp_message('unavailable')));
    }
    $cookie = isset($req['cookie']) ? (string) $req['cookie'] : '';

    if ($path === '/api/me') {
        $user = current_user(array('store' => $store, 'config' => $config, 'cookie' => $cookie, 'nowMs' => $nowMs));
        if ($user === null) return reply(401, array('error' => 'กรุณาเข้าสู่ระบบ'));
        $user['pollSeconds'] = config_int($config, 'POLL_SECONDS', 12);
        return reply(200, $user);
    }
    session_close($store, $cookie);
    return reply(200, array('ok' => true), array('Set-Cookie' => session_cookie('', 0)));
}
