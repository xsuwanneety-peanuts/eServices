<?php
// /api/files (lib/files_api.php): attachments as files on the server instead of Firestore chunks

function fa_world()
{
    list($store, $config, $cookies) = da_world();
    $dir = temp_dir();
    return array($store, $config, $cookies, $dir);
}

function fa_ctx($w, $who, $extra = array())
{
    list($store, $config, $cookies, $dir) = $w;
    return array_merge(array(
        'store' => $store, 'config' => $config, 'cookie' => $who === null ? '' : $cookies[$who],
        'nowMs' => DA_T0 + 1000, 'files_dir' => $dir, 'csrf' => true,
        'move' => function ($from, $to) { return rename($from, $to); },
    ), $extra);
}

/** A temp file as PHP's upload would give it. */
function fa_upload($bytes, $name = 'report.pdf', $type = 'application/pdf')
{
    $tmp = temp_dir() . '/upload.tmp';
    file_put_contents($tmp, $bytes);
    return array('tmp_name' => $tmp, 'name' => $name, 'type' => $type, 'size' => strlen($bytes), 'error' => UPLOAD_ERR_OK);
}

function fa_post($w, $who, $upload, $fields, $extra = array())
{
    $reply = files_handle('POST', '/api/files', array('file' => $upload, 'fields' => $fields), fa_ctx($w, $who, $extra));
    return array($reply[0], json_decode($reply[2], true), $reply);
}

function fa_get($w, $who, $id)
{
    return files_handle('GET', '/api/files/' . $id, array(), fa_ctx($w, $who));
}

test('files: upload and download round trip', function () {
    $w = fa_world();
    list($status, $body) = fa_post($w, 'a', fa_upload("%PDF-1.4 hello"), array('ownerKind' => 'request', 'ownerId' => 'r1'));
    eq($status, 200);
    eq($body['name'], 'report.pdf');
    eq($body['size'], 14);
    ok(preg_match('/^rqf-[0-9a-f]{24}$/', $body['id']) === 1, 'random id with the web\'s request-file prefix');
    $got = fa_get($w, 'a', $body['id']);
    eq($got[0], 200);
    eq($got[2], "%PDF-1.4 hello");
    eq($got[1]['Content-Type'], 'application/pdf');
});

test('files: needs a session and the deskos header', function () {
    $w = fa_world();
    eq(fa_post($w, null, fa_upload('x'), array('ownerKind' => 'request'))[0], 401);
    eq(fa_post($w, 'a', fa_upload('x'), array('ownerKind' => 'request'), array('csrf' => false))[0], 403);
});

test('files: file over 5 MB is 413', function () {
    $w = fa_world();
    $big = fa_upload('x');
    $big['size'] = 5 * 1024 * 1024 + 1;
    eq(fa_post($w, 'a', $big, array('ownerKind' => 'request'))[0], 413);
});

test('files: department article file hidden', function () {
    $w = fa_world();
    list($store) = $w;
    $store->put('kb_articles', array('id' => 'k1', 'data' => array('id' => 'k1', 'createdBy' => 'b@x.co', 'visibility' => 'department', 'visibleDepartmentId' => 'hr', 'sharedWith' => array())));
    list(, $body) = fa_post($w, 'b', fa_upload('secret'), array('ownerKind' => 'article', 'ownerId' => 'k1'));
    eq(fa_get($w, 'a', $body['id'])[0], 404, 'other department: as if missing');
    eq(fa_get($w, 'b', $body['id'])[0], 200);
    eq(fa_get($w, 'admin', $body['id'])[0], 200);
    list(, $loose) = fa_post($w, 'b', fa_upload('open'), array('ownerKind' => 'article', 'ownerId' => ''));
    eq(fa_get($w, 'a', $loose['id'])[0], 200, 'not yet tied to an article: readable, as in firestore.rules');
});

test('files: only uploader or admin deletes', function () {
    $w = fa_world();
    list(, $body) = fa_post($w, 'a', fa_upload('x'), array('ownerKind' => 'request', 'ownerId' => 'r1'));
    eq(files_handle('DELETE', '/api/files/' . $body['id'], array(), fa_ctx($w, 'b'))[0], 404, 'as if missing');
    eq(files_handle('DELETE', '/api/files/' . $body['id'], array(), fa_ctx($w, 'a'))[0], 200);
    eq(fa_get($w, 'a', $body['id'])[0], 404);
    list(, $two) = fa_post($w, 'a', fa_upload('y'), array('ownerKind' => 'request', 'ownerId' => 'r1'));
    eq(files_handle('DELETE', '/api/files/' . $two['id'], array(), fa_ctx($w, 'admin'))[0], 200);
});

test('files: filename with Thai and quotes is safe in header', function () {
    $w = fa_world();
    list(, $body) = fa_post($w, 'a', fa_upload('x', "ใบเสนอราคา \"v2\".pdf\r\nX: y"), array('ownerKind' => 'request', 'ownerId' => 'r1'));
    $got = fa_get($w, 'a', $body['id']);
    $cd = $got[1]['Content-Disposition'];
    ok(strpos($cd, "\r") === false && strpos($cd, "\n") === false, 'no header injection');
    ok(strpos($cd, "filename*=UTF-8''") !== false, 'UTF-8 name');
    eq($got[1]['X-Content-Type-Options'], 'nosniff');
});

