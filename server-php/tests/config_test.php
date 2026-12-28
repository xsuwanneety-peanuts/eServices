<?php
// Settings come from config.php (IIS, local) or, in Docker, from environment variables (.env.prod).

test('config: config.php wins when it exists', function () {
    $dir = temp_dir();
    file_put_contents($dir . '/config.php', "<?php return array('ALLOWED_ORIGINS' => 'https://file');");
    $config = read_config($dir . '/config.php', array('ALLOWED_ORIGINS' => 'https://env'));
    eq($config['ALLOWED_ORIGINS'], 'https://file');
    eq($config['DB_TRUST_CERT'], '1', 'defaults still filled in');
});

test('config: without config.php the settings come from the environment', function () {
    $dir = temp_dir();
    $config = read_config($dir . '/config.php', array(
        'ALLOWED_ORIGINS' => 'https://env',
        'DATA_DIR' => '/var/lib/deskos',
        'PATH' => '/usr/bin',
    ));
    eq($config['ALLOWED_ORIGINS'], 'https://env');
    eq($config['DATA_DIR'], '/var/lib/deskos');
    eq($config['ANTHROPIC_API_KEY'], '', 'unset ones are empty');
    ok(!isset($config['PATH']), 'other environment variables are not settings');
});

test('config: an empty environment value counts as not set', function () {
    $dir = temp_dir();
    $config = read_config($dir . '/config.php', array('ALLOWED_ORIGINS' => 'https://env', 'DB_TRUST_CERT' => ''));
    eq($config['DB_TRUST_CERT'], '1');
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

test('config: Firebase settings are gone', function () {
    $config = read_config(temp_dir() . '/config.php', array('DATA_DIR' => '/x', 'SERVICE_ACCOUNT_FILE' => '/k.json', 'AUTH_MODE' => 'firebase'));
    foreach (array('SERVICE_ACCOUNT_FILE', 'SERVICE_ACCOUNT_JSON', 'FIREBASE_API_KEY', 'BOT_EMAIL', 'AUTH_MODE', 'OTP_FLOW', 'OTP_API_URL') as $name) ok(!isset($config[$name]), $name);
});

test('config: the database settings come from the environment too', function () {
    $dir = temp_dir();
    $config = read_config($dir . '/config.php', array(
        'DB_SERVER' => 'sql01,1433', 'DB_NAME' => 'DeskOS_UAT', 'DB_USER' => 'deskos', 'DB_PASS' => 'p',
    ));
    eq($config['DB_SERVER'], 'sql01,1433');
    eq($config['DB_NAME'], 'DeskOS_UAT');
    eq($config['DB_USER'], 'deskos');
    eq($config['DB_PASS'], 'p');
    eq($config['DB_TRUST_CERT'], '1', 'trust the server certificate unless told not to');
});

test('bootstrap: loads every file in lib', function () {
    // The tests load lib/*.php by themselves, so a file missing from the list only fails on the server
    $source = file_get_contents(dirname(__DIR__) . '/lib/bootstrap.php');
    foreach (glob(dirname(__DIR__) . '/lib/*.php') as $file) {
        $name = basename($file, '.php');
        if ($name !== 'bootstrap') ok(strpos($source, "'$name'") !== false, $name);
    }
});
