<?php
// Loads config.php (on the server only, never in git) and the library. Every endpoint starts here.

ini_set('display_errors', '0');
date_default_timezone_set('Asia/Bangkok');

$root = dirname(__DIR__);
foreach (array('config', 'http', 'otp', 'proof', 'limit', 'google', 'otp_routes', 'knowledge', 'teams', 'claude', 'bot_texts', 'bot', 'db', 'assist', 'session', 'otp_config', 'otp_store', 'core_email', 'otp_core', 'data_rules', 'data_api', 'files_api', 'firestore_import', 'api') as $name) {
    require_once __DIR__ . '/' . $name . '.php';
}

/**
 * The settings (config.php, or environment variables in Docker; see lib/config.php). A missing
 * setting is a server error the caller turns into "unavailable", never a PHP notice in the reply.
 */
function load_config()
{
    // getenv() with no name needs PHP 7.1; PHP-FPM passes the container's variables only with clear_env = no
    $env = version_compare(PHP_VERSION, '7.1.0', '>=') ? getenv() : $_ENV;
    return read_config(dirname(__DIR__) . '/config.php', is_array($env) ? $env : array());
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
