<?php
// Tiny test runner, no Composer: php tests/run.php
// Loads every tests/*_test.php; each file calls test('name', function () { ... }).
//   php tests/run.php otp      only tests whose file name holds "otp"; -otp: only the others

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
error_reporting(E_ALL);
ini_set('display_errors', '1');
// A PHP warning is a failure too
set_error_handler(function ($no, $message, $file, $line) {
    // Warnings the code silences on purpose with @ stay silent, as on the server
    if (!(error_reporting() & $no)) return false;
    throw new ErrorException($message, 0, $no, $file, $line);
});

$GLOBALS['tests'] = array();
$GLOBALS['temp_dirs'] = array();

function test($name, $fn)
{
    $GLOBALS['tests'][] = array($name, $fn, $GLOBALS['test_file']);
}

function eq($actual, $expected, $label = '')
{
    if ($actual !== $expected) {
        throw new Exception(($label !== '' ? $label . ': ' : '') . 'expected ' . var_export($expected, true) . ', got ' . var_export($actual, true));
    }
}

function ok($condition, $label = 'expected true')
{
    if (!$condition) throw new Exception($label);
}

/** A fresh empty folder for one test. */
function temp_dir()
{
    $dir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'jmi-test-' . bin2hex(openssl_random_pseudo_bytes(6));
    mkdir($dir, 0700, true);
    $GLOBALS['temp_dirs'][] = $dir;
    return $dir;
}

function remove_tree($path)
{
    if (is_dir($path) && !is_link($path)) {
        foreach (scandir($path) as $name) {
            if ($name !== '.' && $name !== '..') remove_tree($path . DIRECTORY_SEPARATOR . $name);
        }
        @rmdir($path);
    } elseif (file_exists($path)) {
        @unlink($path);
    }
}

/**
 * A stand-in for the network. $routes: list of array(urlPart, responder) where responder is
 * array(status, body) or a function($method, $url, $headers, $body) returning one, or 'down'.
 * Every call is recorded in $calls.
 */
function fake_http($routes, &$calls)
{
    $calls = array();
    return function ($method, $url, $headers, $body, $timeoutSec) use ($routes, &$calls) {
        $calls[] = array('method' => $method, 'url' => $url, 'headers' => $headers, 'body' => $body);
        foreach ($routes as $route) {
            if (strpos($url, $route[0]) === false) continue;
            $answer = $route[1];
            if (is_callable($answer)) $answer = call_user_func($answer, $method, $url, $headers, $body);
            if ($answer === 'down') throw new Exception('network error 28');
            return array('status' => $answer[0], 'body' => is_string($answer[1]) ? $answer[1] : json_encode($answer[1]));
        }
        throw new Exception('no fake route for ' . $url);
    };
}

$root = dirname(__DIR__);
foreach (glob($root . '/lib/*.php') as $file) {
    // bootstrap.php is for the web endpoints (reads config.php)
    if (basename($file) !== 'bootstrap.php') require_once $file;
}
foreach (glob(__DIR__ . '/*_test.php') as $file) {
    $GLOBALS['test_file'] = basename($file);
    require_once $file;
}

$only = isset($argv[1]) ? $argv[1] : '';
$pass = 0;
$fail = 0;
foreach ($GLOBALS['tests'] as $t) {
    if ($only !== '' && (strpos($t[2], ltrim($only, '-')) === false) === ($only[0] !== '-')) continue;
    try {
        call_user_func($t[1]);
        $pass++;
    } catch (Throwable $e) {
        // Throwable: a PHP Error (undefined function, type error) fails one test, not the run
        $fail++;
        echo "FAIL  {$t[0]}\n      " . $e->getMessage() . "\n";
    }
}
foreach ($GLOBALS['temp_dirs'] as $dir) remove_tree($dir);
echo "PASS $pass / FAIL $fail\n";
exit($fail === 0 ? 0 : 1);
