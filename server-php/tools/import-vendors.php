<?php
// Loads the vendor register from the JSON that scripts/vendors-from-xlsx.mjs makes (or - for stdin):
//   php tools/import-vendors.php vendors.json
//   docker compose exec -T app php tools/import-vendors.php - < vendors.json
// Safe to run again: it updates, never doubles, and keeps vendors an approved request updated since.
// The JSON holds ID card numbers: delete it afterwards, never commit it.

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require_once dirname(__DIR__) . '/lib/bootstrap.php';

$from = isset($argv[1]) ? $argv[1] : '';
if ($from === '' || ($from !== '-' && !is_file($from))) {
    fwrite(STDERR, "usage: php tools/import-vendors.php vendors.json   (or - for stdin)\n");
    exit(1);
}
$items = json_decode((string) file_get_contents($from === '-' ? 'php://stdin' : $from), true);
if (!is_array($items) || !$items) {
    fwrite(STDERR, "no vendors in the file\n");
    exit(1);
}
try {
    $count = vendors_import(data_store(load_config()), $items);
} catch (Exception $e) {
    fwrite(STDERR, 'import failed: ' . get_class($e) . "\n");
    exit(1);
}
echo "vendors: {$count['added']} added, {$count['updated']} updated, {$count['kept']} kept (newer from a request), {$count['skipped']} skipped\n";