test('files: unknown owner kind is 400', function () {
    $w = fa_world();
    eq(fa_post($w, 'a', fa_upload('x'), array('ownerKind' => 'employee'))[0], 400);
});

test('files: article uploads get the kbf- prefix', function () {
    $w = fa_world();
    list(, $body) = fa_post($w, 'a', fa_upload('x'), array('ownerKind' => 'article', 'ownerId' => ''));
    ok(preg_match('/^kbf-[0-9a-f]{24}$/', $body['id']) === 1);
});

/** A Vendor request by a@ (it) that head@ (sales) signed, with one file of a@'s; returns array(world, file id). */
function fa_request_world()
{
    $w = fa_world();
    list($store, $config) = $w;
    foreach (array('head' => 'sales', 'mate' => 'sales', 'dir' => 'claims') as $who => $dept) {
        $store->put('employees', array('id' => 'e' . $who, 'data' => array('id' => 'e' . $who, 'email' => "$who@x.co", 'role' => $who === 'dir' ? 'director' : 'employee', 'departmentId' => $dept)));
        $w[2][$who] = explode(';', session_open($store, $config, "$who@x.co", false, DA_T0))[0];
    }
    list(, $file) = fa_post($w, 'a', fa_upload('bank book'), array('ownerKind' => 'request', 'ownerId' => ''));
    $r = ra_request();
    $r['requestorEmail'] = 'a@x.co';
    $r['attachments'] = array(array('id' => $file['id'], 'name' => 'x', 'chunks' => 1), array('name' => 'old, name only'));
    $store->put('requests', array('id' => 'r1', 'data' => $r));
    return array($w, $file['id']);
}

test('files: a request file not sent yet is for whoever uploaded it and admins', function () {
    list($w, $id) = fa_request_world();
    foreach (array('a' => 200, 'admin' => 200, 'b' => 404, 'head' => 404) as $who => $status) eq(fa_get($w, $who, $id)[0], $status, $who);
});

test('files: a sent file follows the request', function () {
    list($w, $id) = fa_request_world();
    ok(request_link_files($w[0], $w[0]->get('requests', 'r1')['data'], 'r1', array('email' => 'A@x.co')));
    foreach (array('a' => 200, 'head' => 200, 'admin' => 200, 'mate' => 404, 'dir' => 404, 'b' => 404) as $who => $status) eq(fa_get($w, $who, $id)[0], $status, $who);
});

test('files: a sent file cannot be deleted, not even by an admin', function () {
    list($w, $id) = fa_request_world();
    request_link_files($w[0], $w[0]->get('requests', 'r1')['data'], 'r1', array('email' => 'a@x.co'));
    foreach (array('a', 'admin') as $who) eq(files_handle('DELETE', '/api/files/' . $id, array(), fa_ctx($w, $who))[0], 403, $who);
    eq(fa_get($w, 'a', $id)[0], 200, 'still there');
});

test('files: the uploader cannot choose the request a file belongs to', function () {
    list($w) = fa_request_world();
    list(, $body) = fa_post($w, 'b', fa_upload('x'), array('ownerKind' => 'request', 'ownerId' => 'r1'));
    eq($w[0]->get('files', $body['id'])['data']['ownerId'], '');
});

test('files: someone else\'s file cannot be attached', function () {
    list($w, $id) = fa_request_world();
    $mine = fa_post($w, 'b', fa_upload('mine'), array('ownerKind' => 'request'))[1]['id'];
    $data = array('attachments' => array(array('id' => $mine), array('id' => $id)));
    ok(!request_link_files($w[0], $data, 'r2', array('email' => 'b@x.co')));
    eq($w[0]->get('files', $id)['data']['ownerId'], '');
    eq($w[0]->get('files', $mine)['data']['ownerId'], '', 'none is linked when one is refused');
    ok(!request_link_files($w[0], array('attachments' => array(array('id' => 'rqf-none'))), 'r2', array('email' => 'b@x.co')), 'missing file');
});

test('files: a file already on the request may stay, one on another request may not move', function () {
    list($w, $id) = fa_request_world();
    $data = array('attachments' => array(array('id' => $id)));
    $me = array('email' => 'a@x.co');
    ok(request_link_files($w[0], $data, 'r1', $me));
    ok(request_link_files($w[0], $data, 'r1', $me), 'again');
    ok(!request_link_files($w[0], $data, 'r2', $me), 'other request');
});

test('files: an article file cannot be attached to a request', function () {
    $w = fa_world();
    $id = fa_post($w, 'a', fa_upload('x'), array('ownerKind' => 'article', 'ownerId' => ''))[1]['id'];
    ok(!request_link_files($w[0], array('attachments' => array(array('id' => $id))), 'r1', array('email' => 'a@x.co')));
});
