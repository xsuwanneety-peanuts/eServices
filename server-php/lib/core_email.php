<?php
// Sends a sign-in code through JMI Core Email Service (company manual section 6). The service
// answers HTTP 200 even when it failed: only a 2xx with JSON whose (first) "status" is 200 counts.
// No retry: the person asks for a new code. The reason returned never holds the code or the token.

/** The email body (fixed copy from the manual). */
function otp_mail_html($code, $ttlMinutes)
{
    return '<p>รหัส OTP ของคุณคือ <b>' . htmlspecialchars((string) $code, ENT_QUOTES, 'UTF-8') . '</b> (หมดอายุใน '
        . (int) $ttlMinutes . ' นาที)</p>';
}

/** True when the dev-only mail settings (MAIL_REDIRECT, MAIL_MODE=outbox) may apply (manual S8). */
function test_mail_allowed($config)
{
    return !is_production($config);
}

/**
 * Sends $code to $to. Returns array('ok' => bool, 'reason' => one of sent, outbox, http_<status>,
 * bad_json, status_<n>, network).
 */
function send_otp_mail($config, $http, $to, $code)
{
    $html = otp_mail_html($code, otp_setting($config, 'OTP_TTL_MINUTES'));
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
            'subject' => 'รหัสเข้าสู่ระบบ',
            'body' => $html,
            'email' => array(array('to' => $to)),
            'cc' => array(),
            'bcc' => array(),
            'addAttachment' => array(),
            'email_description' => 'รหัสเข้าสู่ระบบ',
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
