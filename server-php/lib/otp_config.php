<?php
// Settings of the new OTP (company manual "Login ด้วย OTP ทางอีเมล"), the client's address and the
// check that stops a production server from starting without them (manual S9).

/** The numeric settings and their defaults (manual section 8). */
function otp_numeric_defaults()
{
    return array(
        'OTP_LENGTH' => 6,
        'OTP_TTL_MINUTES' => 10,
        'OTP_COOLDOWN_SECONDS' => 60,
        'OTP_MAX_PER_HOUR' => 5,
        'OTP_MAX_PER_HOUR_PER_IP' => 20,
        'VERIFY_MAX_PER_HOUR_PER_IP' => 60,
        'LOGIN_MAX_ATTEMPTS' => 5,
        'LOGIN_LOCKOUT_MINUTES' => 15,
        'CORE_EMAIL_TIMEOUT_SECONDS' => 10,
    );
}

/** One numeric setting; a missing, empty or non-positive value gives the default. */
function otp_setting($config, $name)
{
    $defaults = otp_numeric_defaults();
    if (!isset($defaults[$name])) throw new Exception('unknown OTP setting ' . $name);
    $raw = isset($config[$name]) ? trim((string) $config[$name]) : '';
    return ctype_digit($raw) && (int) $raw > 0 ? (int) $raw : $defaults[$name];
}

/**
 * True unless APP_ENV names a test server (development, uat, test). An empty or mistyped value
 * counts as production, so the production rules (S8, S9) never depend on remembering to set it.
 */
function is_production($config)
{
    $env = isset($config['APP_ENV']) ? (string) $config['APP_ENV'] : '';
    return !in_array($env, array('development', 'uat', 'test'), true);
}

/** True when $ip is in $cidr (a.b.c.d/n, or one exact address). */
function ip_in_range($ip, $cidr)
{
    $cidr = trim($cidr);
    if ($cidr === '') return false;
    if (strpos($cidr, '/') === false) return $ip === $cidr;
    list($net, $bits) = explode('/', $cidr, 2);
    $ipLong = ip2long($ip);
    $netLong = ip2long($net);
    $bits = (int) $bits;
    if ($ipLong === false || $netLong === false || $bits < 0 || $bits > 32) return false;
    $mask = $bits === 0 ? 0 : (~0 << (32 - $bits)) & 0xFFFFFFFF;
    return ($ipLong & $mask) === ($netLong & $mask);
}

/**
 * The client's address. Only a request from a trusted proxy ($trusted: comma-separated addresses
 * or ranges; in Docker the container's own network, DESKOS_SUBNET) may say who the client is:
 * the server's nginx appends the address it saw to X-Forwarded-For and the container's nginx adds
 * nothing, so the last entry is the client and anything before it came from the client (S6).
 * From anyone else X-Forwarded-For is ignored and the connection's address is used.
 */
function client_ip($remoteAddr, $xff, $trusted)
{
    $remoteAddr = (string) $remoteAddr;
    $fromProxy = false;
    foreach (explode(',', (string) $trusted) as $range) {
        if (ip_in_range($remoteAddr, $range)) $fromProxy = true;
    }
    if (!$fromProxy) return $remoteAddr;
    $parts = array_values(array_filter(array_map('trim', explode(',', (string) $xff)), 'strlen'));
    return $parts ? $parts[count($parts) - 1] : $remoteAddr;
}

/** Names of the settings that stop the new OTP from working (empty when fine). Never values. */
function otp_problems($config)
{
    if (!isset($config['OTP_FLOW']) || $config['OTP_FLOW'] !== 'core') return array();
    $value = function ($name) use ($config) {
        return isset($config[$name]) ? trim((string) $config[$name]) : '';
    };
    $problems = array();
    if ($value('ALLOWED_EMAIL_DOMAIN') === '') $problems[] = 'ALLOWED_EMAIL_DOMAIN';
    if (strlen($value('OTP_HMAC_SECRET')) < 32) $problems[] = 'OTP_HMAC_SECRET';
    if (is_production($config)) {
        foreach (array('CORE_EMAIL_URL', 'CORE_EMAIL_TOKEN', 'CORE_EMAIL_SERVICE_NAME') as $name) {
            // The token travels in the request body: never over plain http (S10)
            $bad = $value($name) === '' || ($name === 'CORE_EMAIL_URL' && stripos($value($name), 'https://') !== 0);
            if ($bad) $problems[] = $name;
        }
    }
    return $problems;
}
