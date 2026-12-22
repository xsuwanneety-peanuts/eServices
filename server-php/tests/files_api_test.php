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
    $got = fa_get($w, 'b', $body['id']);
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
    eq(files_handle('DELETE', '/api/files/' . $body['id'], array(), fa_ctx($w, 'b'))[0], 403);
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
