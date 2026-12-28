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

// The OTP (company manual) at /api/auth/*
if (is_string($path) && strpos($path, '/api/auth/') === 0) {
    try {
        $out = api_auth_handle($method, $path, array(
            'cookie' => (string) request_header('Cookie'),
            'content_type' => isset($_SERVER['CONTENT_TYPE']) ? $_SERVER['CONTENT_TYPE'] : '',
            'remote_addr' => isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : '',
            'xff' => (string) request_header('X-Forwarded-For'),
            'ua' => (string) request_header('User-Agent'),
        ), raw_body(), $config, array('http' => curl_http(), 'store' => data_store($config), 'early_reply' => function_exists('fastcgi_finish_request')), now_ms());
    } catch (Throwable $e) {
        // The class only: messages can quote input
        log_line('auth failed: ' . get_class($e));
        send_reply(reply(502, array('error' => otp_message('unavailable'))));
        exit;
    }
    send_reply($out['reply']);
    if ($out['after'] !== null) {
        // The reply is out before the account lookup and the mail, so it takes the same time for any email
        if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
        try {
            call_user_func($out['after']);
        } catch (Throwable $e) {
            log_line('auth after reply failed: ' . get_class($e));
        }
    }
    exit;
}

try {
    $store = data_store($config);
} catch (Exception $e) {
    log_line('api database: ' . substr($e->getMessage(), 0, 120));
    send_reply(reply(503, array('error' => 'ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง')));
    exit;
}
$req = array(
    'cookie' => (string) request_header('Cookie'),
    'content_type' => isset($_SERVER['CONTENT_TYPE']) ? $_SERVER['CONTENT_TYPE'] : '',
);
// Attachments (Task 3): POST /api/files, GET/DELETE /api/files/{id}
if (is_string($path) && ($path === '/api/files' || strpos($path, '/api/files/') === 0)) {
    try {
        send_reply(files_handle($method, $path, array(
            'file' => isset($_FILES['file']) ? $_FILES['file'] : null,
            'fields' => $_POST,
        ), array(
            'store' => $store, 'config' => $config, 'cookie' => $req['cookie'], 'nowMs' => now_ms(),
            'files_dir' => rtrim((string) $config['DATA_DIR'], '/\\') . '/files',
            'csrf' => request_header('X-DeskOS') !== null,
            'move' => 'move_uploaded_file',
        )));
    } catch (Throwable $e) {
        log_line('files failed: ' . get_class($e));
        send_reply(reply(503, array('error' => 'ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง')));
    }
    exit;
}

// The vendor register: is this vendor already there? POST /api/vendors/check
if (is_string($path) && strpos($path, '/api/vendors/') === 0) {
    try {
        send_reply(vendors_handle($method, $path, raw_body(), array(
            'store' => $store, 'config' => $config, 'cookie' => $req['cookie'], 'content_type' => $req['content_type'], 'nowMs' => now_ms(),
        )));
    } catch (Throwable $e) {
        log_line('vendors failed: ' . get_class($e));
        send_reply(reply(503, array('error' => 'ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง')));
    }
    exit;
}

// What happens to a request: POST /api/requests/{id}/actions, GET /api/requests/{id}/history, GET /api/dashboard
if (is_string($path) && (strpos($path, '/api/requests/') === 0 || $path === '/api/dashboard')) {
    try {
        send_reply(requests_handle($method, $path, $_GET, raw_body(), array(
            'store' => $store, 'config' => $config, 'cookie' => $req['cookie'], 'content_type' => $req['content_type'], 'nowMs' => now_ms(),
        )));
    } catch (Throwable $e) {
        log_line('requests failed: ' . get_class($e));
        send_reply(reply(503, array('error' => 'ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง')));
    }
    exit;
}

// The data itself (Task 3): GET /api/data/changes, PUT/DELETE /api/data/{collection}/{id}, POST /api/data/seed
if (is_string($path) && strpos($path, '/api/data/') === 0) {
    try {
        send_reply(data_handle($method, $path, $_GET, raw_body(), array(
            'store' => $store, 'config' => $config, 'cookie' => $req['cookie'], 'content_type' => $req['content_type'], 'nowMs' => now_ms(),
        )));
    } catch (Throwable $e) {
        log_line('data failed: ' . get_class($e));
        send_reply(reply(503, array('error' => 'ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง')));
    }
    exit;
}
send_reply(api_handle($method, is_string($path) ? $path : '/', $req, raw_body(), $config, $store, curl_http(), now_ms()));
