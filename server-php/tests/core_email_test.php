<?php
// Sending codes through JMI Core Email Service (lib/core_email.php)

function mail_config($extra = array())
{
    return array_merge(array(
        'APP_ENV' => 'uat',
        'CORE_EMAIL_URL' => 'https://core-mail.test/send',
        'CORE_EMAIL_TOKEN' => 'secret-token',
        'CORE_EMAIL_SERVICE_NAME' => 'deskos',
        'CORE_EMAIL_TIMEOUT_SECONDS' => '10',
        'OTP_TTL_MINUTES' => '10',
        'MAIL_REDIRECT' => '',
        'MAIL_MODE' => '',
        'DATA_DIR' => temp_dir(),
    ), $extra);
}

test('core email success', function () {
    $http = fake_http(array(array('core-mail.test', array(200, array(array('status' => 200, 'message' => 'ok'))))), $calls);
    eq(send_otp_mail(mail_config(), $http, 'a@jaymartinsurance.co.th', '012345'), array('ok' => true, 'reason' => 'sent'));
    eq(count($calls), 1);
    $sent = json_decode($calls[0]['body'], true);
    eq($sent['serviceName'], 'deskos');
    eq($sent['token'], 'secret-token');
    eq($sent['data']['email'], array(array('to' => 'a@jaymartinsurance.co.th')));
    eq($sent['data']['subject'], 'รหัสเข้าสู่ระบบ');
    eq($sent['data']['email_description'], 'รหัสเข้าสู่ระบบ');
    eq($sent['data']['cc'], array());
    eq($sent['data']['bcc'], array());
    eq($sent['data']['addAttachment'], array());
    ok(strpos($sent['data']['body'], '<b>012345</b>') !== false, 'the code is in the body');
    eq($calls[0]['headers']['Content-Type'], 'application/json');
});

test('http 200 but status 500 fails', function () {
    $http = fake_http(array(array('core-mail.test', array(200, array(array('status' => 500, 'message' => 'x'))))), $calls);
    eq(send_otp_mail(mail_config(), $http, 'a@x.co', '012345'), array('ok' => false, 'reason' => 'status_500'));
});

test('non json fails', function () {
    $http = fake_http(array(array('core-mail.test', array(200, 'Server error'))), $calls);
    eq(send_otp_mail(mail_config(), $http, 'a@x.co', '012345'), array('ok' => false, 'reason' => 'bad_json'));
});

test('object reply accepted', function () {
    $http = fake_http(array(array('core-mail.test', array(200, array('status' => 200)))), $calls);
    eq(send_otp_mail(mail_config(), $http, 'a@x.co', '012345')['ok'], true);
});

test('http error fails', function () {
    $http = fake_http(array(array('core-mail.test', array(502, array(array('status' => 200))))), $calls);
    eq(send_otp_mail(mail_config(), $http, 'a@x.co', '012345'), array('ok' => false, 'reason' => 'http_502'));
});

test('network down fails', function () {
    $http = fake_http(array(array('core-mail.test', 'down')), $calls);
    eq(send_otp_mail(mail_config(), $http, 'a@x.co', '012345'), array('ok' => false, 'reason' => 'network'));
});

test('core email uses its timeout', function () {
    $seen = null;
    $http = function ($method, $url, $headers, $body, $timeoutSec) use (&$seen) {
        $seen = $timeoutSec;
        return array('status' => 200, 'body' => '[{"status":200}]');
    };
    send_otp_mail(mail_config(array('CORE_EMAIL_TIMEOUT_SECONDS' => '7')), $http, 'a@x.co', '012345');
    eq($seen, 7);
});

test('redirect outside production', function () {
    $http = fake_http(array(array('core-mail.test', array(200, array(array('status' => 200))))), $calls);
    send_otp_mail(mail_config(array('MAIL_REDIRECT' => 'me@jaymartinsurance.co.th')), $http, 'a@x.co', '012345');
    $sent = json_decode($calls[0]['body'], true);
    eq($sent['data']['email'], array(array('to' => 'me@jaymartinsurance.co.th')));
});

test('redirect ignored in production', function () {
    $http = fake_http(array(array('core-mail.test', array(200, array(array('status' => 200))))), $calls);
    send_otp_mail(mail_config(array('APP_ENV' => 'production', 'MAIL_REDIRECT' => 'me@x.co')), $http, 'a@x.co', '012345');
    $sent = json_decode($calls[0]['body'], true);
    eq($sent['data']['email'], array(array('to' => 'a@x.co')));
});

test('outbox writes a file and sends nothing', function () {
    $config = mail_config(array('MAIL_MODE' => 'outbox'));
    $http = fake_http(array(), $calls);
    eq(send_otp_mail($config, $http, 'a@x.co', '012345'), array('ok' => true, 'reason' => 'outbox'));
    eq(count($calls), 0);
    $files = glob($config['DATA_DIR'] . '/outbox/*.html');
    eq(count($files), 1);
    ok(strpos(file_get_contents($files[0]), '012345') !== false);
});

test('outbox ignored in production', function () {
    $http = fake_http(array(array('core-mail.test', array(200, array(array('status' => 200))))), $calls);
    send_otp_mail(mail_config(array('APP_ENV' => 'production', 'MAIL_MODE' => 'outbox')), $http, 'a@x.co', '012345');
    eq(count($calls), 1);
});

test('code escaped', function () {
    $html = otp_mail_html('<b>', 10);
    ok(strpos($html, '&lt;b&gt;') !== false);
    eq(otp_mail_html('012345', 10), '<p>รหัส OTP ของคุณคือ <b>012345</b> (หมดอายุใน 10 นาที)</p>');
});
