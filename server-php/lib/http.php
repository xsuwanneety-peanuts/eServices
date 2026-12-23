<?php
// Requests and replies. PHP 5.6 syntax only (see README).
//
// Every handler returns a reply array: array(status, headers, body). bootstrap.php sends it.
// Outgoing calls go through an $http callable so tests can stand in for the network:
//   $http($method, $url, $headers, $body, $timeoutSec) -> array('status' => int, 'body' => string)
// and it throws an Exception when the other side cannot be reached.

/** A JSON reply. */
function reply($status, $body, $headers = array())
{
    $headers['Content-Type'] = 'application/json; charset=utf-8';
    return array($status, $headers, json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
}

/** A plain-text reply. */
function text_reply($status, $text, $headers = array())
{
    $headers['Content-Type'] = 'text/plain; charset=utf-8';
    return array($status, $headers, $text);
}

/** The request body as an array; anything that is not a JSON object counts as empty. */
function json_body($raw)
{
    $data = json_decode((string) $raw, true);
    if (!is_array($data)) return array();
    // A JSON list ([1, 2]) decodes to an array too, but it is not an object
    if (!empty($data) && array_keys($data) === range(0, count($data) - 1)) return array();
    return $data;
}

function running_on_windows()
{
    return strtoupper(substr(PHP_OS, 0, 3)) === 'WIN';
}

/** The real network, with cURL. */
function curl_http()
{
    return function ($method, $url, $headers, $body, $timeoutSec) {
        $ch = curl_init();
        $lines = array();
        foreach ($headers as $name => $value) $lines[] = $name . ': ' . $value;
        curl_setopt_array($ch, array(
            CURLOPT_URL => $url,
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => $lines,
            // Milliseconds: the bot works with budgets such as 4.5 seconds
            CURLOPT_NOSIGNAL => 1,
            CURLOPT_CONNECTTIMEOUT_MS => (int) (min(10, $timeoutSec) * 1000),
            CURLOPT_TIMEOUT_MS => max(1, (int) ($timeoutSec * 1000)),
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_USERAGENT => 'DeskOS-Server/1.0',
        ));
        // PHP on Windows ships no list of trusted certificates. Without curl.cainfo in php.ini,
        // use the Windows certificate store (PHP 7.4+ with curl 7.71+; older PHP needs curl.cainfo).
        if ((string) ini_get('curl.cainfo') === '' && defined('CURLSSLOPT_NATIVE_CA') && running_on_windows()) {
            curl_setopt($ch, CURLOPT_SSL_OPTIONS, CURLSSLOPT_NATIVE_CA);
        }
        if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
        $out = curl_exec($ch);
        $errno = curl_errno($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        // The error number only: messages can quote the URL, which may hold a secret
        if ($out === false || $errno !== 0) throw new Exception('network error ' . $errno);
        return array('status' => $status, 'body' => (string) $out);
    };
}

/** Sends a reply array to the client. */
function send_reply($reply)
{
    http_response_code($reply[0]);
    foreach ($reply[1] as $name => $value) header($name . ': ' . $value);
    echo $reply[2];
}

/** A short line in the server's error log; never pass emails, codes, tokens or secrets. */
function log_line($text)
{
    // Tests collect the lines to check that nothing private is logged
    if (isset($GLOBALS['log_sink']) && is_array($GLOBALS['log_sink'])) {
        $GLOBALS['log_sink'][] = $text;
        return;
    }
    error_log('[deskos] ' . $text);
}

/** Thrown when the whole time budget for an answer is used up. */
class BudgetSpent extends Exception
{
}

/** URL-safe base64 without padding (session tokens). */
function b64url($bytes)
{
    return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
}

/** Milliseconds since 1970, as a float. */
function now_ms()
{
    return floor(microtime(true) * 1000);
}
