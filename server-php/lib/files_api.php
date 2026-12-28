<?php
// /api/files: attachments of requests and Knowledge Base articles, kept as files on the server
// (DATA_DIR/files/<id>) instead of Firestore chunks (Task 3). Session required.
//   POST   /api/files  multipart: file, ownerKind (request|article), ownerId  -> {id, name, size, type}
//   GET    /api/files/{id}   -> the bytes (attachment)
//   DELETE /api/files/{id}   -> {ok}   (whoever uploaded it, or an admin; never once it was sent with a request)
// Who may read: a request's files whoever may see the request (lib/request_access.php), and only the
// uploader or an admin while it is not sent; article
// files whoever may read the article, every signed-in person while not yet tied to one, and only the
// uploader or an admin when the article is gone. Uploads need the X-DeskOS header, which a form on
// another site cannot send. Never logs names or contents.

define('FILES_MAX_BYTES', 5 * 1024 * 1024);

function files_content_disposition($name)
{
    $name = preg_replace('/[\x00-\x1F\x7F]+/', ' ', (string) $name);
    $ascii = preg_replace('/[^A-Za-z0-9._ -]+/', '_', $name);
    return 'attachment; filename="' . trim($ascii) . '"; filename*=UTF-8\'\'' . rawurlencode($name);
}

function files_can_read($store, $file, $user)
{
    if (!empty($user['isAdmin'])) return true;
    if (rule_email(rule_field($file, 'uploadedBy', '')) === rule_email($user['email'])) return true;
    $ownerId = (string) rule_field($file, 'ownerId', '');
    if (rule_field($file, 'ownerKind') === 'request') {
        // Not sent yet (a draft's): nobody else's business
        $request = $ownerId === '' ? null : $store->get('requests', $ownerId);
        return $request !== null && request_can_see($request['data'], $user, departments_by_email($store));
    }
    if ($ownerId === '') return true;
    $article = $store->get('kb_articles', $ownerId);
    return $article !== null && data_can_read('kb_articles', $article['data'], $user);
}

/** The stored files a request refers to (older attachments have a name only). */
function request_file_ids($data)
{
    $ids = array();
    foreach (isset($data['attachments']) && is_array($data['attachments']) ? $data['attachments'] : array() as $a) {
        if (is_array($a) && isset($a['id']) && is_string($a['id']) && $a['id'] !== '') $ids[] = $a['id'];
    }
    return array_values(array_unique($ids));
}

/**
 * Ties the files of a request being sent to it. Only files $user uploaded and has not sent yet, or that
 * this request already has: with someone else's file id nobody can read that file through their own request.
 * False (and nothing tied) when any file is not one of those.
 */
function request_link_files($store, $data, $requestId, $user)
{
    $new = array();
    foreach (request_file_ids($data) as $id) {
        $row = strlen($id) > 100 ? null : $store->get('files', $id);
        if ($row === null || rule_field($row['data'], 'ownerKind') !== 'request') return false;
        $owner = (string) rule_field($row['data'], 'ownerId', '');
        if ($owner === $requestId) continue;
        if ($owner !== '' || rule_email(rule_field($row['data'], 'uploadedBy')) !== rule_email($user['email'])) return false;
        $new[] = $row;
    }
    foreach ($new as $row) {
        $row['data']['ownerId'] = $requestId;
        $store->put('files', $row);
    }
    return true;
}

/**
 * One /api/files call. $req: file (PHP's $_FILES entry), fields (ownerKind, ownerId).
 * $ctx: store, config, cookie, nowMs, files_dir, csrf (the X-DeskOS header was sent), move($from, $to).
 */
