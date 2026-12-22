<?php
// Sends a sign-in code through JMI Core Email Service (company manual section 6). The service
// answers HTTP 200 even when it failed: only a 2xx with JSON whose (first) "status" is 200 counts.
// No retry: the person asks for a new code. The reason returned never holds the code or the token.

/** Subject (and Core Email's description) of the sign-in mail, in the same style as LeaveOS's. */
define('OTP_MAIL_SUBJECT', '[DeskOS] รหัส OTP เข้าสู่ระบบ');

/**
 * The email body, laid out like LeaveOS's OTP mail: title, greeting with the person's name (left
 * out when unknown), the code large and red, how long it lasts, and a no-reply footer. The code's
 * digits are spaced with CSS only, so copying it gives the 6 digits. Every value is escaped (manual 6).
 */
function otp_mail_html($code, $ttlMinutes, $name = '')
{
    $e = function ($text) {
        return htmlspecialchars((string) $text, ENT_QUOTES, 'UTF-8');
    };
    $name = trim((string) $name);
    $lead = ($name !== '' ? 'สวัสดี ' . $e($name) . ' — ' : '') . 'รหัส OTP สำหรับเข้าสู่ระบบ DeskOS ของคุณคือ:';
    return '<div style="font-family:Tahoma,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1f2937">'
        . '<h2 style="margin:0 0 16px;color:#b91c1c;font-size:22px">รหัส OTP เข้าสู่ระบบ</h2>'
        . '<p style="margin:0 0 20px;font-size:14px">' . $lead . '</p>'
        . '<div class="otp-code" style="margin:0 0 20px;font-size:34px;font-weight:bold;letter-spacing:10px;color:#b91c1c">'
        . $e($code) . '</div>'
        . '<p style="margin:0 0 8px;font-size:13px">รหัสนี้ใช้ได้ภายใน <b>' . (int) $ttlMinutes . ' นาที</b> และใช้ได้เพียงครั้งเดียว</p>'
        . '<p style="margin:0 0 20px;font-size:13px">ถ้าคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร</p>'
        . '<p style="margin:0;font-size:12px;color:#9ca3af">ระบบ DeskOS — JMI · อีเมลอัตโนมัติ ไม่ต้องตอบกลับ</p>'
        . '</div>';
}

/** True when the dev-only mail settings (MAIL_REDIRECT, MAIL_MODE=outbox) may apply (manual S8). */
function test_mail_allowed($config)
{
    return !is_production($config);
}

/**
 * Sends $code to $to ($name: for the greeting, may be empty). Returns array('ok' => bool, 'reason' => one of sent, outbox, http_<status>,
 * bad_json, status_<n>, network).
 */
function send_otp_mail($config, $http, $to, $code, $name = '')
{
    $html = otp_mail_html($code, otp_setting($config, 'OTP_TTL_MINUTES'), $name);
    $redirect = isset($config['MAIL_REDIRECT']) ? trim((string) $config['MAIL_REDIRECT']) : '';
    if (test_mail_allowed($config) && $redirect !== '') $to = $redirect;

    if (test_mail_allowed($config) && isset($config['MAIL_MODE']) && $config['MAIL_MODE'] === 'outbox') {
        $dir = rtrim((string) $config['DATA_DIR'], '/\\') . '/outbox';
        if (!is_dir($dir)) @mkdir($dir, 0700, true);
        $name = gmdate('Ymd-His') . '-' . bin2hex(random_bytes(3)) . '-' . preg_replace('/[^a-z0-9@._-]/i', '_', $to) . '.html';
        file_put_contents($dir . '/' . $name, $html);
        return array('ok' => true, 'reason' => 'outbox');
    }

    $payload = array(
        'serviceName' => (string) $config['CORE_EMAIL_SERVICE_NAME'],
        'token' => (string) $config['CORE_EMAIL_TOKEN'],
        'data' => array(
            'subject' => OTP_MAIL_SUBJECT,
            'body' => $html,
            'email' => array(array('to' => $to)),
            'cc' => array(),
            'bcc' => array(),
            'addAttachment' => array(),
            'email_description' => OTP_MAIL_SUBJECT,
        ),
    );
    try {
        $res = call_user_func(
            $http,
            'POST',
            (string) $config['CORE_EMAIL_URL'],
            array('Content-Type' => 'application/json'),
            json_encode($payload, JSON_UNESCAPED_UNICODE),
            otp_setting($config, 'CORE_EMAIL_TIMEOUT_SECONDS')
        );
    } catch (Exception $e) {
        return array('ok' => false, 'reason' => 'network');
    }
    if ($res['status'] < 200 || $res['status'] > 299) return array('ok' => false, 'reason' => 'http_' . (int) $res['status']);
    $data = json_decode($res['body'], true);
    if (!is_array($data)) return array('ok' => false, 'reason' => 'bad_json');
    if (array_key_exists(0, $data)) $data = $data[0];
    $status = is_array($data) && isset($data['status']) ? $data['status'] : null;
    if ($status !== 200) {
        return array('ok' => false, 'reason' => 'status_' . (is_scalar($status) ? preg_replace('/[^0-9a-z]/i', '', (string) $status) : 'none'));
    }
    return array('ok' => true, 'reason' => 'sent');
}
