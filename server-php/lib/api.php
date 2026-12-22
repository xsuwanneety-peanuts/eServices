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

/**
 * /api/auth/*: the new OTP (company manual), when OTP_FLOW=core, in both sign-in modes.
 *   POST /api/auth/send-otp   {email}                  -> {ok:true}   (mail goes out after the reply)
 *   POST /api/auth/verify-otp {email, code, remember?} -> stage 1 {ok, token}; session {user} + cookie
 *   POST /api/auth/logout                              -> {ok:true} (session: the cookie removed)
 * $req: cookie, content_type, remote_addr, xff, ua. $deps: http, store (db store, session mode only),
 * early_reply (true when the reply can be sent before 'after' runs: fastcgi_finish_request).
 * Returns array('reply' => reply array, 'after' => callable|null): run 'after' once the reply is sent.
 */
function api_auth_handle($method, $path, $req, $rawBody, $config, $deps, $nowMs)
{
    $routes = array('/api/auth/send-otp', '/api/auth/verify-otp', '/api/auth/logout');
    $none = function ($reply) {
        return array('reply' => $reply, 'after' => null);
    };
    if (!isset($config['OTP_FLOW']) || $config['OTP_FLOW'] !== 'core' || $method !== 'POST' || !in_array($path, $routes, true)) {
        return $none(reply(404, array('error' => 'Not found')));
    }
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
    $session = isset($config['AUTH_MODE']) && $config['AUTH_MODE'] === 'session';
    $store = isset($deps['store']) ? $deps['store'] : null;

    if ($path === '/api/auth/logout') {
        if (!$session) return $none(reply(200, array('ok' => true)));
        session_close($store, isset($req['cookie']) ? (string) $req['cookie'] : '');
        return $none(reply(200, array('ok' => true), array('Set-Cookie' => session_cookie('', 0))));
    }

    $body = json_body($rawBody);
    $now = (int) floor($nowMs / 1000);
    $ctx = array(
        'config' => $config,
        'http' => $deps['http'],
        'store' => otp_store_open(rtrim((string) $config['DATA_DIR'], '/\\') . '/otp.sqlite'),
        'ip' => client_ip(isset($req['remote_addr']) ? $req['remote_addr'] : '', isset($req['xff']) ? $req['xff'] : '', $config['TRUSTED_PROXIES']),
        'ua' => isset($req['ua']) ? (string) $req['ua'] : '',
        'now' => $now,
    );
    if ($session) {
        $remember = isset($body['remember']) && $body['remember'] === true;
        $ctx['account'] = function ($email, $create) use ($store, $config) {
            if (session_user($store, $config, $email) === null) throw new OtpFailure(404, otp_message('noAccount'));
            return $email;
        };
        $ctx['name_of'] = function ($email) use ($store, $config) {
            $user = session_user($store, $config, $email);
            return $user === null ? '' : $user['name'];
        };
        $ctx['signed_in'] = function ($email, $uid) use ($store, $config, $remember, $nowMs) {
            return array('cookie' => session_open($store, $config, $email, $remember, $nowMs), 'user' => session_user($store, $config, $email));
        };
    } else {
        // Stage 1: the Firebase account, and a right code gets a Firebase custom token
        $fb = array(
            'config' => $config,
            'http' => $deps['http'],
            'sa' => parse_service_account($config['SERVICE_ACCOUNT_JSON']),
            'dir' => $config['DATA_DIR'],
            'now' => $now,
            'nowMs' => $nowMs,
        );
        $ctx['account'] = function ($email, $create) use ($fb) {
            return active_account($fb, $email, $create);
        };
        $ctx['name_of'] = function ($email) use ($fb) {
            $employee = find_employee($fb['sa'], $email, $fb['http'], $fb['dir'], $fb['now']);
            return $employee === null ? '' : $employee['name'];
        };
        $ctx['signed_in'] = function ($email, $uid) use ($fb) {
            return array('token' => create_custom_token($fb['sa'], $uid, $fb['now']));
        };
    }
    if ($path === '/api/auth/send-otp') return otp_send($body, $ctx);
    return $none(otp_check($body, $ctx));
}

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
