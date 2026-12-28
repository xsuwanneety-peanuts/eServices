<?php
// Brings requests stored before 2026-12-28 under the access rules: who may see each one, its files,
// and the results so far in its history.
//   php tools/upgrade-requests.php
//   docker compose exec -T app php tools/upgrade-requests.php
// Until it has run, such a request is seen only by its requester and admins. Safe to run again.
// Back up the database first (tools/backup.php). Prints counts only.

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require_once dirname(__DIR__) . '/lib/bootstrap.php';

try {
    $config = load_config();
    $count = requests_upgrade(data_store($config), $config);
} catch (Throwable $e) {
    fwrite(STDERR, 'upgrade failed, nothing was changed: ' . get_class($e) . "\n");
    exit(1);
}
echo "requests: {$count['requests']} updated, files: {$count['files']} tied, {$count['skipped']} skipped, history: {$count['history']} filled in, signed in someone's place: {$count['inPlace']}\n";
