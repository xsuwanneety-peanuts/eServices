<?php
// The settings. On a plain PHP server they are in config.php (never in git). In Docker there is no
// config.php: the same names come as environment variables from .env.prod (docker compose env_file).

function config_defaults()
{
    return array(
        'OTP_API_URL' => '',
        'ALLOWED_ORIGINS' => '',
        'SERVICE_ACCOUNT_FILE' => '',
        'DATA_DIR' => '',
        'FIREBASE_API_KEY' => '',
        'BOT_EMAIL' => '',
        'ANTHROPIC_API_KEY' => '',
        'CLAUDE_MODEL' => '',
        // The web Assistance page (/assist); Haiku keeps its long contexts cheap
        'ASSIST_MODEL' => '',
        'TEAMS_HMAC_SECRET' => '',
        'TEAMS_WORKFLOW_URL' => '',
        // SQL Server (lib/db.php). DB_SERVER is host,port; DB_TRUST_CERT=0 once the server has a trusted certificate.
        'DB_SERVER' => '',
        'DB_NAME' => '',
        'DB_USER' => '',
        'DB_PASS' => '',
        'DB_TRUST_CERT' => '1',
        // Sign-in (Task 2). AUTH_MODE: 'firebase' (stage 1, the web signs in to Firebase) or 'session'
        // (the server's own session, POST /api/otp/*). APP_SECRET signs the OTP proofs in session mode.
        'AUTH_MODE' => 'firebase',
        'APP_SECRET' => '',
        // Comma-separated emails that are system admins (moved here from the web's VITE_ADMIN_EMAILS)
        'ADMIN_EMAILS' => '',
        // "Remember me" keeps a sign-in this many days; how often the web asks for changes (seconds)
        'REMEMBER_DAYS' => '30',
        'POLL_SECONDS' => '12',
    );
}

/**
 * The settings from $file if it exists, otherwise from $env (name => value, as getenv() gives),
 * with SERVICE_ACCOUNT_JSON read from the key file. Only known setting names are taken from $env,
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
    $config = array_merge($defaults, $config);
    $key = $config['SERVICE_ACCOUNT_FILE'] !== '' ? @file_get_contents($config['SERVICE_ACCOUNT_FILE']) : false;
    $config['SERVICE_ACCOUNT_JSON'] = $key === false ? '' : $key;
    return $config;
}