function files_handle($method, $path, $req, $ctx)
{
    $store = $ctx['store'];
    $user = current_user(array('store' => $store, 'config' => $ctx['config'], 'cookie' => $ctx['cookie'], 'nowMs' => $ctx['nowMs']));
    if ($user === null) return reply(401, array('error' => 'กรุณาเข้าสู่ระบบ'));
    $dir = rtrim((string) $ctx['files_dir'], '/\\');

    if ($method === 'POST' && $path === '/api/files') {
        if (empty($ctx['csrf'])) return reply(403, array('error' => 'Forbidden'));
        $file = isset($req['file']) && is_array($req['file']) ? $req['file'] : null;
        $fields = isset($req['fields']) && is_array($req['fields']) ? $req['fields'] : array();
        $kind = isset($fields['ownerKind']) ? (string) $fields['ownerKind'] : '';
        if ($kind !== 'request' && $kind !== 'article') return reply(400, array('error' => 'ownerKind must be request or article'));
        if ($file === null || (int) $file['error'] !== UPLOAD_ERR_OK) {
            $tooBig = $file !== null && in_array((int) $file['error'], array(UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE), true);
            return reply($tooBig ? 413 : 400, array('error' => $tooBig ? 'ไฟล์ใหญ่เกิน 5 MB' : 'ไม่พบไฟล์'));
        }
        if ((int) $file['size'] > FILES_MAX_BYTES) return reply(413, array('error' => 'ไฟล์ใหญ่เกิน 5 MB'));
        // Same prefixes as the web's own ids (drafts find their files by rqf-), then 24 random hex characters
        $id = ($kind === 'article' ? 'kbf-' : 'rqf-') . bin2hex(random_bytes(12));
        if (!is_dir($dir)) mkdir($dir, 0700, true);
        if (!call_user_func($ctx['move'], $file['tmp_name'], $dir . '/' . $id)) return reply(500, array('error' => 'บันทึกไฟล์ไม่สำเร็จ'));
        $type = is_string($file['type']) && preg_match('#^[\w.+-]+/[\w.+-]+$#', $file['type']) ? $file['type'] : 'application/octet-stream';
        $data = array(
            'id' => $id,
            'name' => mb_substr((string) $file['name'], 0, 200),
            'size' => (int) $file['size'],
            'type' => $type,
            'ownerKind' => $kind,
            // A request's files are tied to it by the server when it is sent (request_link_files)
            'ownerId' => $kind === 'article' && isset($fields['ownerId']) ? mb_substr((string) $fields['ownerId'], 0, 100) : '',
            'uploadedBy' => $user['email'],
            'path' => $id,
            'createdAt' => gmdate('c', (int) floor($ctx['nowMs'] / 1000)),
        );
        $store->put('files', array('id' => $id, 'data' => $data));
        return reply(200, array('id' => $id, 'name' => $data['name'], 'size' => $data['size'], 'type' => $type));
    }

    // Ids: rqf-/kbf- + 24 hex for uploads here; files imported from Firestore keep their own ids
    if (!preg_match('#^/api/files/([A-Za-z0-9_-]{1,100})$#', $path, $m)) return reply(404, array('error' => 'Not found'));
    $row = $store->get('files', $m[1]);
    // Missing and not allowed look the same, so nobody can tell a hidden file exists
    if ($row === null || !files_can_read($store, $row['data'], $user)) return reply(404, array('error' => 'Not found'));
    $file = $row['data'];

    if ($method === 'GET') {
        $bytes = @file_get_contents($dir . '/' . basename((string) $file['path']));
        if ($bytes === false) return reply(404, array('error' => 'Not found'));
        return array(200, array(
            'Content-Type' => $file['type'],
            'Content-Disposition' => files_content_disposition($file['name']),
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ), $bytes);
    }

    if ($method === 'DELETE') {
        if (rule_field($file, 'ownerKind') === 'request' && (string) rule_field($file, 'ownerId', '') !== '') {
            return reply(403, array('error' => 'ไฟล์นี้ส่งไปกับคำร้องแล้ว ลบไม่ได้'));
        }
        if (empty($user['isAdmin']) && rule_email($file['uploadedBy']) !== rule_email($user['email'])) {
            return reply(403, array('error' => 'ไม่มีสิทธิ์ลบไฟล์นี้'));
        }
        $store->remove('files', $m[1]);
        @unlink($dir . '/' . basename((string) $file['path']));
        return reply(200, array('ok' => true));
    }

    return reply(405, array('error' => 'Method not allowed'));
}
