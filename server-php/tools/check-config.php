<?php
// Run before the server starts (docker/start.sh): exit 1, naming each missing setting, when the new
// OTP is on (OTP_FLOW=core) without what it needs (company manual S9). Prints names, never values.

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require_once dirname(__DIR__) . '/lib/bootstrap.php';

try {
    $config = load_config();
} catch (Exception $e) {
    // No settings at all is not this check's business: the endpoints answer "not configured"
    exit(0);
}
$problems = otp_problems($config);
foreach ($problems as $name) fwrite(STDERR, "check-config: $name is missing or too short\n");
exit($problems ? 1 : 0);
