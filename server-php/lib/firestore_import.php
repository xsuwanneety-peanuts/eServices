<?php
// Moving the Firestore export (scripts' firestore-rest-v1 JSON) into the server's store (Task 3),
// and the nightly backup. tools/import-firestore.php and tools/backup.php are the command lines.

/** One Firestore typed value as plain PHP. */
function firestore_value($typed)
{
    if (is_object($typed)) $typed = (array) $typed;
    if (!is_array($typed)) return null;
    foreach (array('mapValue', 'arrayValue') as $k) {
        if (isset($typed[$k]) && is_object($typed[$k])) $typed[$k] = (array) $typed[$k];
    }
    if (array_key_exists('stringValue', $typed)) return (string) $typed['stringValue'];
    if (array_key_exists('integerValue', $typed)) return (int) $typed['integerValue'];
    if (array_key_exists('doubleValue', $typed)) return (float) $typed['doubleValue'];
    if (array_key_exists('booleanValue', $typed)) return (bool) $typed['booleanValue'];
    if (array_key_exists('nullValue', $typed)) return null;
    if (array_key_exists('timestampValue', $typed)) return (string) $typed['timestampValue'];
    if (array_key_exists('referenceValue', $typed)) return (string) $typed['referenceValue'];
    if (array_key_exists('bytesValue', $typed)) return (string) $typed['bytesValue'];
    if (array_key_exists('geoPointValue', $typed)) return (array) $typed['geoPointValue'];
    if (array_key_exists('mapValue', $typed)) return import_fields(isset($typed['mapValue']['fields']) ? $typed['mapValue']['fields'] : array());
    if (array_key_exists('arrayValue', $typed)) {
        $values = isset($typed['arrayValue']['values']) && is_array($typed['arrayValue']['values']) ? $typed['arrayValue']['values'] : array();
        return array_map('firestore_value', array_values($values));
    }
    return null;
}

function import_fields($fields)
{
    $out = array();
    foreach (is_array($fields) ? $fields : array() as $name => $value) $out[$name] = firestore_value($value);
    return $out;
}

function firestore_doc_id($doc)
{
    $parts = explode('/', (string) $doc['name']);
    return end($parts);
}

/** A stored file name from an id (ids come from the browser: rqf-…, kbf-…). */
function import_file_path($id)
{
    return preg_replace('/[^A-Za-z0-9_-]/', '_', (string) $id);
}

/**
 * Imports $export (decoded JSON) into $store; chunked files are joined into $filesDir. With $dryRun
 * nothing is written. Same ids, so importing again replaces instead of adding. Returns table => count.
 */
function firestore_import($export, $store, $filesDir, $dryRun)
{
    $collections = data_collections();
    $counts = array();
    $chunks = array('requestFiles' => array(), 'kbFiles' => array());
    $owners = array();
    foreach ($export['collections'] as $name => $docs) {
        if (isset($chunks[$name])) {
            foreach ($docs as $doc) $chunks[$name][] = import_fields(isset($doc['fields']) ? $doc['fields'] : array());
            continue;
        }
        if (!isset($collections[$name])) throw new InvalidArgumentException('unknown collection in the export: ' . $name);
        $table = $collections[$name];
        $counts[$table] = 0;
        foreach ($docs as $doc) {
            $id = firestore_doc_id($doc);
            $data = import_fields(isset($doc['fields']) ? $doc['fields'] : array());
            $order = isset($data['_order']) && is_numeric($data['_order']) ? (float) $data['_order'] : null;
            unset($data['_order']);
            $data['id'] = $id;
            // Which request or article each attached file belongs to, and its type
            foreach (isset($data['attachments']) && is_array($data['attachments']) ? $data['attachments'] : array() as $att) {
                if (is_array($att) && isset($att['id']) && is_string($att['id'])) {
                    $owners[$att['id']] = array('kind' => $table === 'kb_articles' ? 'article' : 'request', 'id' => $id, 'type' => isset($att['type']) ? (string) $att['type'] : '');
                }
            }
            if ($table === 'requests' && isset($data['code']) && is_string($data['code']) && preg_match('/^(.+)-(\d{4})-(\d+)$/', $data['code'], $m) && !$dryRun) {
                $store->raise_number(strtoupper($m[1]), (int) $m[2], (int) $m[3]);
            }
            if (!$dryRun) $store->put($table, array('id' => $id, 'data' => $data, 'sort_order' => $order));
            $counts[$table]++;
        }
    }

    $counts['files'] = 0;
    foreach ($chunks as $name => $list) {
        $byFile = array();
        foreach ($list as $c) {
            if (!isset($c['fileId'])) continue;
            $byFile[$c['fileId']][(int) $c['index']] = $c;
        }
        foreach ($byFile as $fileId => $parts) {
            ksort($parts);
            $first = reset($parts);
            $bytes = '';
            foreach ($parts as $p) $bytes .= base64_decode((string) $p['data']);
            $owner = isset($owners[$fileId]) ? $owners[$fileId] : null;
            $kind = $name === 'kbFiles' ? 'article' : 'request';
            $ownerId = $name === 'kbFiles' ? (isset($first['articleId']) ? (string) $first['articleId'] : '') : ($owner ? $owner['id'] : '');
            $path = import_file_path($fileId);
            $data = array(
                'id' => $fileId,
                'name' => isset($first['name']) ? (string) $first['name'] : $fileId,
                'size' => strlen($bytes),
                'type' => $owner && $owner['type'] !== '' ? $owner['type'] : 'application/octet-stream',
                'ownerKind' => $kind,
                'ownerId' => $ownerId,
                'uploadedBy' => isset($first['createdBy']) ? strtolower((string) $first['createdBy']) : '',
                'path' => $path,
            );
            if (!$dryRun) {
                if (!is_dir($filesDir)) mkdir($filesDir, 0700, true);
                file_put_contents($filesDir . '/' . $path, $bytes);
                $store->put('files', array('id' => $fileId, 'data' => $data));
            }
            $counts['files']++;
        }
    }
    return $counts;
}

/**
 * One backup: a consistent copy of the SQLite file (VACUUM INTO) named by the day of $now, and new
 * files copied into $backupDir/files. Keeps the newest 14 copies. Returns the copy's path.
 */
function backup_run($dbPath, $filesDir, $backupDir, $now)
{
    if (!is_dir($backupDir . '/files')) mkdir($backupDir . '/files', 0700, true);
    $target = $backupDir . '/deskos-' . date('Ymd-His', $now) . '.sqlite';   // time too: a second backup on one day keeps the first
    if (file_exists($target)) unlink($target);
    $pdo = new PDO('sqlite:' . $dbPath);
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->exec('PRAGMA busy_timeout = 5000');
    $pdo->prepare('VACUUM INTO ?')->execute(array($target));
    foreach (is_dir($filesDir) ? scandir($filesDir) : array() as $name) {
        if ($name === '.' || $name === '..' || is_dir($filesDir . '/' . $name)) continue;
        if (!file_exists($backupDir . '/files/' . $name)) copy($filesDir . '/' . $name, $backupDir . '/files/' . $name);
    }
    $all = glob($backupDir . '/deskos-*.sqlite');
    sort($all);
    foreach (array_slice($all, 0, max(0, count($all) - 14)) as $old) unlink($old);
    return $target;
}
