<?php
// One PHP process of the parallel-request tests (tests/otp_race_test.php):
//   php otp_worker.php send|verify <db file> <go file> <email> [code]
// Waits for the go file, so every worker starts at the same moment, then prints the reply status.

foreach (glob(dirname(__DIR__, 2) . '/lib/*.php') as $file) {
    if (basename($file) !== 'bootstrap.php') require_once $file;
}
list(, $mode, $db, $go, $email) = $argv;
$code = isset($argv[5]) ? $argv[5] : '';
$deadline = microtime(true) + 20;
while (!file_exists($go) && microtime(true) < $deadline) usleep(2000);

$ctx = array(
    'config' => array(
        'APP_ENV' => 'uat',
        'ALLOWED_EMAIL_DOMAIN' => 'jaymartinsurance.co.th',
        'OTP_HMAC_SECRET' => str_repeat('r', 40),
        'MAIL_MODE' => 'outbox',
        'DATA_DIR' => dirname($db),
    ),
    'http' => null,
    'store' => otp_store_open($db),
    'ip' => '10.0.0.' . getmypid() % 250,
    'ua' => 'race',
    'now' => 1800000000,
    'account' => function ($email) { return 'uid-' . $email; },
    'signed_in' => function ($email, $uid) { return array('cookie' => 'deskos_session=t', 'user' => array('email' => $email)); },
);
$reply = $mode === 'send' ? otp_send(array('email' => $email), $ctx)['reply'] : otp_check(array('email' => $email, 'code' => $code), $ctx);
echo $reply[0];
