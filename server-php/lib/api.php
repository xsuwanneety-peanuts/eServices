<?php
// /api/*: the web app's own API on the same address as the web (api.php sends every call here).
// Only with AUTH_MODE=session; until then (stage 1) everything here is 404 and the web keeps
// signing in through /otp/* and Firebase.
//   POST /api/otp/request {email}                       -> {ref, proof}
//   POST /api/otp/verify  {email, otp, ref, proof, remember} -> {user}, and the session cookie
//   POST /api/logout                                    -> {ok}, and the cookie removed
//   GET  /api/me                                        -> the signed-in person and pollSeconds
// Same address as the web, so no CORS: a page on another site cannot read any of it. Every POST
// must be JSON, which a form on another site cannot send. Never logs emails, codes or tokens.

/** True for an application/json content type (charset allowed). */
function is_json_type($contentType)
{
    return preg_match('#^application/json\s*(;|$)#i', trim((string) $contentType)) === 1;
}

/**
 * Handles one /api call. $req: cookie (the Cookie header), content_type. $store: db_store() or
 * memory_store(). Returns a reply array.
 */
function api_handle($method, $path, $req, $rawBody, $config, $store, $http, $nowMs)
{
    $routes = array('POST /api/otp/request', 'POST /api/otp/verify', 'POST /api/logout', 'GET /api/me');
    if (!isset($config['AUTH_MODE']) || $config['AUTH_MODE'] !== 'session' || !in_array($method . ' ' . $path, $routes, true)) {
        return reply(404, array('error' => 'Not found'));
    }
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
    if ($path === '/api/logout') {
        session_close($store, $cookie);
        return reply(200, array('ok' => true), array('Set-Cookie' => session_cookie('', 0)));
    }

    // Sign-in: the same OTP steps as stage 1, with the employees table and a session instead of Firebase
    $body = json_body($rawBody);
    $remember = isset($body['remember']) && $body['remember'] === true;
    $ctx = array(
        'config' => $config,
        'http' => $http,
        'dir' => $config['DATA_DIR'],
        'now' => (int) floor($nowMs / 1000),
        'nowMs' => $nowMs,
        'secret' => $config['APP_SECRET'],
        'account' => function ($email, $create) use ($store, $config) {
            if (session_user($store, $config, $email) === null) throw new OtpFailure(404, otp_message('noAccount'));
            return $email;
        },
        'signed_in' => function ($email, $unused) use ($store, $config, $remember, $nowMs) {
            return array(
                'cookie' => session_open($store, $config, $email, $remember, $nowMs),
                'user' => session_user($store, $config, $email),
            );
        },
    );
    try {
        if ($path === '/api/otp/request') return reply(200, otp_request($body, $ctx));
        $result = otp_verify($body, $ctx);
        return reply(200, array('user' => $result['user']), array('Set-Cookie' => $result['cookie']));
    } catch (OtpFailure $e) {
        return reply($e->status, array('error' => $e->getMessage()));
    } catch (Exception $e) {
        log_line('api sign-in failed: ' . get_class($e));
        return reply(502, array('error' => otp_message('unavailable')));
    }
}
