<?php
// POST /teams: the Teams outgoing webhook (web.config sends it here).
//
// Teams waits at most 5 seconds. When a Workflow URL is set, the short "รับคำถามแล้ว" reply is sent
// and the connection closed first; then this script keeps running to ask the AI and post the
// answer card. That needs IIS to pass the reply on at once (responseBufferLimit="0" in web.config)
// and to let the script run about 55 seconds (FastCGI activityTimeout).

require_once __DIR__ . '/lib/bootstrap.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    send_reply(text_reply(404, 'Not found'));
    exit;
}

try {
    $config = load_config();
} catch (Exception $e) {
    log_line('teams config: ' . $e->getMessage());
    send_reply(text_reply(500, 'Server not configured'));
    exit;
}

$clock = function () {
    return microtime(true);
};
$result = bot_handle(raw_body(), request_header('Authorization'), $config, curl_http(), time(), $clock);

if ($result['later'] === null) {
    send_reply($result['reply']);
    exit;
}

// Send the reply whole and tell the client we are done, then keep working
ignore_user_abort(true);
set_time_limit(55);
while (ob_get_level() > 0) ob_end_clean();
$reply = $result['reply'];
$reply[1]['Content-Length'] = (string) strlen($reply[2]);
$reply[1]['Connection'] = 'close';
send_reply($reply);
flush();
if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();

call_user_func($result['later']);
