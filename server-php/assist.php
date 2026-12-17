<?php
// POST /assist: the web Assistance page (lib/assist.php). nginx (Docker) or web.config (IIS) sends it here.

require_once __DIR__ . '/lib/bootstrap.php';

try {
    $config = load_config();
} catch (Exception $e) {
    log_line('assist config: ' . $e->getMessage());
    send_reply(text_reply(500, 'Server not configured'));
    exit;
}
$clock = function () {
    return microtime(true);
};
send_reply(assist_handle($_SERVER['REQUEST_METHOD'], request_header('Origin'), request_header('Authorization'), raw_body(),
    $config, curl_http(), time(), $clock));
