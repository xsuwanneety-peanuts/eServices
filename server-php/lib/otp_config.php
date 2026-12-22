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

function is_production($config)
{
    return isset($config['APP_ENV']) && $config['APP_ENV'] === 'production';
}

/**
 * The client's address. Every request reaches PHP through the server's nginx, which appends the
 * address it saw to X-Forwarded-For, and the container's nginx, which adds nothing: so the last
 * entry is the client, and anything before it was sent by the client and is not trusted (S6).
 */
function client_ip($remoteAddr, $xff)
{
    $parts = array_values(array_filter(array_map('trim', explode(',', (string) $xff)), 'strlen'));
    return $parts ? $parts[count($parts) - 1] : (string) $remoteAddr;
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
            if ($value($name) === '') $problems[] = $name;
        }
    }
    return $problems;
}
