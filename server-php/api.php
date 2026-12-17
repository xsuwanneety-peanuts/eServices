<?php
// /api/*: every call of the web app's own API (lib/api.php). nginx (Docker) or web.config (IIS) sends it here.

require_once __DIR__ . '/lib/bootstrap.php';

try {
    $config = load_config();
} catch (Exception $e) {
    log_line('api config: ' . $e->getMessage());
    send_reply(text_reply(500, 'Server not configured'));
    exit;
}
$path = parse_url(isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '/', PHP_URL_PATH);
$method = $_SERVER['REQUEST_METHOD'];
if (!isset($config['AUTH_MODE']) || $config['AUTH_MODE'] !== 'session') {
    // Stage 1: nothing here yet, and no database to open
    send_reply(reply(404, array('error' => 'Not found')));
    exit;
}
try {
    $store = db_store($config);
} catch (Exception $e) {
    log_line('api database: ' . substr($e->getMessage(), 0, 120));
    send_reply(reply(503, array('error' => 'ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง')));
    exit;
}
$req = array(
    'cookie' => (string) request_header('Cookie'),
    'content_type' => isset($_SERVER['CONTENT_TYPE']) ? $_SERVER['CONTENT_TYPE'] : '',
);
send_reply(api_handle($method, is_string($path) ? $path : '/', $req, raw_body(), $config, $store, curl_http(), now_ms()));
