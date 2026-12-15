<?php
// Loads config.php (on the server only, never in git) and the library. Every endpoint starts here.

ini_set('display_errors', '0');
date_default_timezone_set('Asia/Bangkok');

$root = dirname(__DIR__);
foreach (array('http', 'otp', 'proof', 'limit', 'google', 'otp_routes', 'knowledge', 'teams', 'gemini', 'claude', 'bot_texts', 'bot') as $name) {
    require_once __DIR__ . '/' . $name . '.php';
}

/**
 * The settings, with SERVICE_ACCOUNT_JSON read from the key file. A missing setting is a
 * server error the caller turns into "unavailable", never a PHP notice in the reply.
 */
function load_config()
{
    $file = dirname(__DIR__) . '/config.php';
    if (!is_file($file)) throw new Exception('config.php missing');
    $config = require $file;
    if (!is_array($config)) throw new Exception('config.php must return an array');
    $defaults = array(
        'OTP_API_URL' => '',
        'ALLOWED_ORIGINS' => '',
        'SERVICE_ACCOUNT_FILE' => '',
        'DATA_DIR' => '',
        'FIREBASE_API_KEY' => '',
        'BOT_EMAIL' => '',
        'AI_PROVIDER' => 'gemini',
        'GEMINI_API_KEY' => '',
        'GEMINI_MODEL' => '',
        'ANTHROPIC_API_KEY' => '',
        'CLAUDE_MODEL' => '',
        'TEAMS_HMAC_SECRET' => '',
        'TEAMS_WORKFLOW_URL' => '',
    );
    $config = array_merge($defaults, $config);
    $key = $config['SERVICE_ACCOUNT_FILE'] !== '' ? @file_get_contents($config['SERVICE_ACCOUNT_FILE']) : false;
    $config['SERVICE_ACCOUNT_JSON'] = $key === false ? '' : $key;
    return $config;
}

/** The request body as sent. */
function raw_body()
{
    $raw = file_get_contents('php://input');
    return $raw === false ? '' : $raw;
}

function request_header($name)
{
    $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
    return isset($_SERVER[$key]) ? $_SERVER[$key] : null;
}

/** Runs one OTP endpoint. */
function serve_otp($path)
{
    try {
        $config = load_config();
    } catch (Exception $e) {
        log_line('otp config: ' . $e->getMessage());
        send_reply(reply(502, array('error' => otp_message('unavailable'))));
        return;
    }
    send_reply(otp_handle($path, $_SERVER['REQUEST_METHOD'], request_header('Origin'), raw_body(), $config, curl_http(), now_ms()));
}
