<?php
// Sign-ins held by the server (Task 2, AUTH_MODE=session). The browser keeps a random token in an
// HttpOnly cookie; the database keeps only its SHA-256 (sessions.id), so a copy of the table signs
// no one in. Who someone is and their role come from the employees table on every request, so
// switching an account off ends its sessions at once.

define('SESSION_COOKIE', 'deskos_session');
/** Without "remember me" a sign-in lasts until the browser closes, and 8 hours at most (company OTP manual: SESSION_TTL 8h). */
define('SESSION_SHORT_MS', 8 * 3600 * 1000);

/** A whole positive number from the settings, or $default. */
function config_int($config, $key, $default)
{
    $value = isset($config[$key]) ? trim((string) $config[$key]) : '';
    return ctype_digit($value) && (int) $value > 0 ? (int) $value : $default;
}

/** The system admins' emails (ADMIN_EMAILS, comma-separated), lower case. */
function admin_emails($config)
{
    $out = array();
    foreach (explode(',', isset($config['ADMIN_EMAILS']) ? (string) $config['ADMIN_EMAILS'] : '') as $email) {
        $email = strtolower(trim($email));
        if ($email !== '') $out[] = $email;
    }
    return $out;
}

/**
 * The signed-in person for $email, or null when they may not sign in: an employee whose account is
 * on, or an admin email (who may sign in before anyone is in the directory, to set it up).
 * Returns array('email', 'name', 'employeeId', 'role', 'departmentId', 'isAdmin').
 */
function session_user($store, $config, $email)
{
    $email = strtolower(trim((string) $email));
    $rows = $store->find('employees', 'email', $email);
    $employee = $rows ? $rows[0] : null;
    $data = $employee !== null && is_array($employee['data']) ? $employee['data'] : array();
    $listedAdmin = in_array($email, admin_emails($config), true);
    if ($employee !== null && !empty($data['disabled'])) return null;
    if ($employee === null && !$listedAdmin) return null;
    $role = isset($data['role']) && is_string($data['role']) && $data['role'] !== '' ? $data['role'] : ($listedAdmin ? 'system_admin' : 'employee');
    return array(
        'email' => $email,
        'name' => isset($data['name']) && is_string($data['name']) ? $data['name'] : '',
        'employeeId' => $employee !== null ? $employee['id'] : null,
        'role' => $role,
        'departmentId' => isset($data['departmentId']) && is_string($data['departmentId']) ? $data['departmentId'] : null,
        'isAdmin' => $listedAdmin || $role === 'system_admin',
    );
}

/** The Set-Cookie value; $maxAge null = until the browser closes, 0 = remove it. */
function session_cookie($token, $maxAge)
{
    return SESSION_COOKIE . '=' . $token . '; Path=/; HttpOnly; Secure; SameSite=Lax' . ($maxAge === null ? '' : '; Max-Age=' . (int) $maxAge);
}

/** The value of cookie $name in a Cookie header, or ''. */
function cookie_value($header, $name)
{
    foreach (explode(';', (string) $header) as $pair) {
        $pos = strpos($pair, '=');
        if ($pos !== false && trim(substr($pair, 0, $pos)) === $name) return trim(substr($pair, $pos + 1));
    }
    return '';
}

/** Opens a session for $email. Returns the Set-Cookie value (the token is only in there). */
function session_open($store, $config, $email, $remember, $nowMs)
{
    $token = b64url(random_bytes(32));
    $days = config_int($config, 'REMEMBER_DAYS', 30);
    $life = $remember ? $days * 86400 * 1000 : SESSION_SHORT_MS;
    $store->session_put(array(
        'id' => hash('sha256', $token),
        'email' => strtolower(trim((string) $email)),
        'created_at' => (int) $nowMs,
        'expires_at' => (int) ($nowMs + $life),
        'last_seen_at' => (int) $nowMs,
    ));
    return session_cookie($token, $remember ? $days * 86400 : null);
}

/**
 * The signed-in person (session_user's array) or null. $ctx: store, config, cookie (the request's
 * Cookie header), nowMs. An expired session, or one whose account was switched off, is deleted.
 */
function current_user($ctx)
{
    $token = cookie_value($ctx['cookie'], SESSION_COOKIE);
    if ($token === '') return null;
    $store = $ctx['store'];
    $id = hash('sha256', $token);
    $session = $store->session_get($id);
    if ($session === null) return null;
    if ($session['expires_at'] <= $ctx['nowMs']) {
        $store->session_delete($id);
        return null;
    }
    $user = session_user($store, $ctx['config'], $session['email']);
    if ($user === null) $store->session_delete_email($session['email']);
    return $user;
}

/** Ends the session in this Cookie header, if any. */
function session_close($store, $cookieHeader)
{
    $token = cookie_value($cookieHeader, SESSION_COOKIE);
    if ($token !== '') $store->session_delete(hash('sha256', $token));
}
