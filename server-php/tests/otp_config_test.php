<?php
// Settings, client IP and the production guard of the new OTP (lib/otp_config.php)

function core_config($extra)
{
    return read_config('', array_merge(array('DATA_DIR' => '/x'), $extra));
}

function core_production($drop)
{
    $all = array(
        'APP_ENV' => 'production',
        'OTP_FLOW' => 'core',
        'ALLOWED_EMAIL_DOMAIN' => 'jaymartinsurance.co.th',
        'OTP_HMAC_SECRET' => str_repeat('s', 32),
        'CORE_EMAIL_URL' => 'https://mail.example/send',
        'CORE_EMAIL_TOKEN' => 't',
        'CORE_EMAIL_SERVICE_NAME' => 'deskos',
    );
    unset($all[$drop]);
    return core_config($all);
}

test('otp settings default', function () {
    $c = core_config(array());
    eq(otp_setting($c, 'OTP_LENGTH'), 6);
    eq(otp_setting($c, 'OTP_TTL_MINUTES'), 10);
    eq(otp_setting($c, 'OTP_COOLDOWN_SECONDS'), 60);
    eq(otp_setting($c, 'OTP_MAX_PER_HOUR'), 5);
    eq(otp_setting($c, 'OTP_MAX_PER_HOUR_PER_IP'), 20);
    eq(otp_setting($c, 'VERIFY_MAX_PER_HOUR_PER_IP'), 60);
    eq(otp_setting($c, 'LOGIN_MAX_ATTEMPTS'), 5);
    eq(otp_setting($c, 'LOGIN_LOCKOUT_MINUTES'), 15);
    eq(otp_setting($c, 'CORE_EMAIL_TIMEOUT_SECONDS'), 10);
});

test('otp setting from env', function () {
    eq(otp_setting(core_config(array('OTP_MAX_PER_HOUR_PER_IP' => '200')), 'OTP_MAX_PER_HOUR_PER_IP'), 200);
});

test('client ip takes last xff entry', function () {
    eq(client_ip('172.28.250.1', '1.2.3.4, 10.0.0.9', '172.28.250.0/28'), '10.0.0.9');
});

test('client ip without xff', function () {
    eq(client_ip('10.1.1.1', '', '172.28.250.0/28'), '10.1.1.1');
    eq(client_ip('10.1.1.1', null, '172.28.250.0/28'), '10.1.1.1');
});

test('is production only for production', function () {
    ok(is_production(core_config(array('APP_ENV' => 'production'))));
    ok(!is_production(core_config(array('APP_ENV' => 'uat'))));
    ok(is_production(core_config(array())), 'empty APP_ENV counts as production');
    ok(is_production(core_config(array('APP_ENV' => 'Production'))), 'unknown value counts as production');
    ok(!is_production(core_config(array('APP_ENV' => 'development'))));
    ok(!is_production(core_config(array('APP_ENV' => 'test'))));
});

test('production needs core email', function () {
    eq(otp_problems(core_production('')), array());
    foreach (array('CORE_EMAIL_TOKEN', 'CORE_EMAIL_URL', 'CORE_EMAIL_SERVICE_NAME', 'OTP_HMAC_SECRET', 'ALLOWED_EMAIL_DOMAIN') as $name) {
        ok(in_array($name, otp_problems(core_production($name)), true), $name . ' missing must be a problem');
    }
});

test('short hmac secret refused', function () {
    $c = core_production('');
    $c['OTP_HMAC_SECRET'] = str_repeat('s', 31);
    eq(otp_problems($c), array('OTP_HMAC_SECRET'));
});

test('core flow outside production still needs secret and domain', function () {
    $c = core_config(array('OTP_FLOW' => 'core', 'APP_ENV' => 'uat'));
    eq(otp_problems($c), array('ALLOWED_EMAIL_DOMAIN', 'OTP_HMAC_SECRET'));
});

test('backoffice flow has no problems', function () {
    eq(otp_problems(core_config(array('APP_ENV' => 'production'))), array());
});

test('xff ignored unless the sender is a trusted proxy', function () {
    // A client talking to PHP directly (IIS, or the container port) cannot pick its own address
    eq(client_ip('10.1.1.1', '6.6.6.6', '172.28.250.0/28'), '10.1.1.1');
    eq(client_ip('10.1.1.1', '6.6.6.6', ''), '10.1.1.1');
    eq(client_ip('172.28.250.1', '6.6.6.6', '127.0.0.1, 172.28.250.0/28'), '6.6.6.6');
    eq(client_ip('172.28.250.17', '6.6.6.6', '172.28.250.0/28'), '172.28.250.17', 'outside the /28');
});

test('production core email must be https', function () {
    $c = core_production('');
    $c['CORE_EMAIL_URL'] = 'http://mail.example/send';
    eq(otp_problems($c), array('CORE_EMAIL_URL'));
});
