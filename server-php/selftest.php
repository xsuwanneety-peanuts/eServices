<?php
// For IT, on the server: php selftest.php
// Checks PHP, the settings, the key file, the data folder, SQL Server (when set), Google and (when set) Claude.
// Prints only ✓ / ✗ and short reasons, never a secret.

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/lib/bootstrap.php';
ini_set('display_errors', '1');

$failed = 0;
function check($label, $passed, $why = '')
{
    global $failed;
    if (!$passed) $failed++;
    echo ($passed ? '[OK]   ' : '[FAIL] ') . $label . ($passed || $why === '' ? '' : ' - ' . $why) . "\n";
}

echo 'PHP ' . PHP_VERSION . "\n";
check('PHP 5.6 or newer', version_compare(PHP_VERSION, '5.6.0', '>='));
foreach (array('curl', 'openssl', 'mbstring', 'json') as $ext) check('extension ' . $ext, extension_loaded($ext), 'enable it in php.ini');

try {
    $config = load_config();
    check('settings (config.php or environment)', true);
} catch (Exception $e) {
    check('settings (config.php or environment)', false, $e->getMessage());
    exit(1);
}

check('OTP_API_URL set', $config['OTP_API_URL'] !== '');
check('ALLOWED_ORIGINS set', $config['ALLOWED_ORIGINS'] !== '');
// AUTH_MODE=session: data, sign-in and the bot use this server's own store; Firebase is not used
$sessionMode = isset($config['AUTH_MODE']) && $config['AUTH_MODE'] === 'session';
$sa = null;
if ($sessionMode) {
    echo "(Firebase not used here: AUTH_MODE=session)\n";
    try {
        $store = data_store($config);
        check('data store opens (' . ($config['DB_DRIVER'] !== '' ? $config['DB_DRIVER'] : 'auto') . ')', true);
        check('employees in the directory', count($store->rows('employees', 0)) > 0, 'import them or add them in Employee Directory');
    } catch (Exception $e) {
        check('data store opens', false, get_class($e) . ' ' . substr($e->getMessage(), 0, 40));
    }
} else {
    check('key file readable', $config['SERVICE_ACCOUNT_JSON'] !== '', 'check SERVICE_ACCOUNT_FILE and its permissions');
    try {
        $sa = parse_service_account($config['SERVICE_ACCOUNT_JSON']);
        check('key file is a service-account key (project ' . $sa['project_id'] . ')', true);
    } catch (Exception $e) {
        check('key file is a service-account key', false, $e->getMessage());
    }
}

$dir = $config['DATA_DIR'];
$probe = rtrim($dir, '/\\') . '/selftest.json';
check('DATA_DIR writable', $dir !== '' && write_json_file($probe, array('ok' => true)), 'create it and let the server user write (IIS app pool, or user 10001 in Docker)');
@unlink($probe);
$webRoot = realpath(__DIR__);
foreach (array('SERVICE_ACCOUNT_FILE' => $config['SERVICE_ACCOUNT_FILE'], 'DATA_DIR' => $dir) as $name => $path) {
    $real = $path !== '' ? realpath($path) : false;
    check($name . ' outside the web folder', $real === false || stripos($real, $webRoot) !== 0, 'move it out of ' . $webRoot);
}

// SQL Server (from Task 1): checked once DB_SERVER is set
if ($config['DB_SERVER'] !== '') {
    check('extension sqlsrv', extension_loaded('sqlsrv'), 'the Docker image has it; on IIS install the Microsoft drivers');
    try {
        $missing = db_store($config)->missing_tables();
        check('SQL Server ' . $config['DB_NAME'] . ' reachable', true);
        check('all tables there', !$missing, 'missing ' . implode(', ', $missing) . ': run php tools/schema.php');
    } catch (Exception $e) {
        check('SQL Server ' . $config['DB_NAME'] . ' reachable', false, $e->getMessage());
    }
} else {
    echo "(SQL Server not set up here: DB_SERVER is empty)\n";
}

$http = curl_http();
if ($sa !== null) {
    try {
        google_access_token($sa, $http, $dir, time());
        check('Google sign-in with the key', true);
    } catch (Exception $e) {
        check('Google sign-in with the key', false, get_class($e) . ' ' . substr($e->getMessage(), 0, 30));
    }
}
try {
    $res = call_user_func($http, 'POST', $config['OTP_API_URL'], array('Content-Type' => 'application/x-www-form-urlencoded'), '', 15);
    check('Backoffice OTP API reachable (HTTP ' . $res['status'] . ')', true);
} catch (Exception $e) {
    check('Backoffice OTP API reachable', false, $e->getMessage());
}

if ($config['ANTHROPIC_API_KEY'] !== '') {
    $clock = function () {
        return microtime(true);
    };
    try {
        // One short real question (a fraction of a cent)
        $text = claude_answer('ตอบสั้นที่สุด', 'ตอบคำว่า OK', $config, $http, microtime(true) + 30, $clock);
        check('Claude answers', strpos($text, 'ลองถามใหม่') === false, $text);
    } catch (Exception $e) {
        // The status and the API's reason (for example 401 = wrong key), never the key
        check('Claude answers', false, $e->getMessage());
    }
    check('TEAMS_HMAC_SECRET set', $config['TEAMS_HMAC_SECRET'] !== '');
    check('TEAMS_WORKFLOW_URL set', $config['TEAMS_WORKFLOW_URL'] !== '', 'without it answers must fit in 4.5 seconds');
    check('built-in articles (data/knowledge.json)', count(builtin_articles()) > 0);
} else {
    echo "(Teams bot and Assistance not set up here: ANTHROPIC_API_KEY is empty)\n";
}

echo $failed === 0 ? "\nAll checks passed.\n" : "\n$failed check(s) failed.\n";
exit($failed === 0 ? 0 : 1);
