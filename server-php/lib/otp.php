<?php
// Input checks, Backoffice OTP API replies and CORS (same rules as otp-worker/src/otp.ts). No network.

/** Thai messages shown on the login page as they are. */
function otp_messages()
{
    return array(
        'badEmail' => 'กรุณาระบุอีเมลให้ถูกต้อง',
        'noAccount' => 'ไม่พบอีเมลนี้ในระบบ กรุณาติดต่อผู้ดูแลระบบ',
        'badOtp' => 'กรุณาระบุรหัส OTP 6 หลัก',
        'wrongOtp' => 'รหัส OTP ไม่ถูกต้องหรือหมดอายุ',
        'unavailable' => 'ระบบส่งรหัส OTP ขัดข้อง กรุณาลองใหม่อีกครั้ง',
        'tooMany' => 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่',
    );
}

function otp_message($key)
{
    $all = otp_messages();
    return $all[$key];
}

/** The email trimmed and lower-cased, or null when it is not an email. */
function normalize_email($raw)
{
    if (!is_string($raw)) return null;
    $email = strtolower(trim($raw));
    return preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/', $email) ? $email : null;
}

/** Exactly six digits. */
function is_otp($raw)
{
    return is_string($raw) && preg_match('/^\d{6}$/', $raw) === 1;
}

function backoffice_json($body)
{
    $data = json_decode((string) $body, true);
    return is_array($data) ? $data : null;
}

function backoffice_message($data, $fallback)
{
    return isset($data['message']) && is_string($data['message']) && trim($data['message']) !== ''
        ? $data['message']
        : $fallback;
}

/** Reply to "send me a code": ok only with status 200 and a ref. */
function parse_request_reply($body)
{
    $data = backoffice_json($body);
    if ($data === null) return array('ok' => false, 'message' => otp_message('unavailable'));
    $ref = isset($data['data']['ref']) ? $data['data']['ref'] : null;
    $status = isset($data['status']) && is_numeric($data['status']) ? (int) $data['status'] : 0;
    if ($status === 200 && is_string($ref) && $ref !== '') return array('ok' => true, 'ref' => $ref);
    return array('ok' => false, 'message' => backoffice_message($data, otp_message('unavailable')));
}

/** Reply to "check this code": ok only with status 200 and message "success". */
function parse_verify_reply($body)
{
    $data = backoffice_json($body);
    if ($data === null) return array('ok' => false, 'message' => otp_message('unavailable'));
    $status = isset($data['status']) && is_numeric($data['status']) ? (int) $data['status'] : 0;
    if ($status === 200 && isset($data['message']) && $data['message'] === 'success') return array('ok' => true);
    return array('ok' => false, 'message' => backoffice_message($data, otp_message('wrongOtp')));
}

/** CORS headers for a listed origin; nothing for any other. */
function cors_headers($origin, $allowed, $allowHeaders = 'content-type')
{
    $list = array_values(array_filter(array_map('trim', explode(',', (string) $allowed)), 'strlen'));
    if (!is_string($origin) || $origin === '' || !in_array($origin, $list, true)) return array();
    return array(
        'Access-Control-Allow-Origin' => $origin,
        'Access-Control-Allow-Methods' => 'POST, OPTIONS',
        'Access-Control-Allow-Headers' => $allowHeaders,
        'Access-Control-Max-Age' => '86400',
        'Vary' => 'Origin',
    );
}
