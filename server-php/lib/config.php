<?php
// The settings. On a plain PHP server they are in config.php (never in git). In Docker there is no
// config.php: the same names come as environment variables from .env.prod (docker compose env_file).

function config_defaults()
{
    return array(
        'ALLOWED_ORIGINS' => '',
        'DATA_DIR' => '',
        'ANTHROPIC_API_KEY' => '',
        'CLAUDE_MODEL' => '',
        // The web Assistance page (/assist); Haiku keeps its long contexts cheap
        'ASSIST_MODEL' => '',
        'TEAMS_HMAC_SECRET' => '',
        'TEAMS_WORKFLOW_URL' => '',
        // The Teams bot asks the JMT Bot API (น้องใจ-DeskOS on ai.jmtnetwork.co.th) instead of Claude when this key is set
        'JMT_BOT_KEY' => '',
        'JMT_BOT_URL' => 'https://ai.jmtnetwork.co.th/portal/api/v1/bot/chat',
        // SQL Server (lib/db.php). DB_SERVER is host,port; DB_TRUST_CERT=0 once the server has a trusted certificate.
        // sqlite (DATA_DIR/deskos.sqlite) or sqlsrv; empty = sqlite unless DB_SERVER is set
        'DB_DRIVER' => '',
        'DB_SERVER' => '',
        'DB_NAME' => '',
        'DB_USER' => '',
        'DB_PASS' => '',
        'DB_TRUST_CERT' => '1',
        // Sign-in: the server's own session (lib/session.php). APP_SECRET: a long random secret.
        'APP_SECRET' => '',
        // Comma-separated emails that are system admins (moved here from the web's VITE_ADMIN_EMAILS)
        'ADMIN_EMAILS' => '',
        // "Remember me" keeps a sign-in this many days; how often the web asks for changes (seconds)
        'REMEMBER_DAYS' => '30',
        'POLL_SECONDS' => '12',
        // The OTP (company manual, lib/otp_core.php): our own codes sent by JMI Core Email, /api/auth/*.
        // APP_ENV=production turns off MAIL_REDIRECT and MAIL_MODE=outbox, and refuses to start without
        // the settings below.
        'APP_ENV' => '',
        'ALLOWED_EMAIL_DOMAIN' => '',
        'OTP_HMAC_SECRET' => '',
        'CORE_EMAIL_URL' => '',
        'CORE_EMAIL_TOKEN' => '',
        'CORE_EMAIL_SERVICE_NAME' => '',
        'CORE_EMAIL_TIMEOUT_SECONDS' => '10',
        'MAIL_REDIRECT' => '',
        'MAIL_MODE' => '',
        // Who may set X-Forwarded-For (comma-separated addresses or ranges). Docker: DESKOS_SUBNET (compose sets it)
        'TRUSTED_PROXIES' => '127.0.0.1',
        'OTP_LENGTH' => '6',
        'OTP_TTL_MINUTES' => '10',
        'OTP_COOLDOWN_SECONDS' => '60',
        'OTP_MAX_PER_HOUR' => '5',
        'OTP_MAX_PER_HOUR_PER_IP' => '20',
        'VERIFY_MAX_PER_HOUR_PER_IP' => '60',
        'LOGIN_MAX_ATTEMPTS' => '5',
        'LOGIN_LOCKOUT_MINUTES' => '15',
    );
}

/**
 * The settings from $file if it exists, otherwise from $env (name => value, as getenv() gives),
 * Only known setting names are taken from $env,
 * and an empty value counts as not set.
 */
function read_config($file, $env)
{
    $defaults = config_defaults();
    if (is_file($file)) {
        $config = require $file;
        if (!is_array($config)) throw new Exception('config.php must return an array');
    } else {
        $config = array();
        foreach ($defaults as $name => $unused) {
            if (isset($env[$name]) && $env[$name] !== '') $config[$name] = (string) $env[$name];
        }
        if (!$config) throw new Exception('config.php missing and no settings in the environment');
    }
    return array_merge($defaults, $config);
}
