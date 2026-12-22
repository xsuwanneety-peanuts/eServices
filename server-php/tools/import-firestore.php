<?php
// Moves a Firestore export into this server's store (Task 3 cutover):
//   php tools/import-firestore.php <export.json> [--dry-run]
// In Docker: docker compose exec -T app php tools/import-firestore.php /var/lib/deskos/import/export.json --dry-run
// Prints a count per table, never any content. Safe to run again: the same ids are replaced.

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require_once dirname(__DIR__) . '/lib/bootstrap.php';

$file = isset($argv[1]) ? $argv[1] : '';
$dryRun = in_array('--dry-run', $argv, true);
if ($file === '' || !is_file($file)) {
    fwrite(STDERR, "usage: php tools/import-firestore.php <export.json> [--dry-run]\n");
    exit(1);
}
$export = json_decode(file_get_contents($file), true);
if (!is_array($export) || !isset($export['collections'])) {
    fwrite(STDERR, "not a DeskOS Firestore export\n");
    exit(1);
}
$config = load_config();
$store = data_store($config);
$counts = firestore_import($export, $store, rtrim($config['DATA_DIR'], '/\\') . '/files', $dryRun);
echo ($dryRun ? "DRY RUN (nothing written)\n" : "imported\n");
foreach ($counts as $table => $n) printf("%-18s %d\n", $table, $n);
