<?php
// For IT, once per database (safe to run again): php tools/schema.php
// Creates DB_NAME on DB_SERVER if missing and adds the tables in sql/001_schema.sql.
// In Docker: docker compose exec app php tools/schema.php

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require_once dirname(__DIR__) . '/lib/bootstrap.php';
ini_set('display_errors', '1');

try {
    $config = load_config();
    db_apply_schema($config, dirname(__DIR__) . '/sql/001_schema.sql');
    $missing = db_store($config)->missing_tables();
    if ($missing) throw new Exception('still missing: ' . implode(', ', $missing));
    echo "[OK]   schema applied to {$config['DB_NAME']}\n";
} catch (Exception $e) {
    echo '[FAIL] ' . $e->getMessage() . "\n";
    exit(1);
}
