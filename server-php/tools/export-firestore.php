<?php
// Reads every Firestore collection the app uses into one JSON file, for tools/import-firestore.php:
//   php tools/export-firestore.php <out.json>
// Read-only on Firebase (the project of the service account). The file keeps Firestore's own typed
// format, so it is also a backup. Prints a count per collection, never any content.

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require_once dirname(__DIR__) . '/lib/bootstrap.php';

$file = isset($argv[1]) ? $argv[1] : '';
if ($file === '') {
    fwrite(STDERR, "usage: php tools/export-firestore.php <out.json>\n");
    exit(1);
}
$config = load_config();
$sa = parse_service_account($config['SERVICE_ACCOUNT_JSON']);
$http = curl_http();
$token = google_access_token($sa, $http, $config['DATA_DIR'], time());
$base = 'https://firestore.googleapis.com/v1/projects/' . $sa['project_id'] . '/databases/(default)/documents/';
$names = array('requests', 'requestDrafts', 'requestFiles', 'employees', 'notifications', 'teamTasks',
    'menuPermissions', 'workflows', 'kbArticles', 'kbFiles', 'meta');
$out = array('project' => $sa['project_id'], 'exportedAt' => gmdate('c'), 'format' => 'firestore-rest-v1', 'collections' => array());
echo 'project ' . $sa['project_id'] . "\n";
foreach ($names as $name) {
    $docs = array();
    $page = '';
    do {
        $url = $base . $name . '?pageSize=300' . ($page !== '' ? '&pageToken=' . urlencode($page) : '');
        $res = call_user_func($http, 'GET', $url, bearer_json($token), null, 60);
        $data = $res['status'] === 200 ? json_decode($res['body'], true) : null;
        if (!is_array($data)) {
            fwrite(STDERR, "$name: http {$res['status']}, nothing written\n");
            exit(1);
        }
        foreach (isset($data['documents']) ? $data['documents'] : array() as $doc) $docs[] = $doc;
        $page = isset($data['nextPageToken']) ? $data['nextPageToken'] : '';
    } while ($page !== '');
    $out['collections'][$name] = $docs;
    printf("%-18s %d\n", $name, count($docs));
}
umask(077);
$json = json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
if ($json === false || file_put_contents($file, $json) !== strlen($json)) {
    fwrite(STDERR, "could not write $file\n");
    exit(1);
}
