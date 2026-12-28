<?php
// Importing the Firestore export (lib/firestore_import.php) and nightly backups (tools/backup.php's helpers)

function fs_doc($collection, $id, $fields)
{
    return array('name' => "projects/p/databases/(default)/documents/$collection/$id", 'fields' => $fields);
}

function fs_str($s) { return array('stringValue' => $s); }
function fs_int($n) { return array('integerValue' => (string) $n); }

/** A small export in the real file's shape, with made-up values. */
function fs_export()
{
    $chunk0 = base64_encode('Hello ');
    $chunk1 = base64_encode('world');
    return array('project' => 'p', 'format' => 'firestore-rest-v1', 'collections' => array(
        'requests' => array(fs_doc('requests', 'r1', array(
            'id' => fs_str('r1'), 'code' => fs_str('MEMO-2026-0007'), '_order' => fs_int(-3),
            'requestorEmail' => fs_str('a@x.co'),
            'attachments' => array('arrayValue' => array('values' => array(array('mapValue' => array('fields' => array(
                'id' => fs_str('rqf-abc-1'), 'name' => fs_str('note.txt'), 'type' => fs_str('text/plain'), 'chunks' => fs_int(2),
            )))))),
        ))),
        'requestDrafts' => array(fs_doc('requestDrafts', 'd1', array('createdBy' => fs_str('a@x.co'), '_order' => array('doubleValue' => 1.5)))),
        'requestFiles' => array(
            fs_doc('requestFiles', 'rqf-abc-1_1', array('fileId' => fs_str('rqf-abc-1'), 'index' => fs_int(1), 'name' => fs_str('note.txt'), 'createdBy' => fs_str('a@x.co'), 'data' => array('bytesValue' => $chunk1))),
            fs_doc('requestFiles', 'rqf-abc-1_0', array('fileId' => fs_str('rqf-abc-1'), 'index' => fs_int(0), 'name' => fs_str('note.txt'), 'createdBy' => fs_str('a@x.co'), 'data' => array('bytesValue' => $chunk0))),
        ),
        'employees' => array(fs_doc('employees', 'e1', array('email' => fs_str('a@x.co'), 'disabled' => array('booleanValue' => false), 'note' => array('nullValue' => null)))),
        'notifications' => array(),
        'teamTasks' => array(fs_doc('teamTasks', 't1', array('due' => array('timestampValue' => '2026-12-01T00:00:00Z')))),
        'menuPermissions' => array(fs_doc('menuPermissions', 'f1', array('label' => fs_str('ฟอร์ม')))),
        'workflows' => array(fs_doc('workflows', 'w1', array('steps' => array('arrayValue' => new stdClass())))),
        'kbArticles' => array(fs_doc('kbArticles', 'k1', array('visibility' => fs_str('all')))),
        'kbFiles' => array(),
        'meta' => array(fs_doc('meta', 'seed', array('seededAt' => array('timestampValue' => '2026-11-19T00:00:00Z')))),
    ));
}

test('import: typed values convert', function () {
    eq(firestore_value(fs_str('ก')), 'ก');
    eq(firestore_value(fs_int(42)), 42);
    eq(firestore_value(array('doubleValue' => 1.5)), 1.5);
    eq(firestore_value(array('booleanValue' => true)), true);
    eq(firestore_value(array('nullValue' => null)), null);
    eq(firestore_value(array('timestampValue' => '2026-12-01T00:00:00Z')), '2026-12-01T00:00:00Z');
    eq(firestore_value(array('mapValue' => array('fields' => array('a' => fs_int(1))))), array('a' => 1));
    eq(firestore_value(array('mapValue' => new stdClass())), array());
    eq(firestore_value(array('arrayValue' => array('values' => array(fs_str('x'), fs_int(2))))), array('x', 2));
    eq(firestore_value(array('arrayValue' => new stdClass())), array(), 'empty list has no values key');
});

test('import keeps ids and order', function () {
    $store = memory_store();
    $counts = firestore_import(json_decode(json_encode(fs_export()), true), $store, temp_dir(), false);
    $r = $store->get('requests', 'r1');
    eq($r['data']['code'], 'MEMO-2026-0007');
    eq($r['sort_order'], -3.0);
    ok(!array_key_exists('_order', $r['data']), '_order moved out of the data');
    eq($store->get('request_drafts', 'd1')['sort_order'], 1.5);
    eq($store->get('employees', 'e1')['data'], array('email' => 'a@x.co', 'disabled' => false, 'note' => null, 'id' => 'e1'));
    eq($counts['requests'], 1);
    eq($counts['files'], 1);
    eq($counts['meta'], 1);
});

