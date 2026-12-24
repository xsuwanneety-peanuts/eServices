<?php
// Backs up the SQLite store and its files: DATA_DIR/backups/deskos-YYYYMMDD-HHMMSS.sqlite (newest 14 kept)
// and DATA_DIR/backups/files/. Run every night by docker/start.sh; can also be run by hand:
//   docker compose exec -T app php tools/backup.php

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require_once dirname(__DIR__) . '/lib/bootstrap.php';

$config = load_config();
$dir = rtrim($config['DATA_DIR'], '/\\');
if (!is_file($dir . '/deskos.sqlite')) {
    echo "no deskos.sqlite yet: nothing to back up\n";
    exit(0);
}
$path = backup_run($dir . '/deskos.sqlite', $dir . '/files', $dir . '/backups', time());
echo 'backup: ' . basename($path) . "\n";
