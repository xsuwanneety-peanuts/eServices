<?php
// Settings come from config.php (IIS, local) or, in Docker, from environment variables (.env.prod).

test('config: config.php wins when it exists', function () {
    $dir = temp_dir();
    file_put_contents($dir . '/config.php', "<?php return array('OTP_API_URL' => 'https://file');");
    $config = read_config($dir . '/config.php', array('OTP_API_URL' => 'https://env'));
    eq($config['OTP_API_URL'], 'https://file');
    eq($config['AI_PROVIDER'], 'gemini', 'defaults still filled in');
});

test('config: without config.php the settings come from the environment', function () {
    $dir = temp_dir();
    $config = read_config($dir . '/config.php', array(
        'OTP_API_URL' => 'https://env',
        'DATA_DIR' => '/var/lib/eservice',
        'PATH' => '/usr/bin',
    ));
    eq($config['OTP_API_URL'], 'https://env');
    eq($config['DATA_DIR'], '/var/lib/eservice');
    eq($config['GEMINI_API_KEY'], '', 'unset ones are empty');
    ok(!isset($config['PATH']), 'other environment variables are not settings');
});

test('config: an empty environment value counts as not set', function () {
    $dir = temp_dir();
    $config = read_config($dir . '/config.php', array('OTP_API_URL' => 'https://env', 'AI_PROVIDER' => ''));
    eq($config['AI_PROVIDER'], 'gemini');
});

test('config: no config.php and no settings in the environment is an error', function () {
    $dir = temp_dir();
    try {
        read_config($dir . '/config.php', array('PATH' => '/usr/bin'));
    } catch (Exception $e) {
        ok(strpos($e->getMessage(), 'config.php') !== false, 'names config.php');
        return;
    }
    throw new Exception('expected an exception');
});

test('config: the service-account key is read from SERVICE_ACCOUNT_FILE', function () {
    $dir = temp_dir();
    file_put_contents($dir . '/key.json', '{"project_id":"p"}');
    $config = read_config($dir . '/config.php', array('OTP_API_URL' => 'x', 'SERVICE_ACCOUNT_FILE' => $dir . '/key.json'));
    eq($config['SERVICE_ACCOUNT_JSON'], '{"project_id":"p"}');
    $missing = read_config($dir . '/config.php', array('OTP_API_URL' => 'x', 'SERVICE_ACCOUNT_FILE' => $dir . '/none.json'));
    eq($missing['SERVICE_ACCOUNT_JSON'], '');
});

test('config: the database settings come from the environment too', function () {
    $dir = temp_dir();
    $config = read_config($dir . '/config.php', array(
        'DB_SERVER' => 'sql01,1433', 'DB_NAME' => 'EService_UAT', 'DB_USER' => 'eservice', 'DB_PASS' => 'p',
    ));
    eq($config['DB_SERVER'], 'sql01,1433');
    eq($config['DB_NAME'], 'EService_UAT');
    eq($config['DB_USER'], 'eservice');
    eq($config['DB_PASS'], 'p');
    eq($config['DB_TRUST_CERT'], '1', 'trust the server certificate unless told not to');
});