test('import: chunks become one file', function () {
    $store = memory_store();
    $dir = temp_dir();
    firestore_import(json_decode(json_encode(fs_export()), true), $store, $dir, false);
    $f = $store->get('files', 'rqf-abc-1');
    eq(file_get_contents($dir . '/' . $f['data']['path']), 'Hello world', 'chunks joined in index order');
    eq($f['data']['ownerKind'], 'request');
    eq($f['data']['ownerId'], 'r1', 'owner found from the request attachments');
    eq($f['data']['type'], 'text/plain');
    eq($f['data']['size'], 11);
    eq($f['data']['uploadedBy'], 'a@x.co');
});

test('import twice is idempotent', function () {
    $store = memory_store();
    $dir = temp_dir();
    $export = json_decode(json_encode(fs_export()), true);
    $first = firestore_import($export, $store, $dir, false);
    $second = firestore_import($export, $store, $dir, false);
    eq($second, $first);
    $live = 0;
    foreach ($store->rows('requests', 0) as $row) if (!$row['deleted']) $live++;
    eq($live, 1);
    eq($store->next_number('MEMO', 2026), 8, 'counter not pushed further by a second import');
});

test('import: dry run writes nothing', function () {
    $store = memory_store();
    $dir = temp_dir();
    $counts = firestore_import(json_decode(json_encode(fs_export()), true), $store, $dir, true);
    eq($counts['requests'], 1);
    eq($store->rows('requests', 0), array());
    eq(glob($dir . '/*'), array());
});

test('import: numbers continue from max code', function () {
    $store = memory_store();
    firestore_import(json_decode(json_encode(fs_export()), true), $store, temp_dir(), false);
    eq($store->next_number('MEMO', 2026), 8);
});

test('import: unknown collection refused', function () {
    $export = fs_export();
    $export['collections']['secrets'] = array();
    try {
        firestore_import(json_decode(json_encode($export), true), memory_store(), temp_dir(), true);
        ok(false, 'expected an exception');
    } catch (InvalidArgumentException $e) {
        ok(strpos($e->getMessage(), 'secrets') !== false);
    }
});

test('backup keeps 14', function () {
    $dir = temp_dir();
    $db = $dir . '/deskos.sqlite';
    sqlite_store($db)->put('meta', array('id' => 'x', 'data' => array('id' => 'x')));
    mkdir($dir . '/files');
    file_put_contents($dir . '/files/f1', 'bytes');
    $backups = $dir . '/backups';
    for ($day = 1; $day <= 16; $day++) backup_run($db, $dir . '/files', $backups, mktime(2, 0, 0, 12, $day, 2026));
    $snaps = glob($backups . '/deskos-*.sqlite');
    eq(count($snaps), 14);
    eq(basename($snaps[0]), 'deskos-20261203-020000.sqlite', 'oldest two removed');
    eq(sqlite_store(end($snaps))->get('meta', 'x')['data'], array('id' => 'x'), 'snapshot opens');
    eq(file_get_contents($backups . '/files/f1'), 'bytes', 'files copied');
});

test('backup: two backups on one day both stay', function () {
    $dir = temp_dir();
    $db = $dir . '/deskos.sqlite';
    sqlite_store($db)->put('meta', array('id' => 'x', 'data' => array('id' => 'x')));
    $backups = $dir . '/backups';
    $first = backup_run($db, $dir . '/files', $backups, mktime(2, 0, 0, 12, 23, 2026));
    $second = backup_run($db, $dir . '/files', $backups, mktime(17, 2, 5, 12, 23, 2026));
    eq(basename($first), 'deskos-20261223-020000.sqlite');
    eq(basename($second), 'deskos-20261223-170205.sqlite');
    ok(is_file($first) && is_file($second), 'the earlier backup is not overwritten');
});

test('import: imported files download through the files API', function () {
    list($store, $config, $cookies) = da_world();
    $dir = temp_dir();
    firestore_import(json_decode(json_encode(fs_export()), true), $store, $dir, false);
    $ctx = array('store' => $store, 'config' => $config, 'cookie' => $cookies['admin'], 'nowMs' => DA_T0, 'files_dir' => $dir, 'csrf' => true, 'move' => 'rename');
    $got = files_handle('GET', '/api/files/rqf-abc-1', array(), $ctx);
    eq($got[0], 200);
    eq($got[2], 'Hello world');
    eq(files_handle('GET', '/api/files/..%2Fetc', array(), $ctx)[0], 404, 'no path tricks');
});
