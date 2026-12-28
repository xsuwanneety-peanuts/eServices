<?php
// /api/data/*: the web's data, from the server's store instead of Firestore (Task 3). Session required.
//   GET    /api/data/changes?since={"requests": ms, ...}  -> {changes: {collection: [rows]}, clock: {collection: ms}, accessKey}
//   PUT    /api/data/{collection}/{id}  {data, _order?, expectedUpdatedAt?}  -> {row}   (403 rules, 409 conflict)
//   DELETE /api/data/{collection}/{id}                                       -> {ok}
//   POST   /api/data/seed  {marker, startOrder, seeds: {collection: [items]}} (admins) -> {seeded}
// A row is {id, data, _order, updatedAt} or {id, deleted: true, updatedAt}; a row the user may not read
// is sent as deleted, so it leaves their screen (e.g. an article made department-only).
// Never logs data, emails or ids.

/** The web's collection names and the store's tables. */
function data_collections()
{
    return array(
        'requests' => 'requests',
        'requestDrafts' => 'request_drafts',
        'notifications' => 'notifications',
        'employees' => 'employees',
        'teamTasks' => 'team_tasks',
        'menuPermissions' => 'menu_permissions',
        'workflows' => 'workflows',
        'kbArticles' => 'kb_articles',
        'meta' => 'meta',
    );
}

function data_row_out($row, $user, $table, $deptByEmail = array())
{
    if ($row['deleted'] || !data_can_read($table, $row['data'], $user, $deptByEmail)) {
        return array('id' => $row['id'], 'deleted' => true, 'updatedAt' => $row['updated_at']);
    }
    // Who a request has reached is the server's own note (lib/request_access.php)
    if ($table === 'requests') unset($row['data']['access']);
    return array('id' => $row['id'], 'data' => $row['data'], '_order' => $row['sort_order'], 'updatedAt' => $row['updated_at']);
}

/** A new request's code from the server's counter: PREFIX-YYYY-N…, digits as many as the form sent. */
function data_assign_code($store, $code, $nowMs)
{
    if (!is_string($code) || !preg_match('/^(.+)-(\d{4})-(\d+)$/', $code, $m)) return $code;
    $year = (int) gmdate('Y', (int) floor($nowMs / 1000) + 7 * 3600);
    $number = $store->next_number(strtoupper($m[1]), $year);
    return $m[1] . '-' . $year . '-' . str_pad((string) $number, strlen($m[3]), '0', STR_PAD_LEFT);
}

/** The forms print the request number too (the web copied its guess into them): put $code where $guess is. */
function data_code_copies($after, $guess, $code)
{
    $copies = array('memo' => 'docNo', 'poRequest' => 'refNo', 'quotation' => 'docNo', 'vendorMaster' => 'docNo');
    foreach ($copies as $form => $field) {
        if (isset($after[$form][$field]) && $after[$form][$field] === $guess) $after[$form][$field] = $code;
    }
    return $after;
}

/** One /api/data call. $ctx: store, config, cookie (Cookie header), content_type, nowMs. Returns a reply array. */
function data_handle($method, $path, $query, $rawBody, $ctx)
{
    $store = $ctx['store'];
    $user = current_user(array('store' => $store, 'config' => $ctx['config'], 'cookie' => $ctx['cookie'], 'nowMs' => $ctx['nowMs']));
    if ($user === null) return reply(401, array('error' => 'กรุณาเข้าสู่ระบบ'));
    // Writes must be JSON: a form on another site cannot send that (with the SameSite cookie, no CSRF).
    // A DELETE has no body; another site cannot send one without a CORS preflight, which is refused.
    if ($method !== 'GET' && $method !== 'DELETE' && !is_json_type(isset($ctx['content_type']) ? $ctx['content_type'] : '')) {
        return reply(415, array('error' => 'Content-Type must be application/json'));
    }
    $collections = data_collections();

    if ($method === 'GET' && $path === '/api/data/changes') {
        $since = json_decode(isset($query['since']) ? (string) $query['since'] : '{}', true);
        if (!is_array($since)) $since = array();
        $changes = array();
        $clock = array();
        $deptByEmail = departments_by_email($store);
        foreach ($collections as $name => $table) {
            $from = isset($since[$name]) ? (int) $since[$name] : 0;
            $clock[$name] = $from;
            $out = array();
            foreach ($store->rows($table, $from) as $row) {
                $out[] = data_row_out($row, $user, $table, $deptByEmail);
                if ($row['updated_at'] > $clock[$name]) $clock[$name] = $row['updated_at'];
            }
            if ($out) $changes[$name] = $out;
        }
        return reply(200, array('changes' => (object) $changes, 'clock' => $clock, 'accessKey' => access_key($store, $user)));
    }

    if ($method === 'POST' && $path === '/api/data/seed') {
        if (empty($user['isAdmin'])) return reply(403, array('error' => 'สำหรับผู้ดูแลระบบ'));
        $body = json_body($rawBody);
        $marker = isset($body['marker']) && is_string($body['marker']) ? $body['marker'] : '';
        $seeds = isset($body['seeds']) && is_array($body['seeds']) ? $body['seeds'] : array();
        if ($marker === '') return reply(400, array('error' => 'marker is required'));
        if ($store->get('meta', $marker) !== null) return reply(200, array('seeded' => false));
        $start = isset($body['startOrder']) ? (float) $body['startOrder'] : 0.0;
        foreach ($seeds as $name => $items) {
            if (!isset($collections[$name]) || !is_array($items)) return reply(400, array('error' => 'unknown collection'));
            foreach (array_values($items) as $i => $item) {
                if (!is_array($item) || !isset($item['id']) || !is_string($item['id'])) return reply(400, array('error' => 'every item needs an id'));
                $store->put($collections[$name], array('id' => $item['id'], 'data' => $item, 'sort_order' => $start + $i));
            }
        }
        $store->put('meta', array('id' => $marker, 'data' => array('id' => $marker, 'seededAt' => gmdate('c', (int) floor($ctx['nowMs'] / 1000)))));
        return reply(200, array('seeded' => true));
    }

    if (!preg_match('#^/api/data/([A-Za-z]+)/([^/]{1,100})$#', $path, $m) || !isset($collections[$m[1]])) {
        return reply(404, array('error' => 'Not found'));
    }
    $table = $collections[$m[1]];
    $id = rawurldecode($m[2]);
    $current = $store->get($table, $id);
    $before = $current === null ? null : $current['data'];

    if ($method === 'DELETE') {
        if ($current === null) return reply(200, array('ok' => true));
        if (!data_can_write($table, $before, null, $user)) return reply(403, array('error' => 'ไม่มีสิทธิ์ลบรายการนี้'));
        $store->remove($table, $id);
        return reply(200, array('ok' => true));
    }

    if ($method === 'PUT') {
        $body = json_body($rawBody);
        if (!isset($body['data']) || !is_array($body['data'])) return reply(400, array('error' => 'data must be an object'));
        $after = $body['data'];
        $after['id'] = $id;
        if (!data_can_write($table, $before, $after, $user)) return reply(403, array('error' => 'ไม่มีสิทธิ์แก้ไขรายการนี้'));
        $expected = isset($body['expectedUpdatedAt']) ? (int) $body['expectedUpdatedAt'] : null;
        $renamed = null;
        if ($table === 'requests' && isset($after['code'])) {
            $guess = $after['code'];
            // A new request gets its number here; later edits keep the stored one (the web may still hold its guess)
            if ($current === null) $after['code'] = data_assign_code($store, $guess, $ctx['nowMs']);
            elseif (isset($before['code'])) $after['code'] = $before['code'];
            if ($after['code'] !== $guess) {
                $after = data_code_copies($after, $guess, $after['code']);
                if ($current === null) $renamed = array($guess, $after['code']);
            }
        }
        // A notification shows its request's number: the stored one, if the request is already here
        if ($table === 'notifications' && isset($after['requestId'], $after['requestCode']) && is_string($after['requestId'])) {
            $request = $store->get('requests', $after['requestId']);
            if ($request !== null && isset($request['data']['code'])) $after['requestCode'] = $request['data']['code'];
        }
        $sort = isset($body['_order']) && is_numeric($body['_order']) ? (float) $body['_order'] : ($current ? $current['sort_order'] : null);
        try {
            $row = $store->put($table, array('id' => $id, 'data' => $after, 'sort_order' => $sort), $expected);
        } catch (StoreConflict $e) {
            $now = $e->current === null ? null : data_row_out($e->current, $user, $table);
            return reply(409, array('error' => 'มีคนแก้ไขรายการนี้ไปก่อนแล้ว', 'current' => $now));
        }
        // An approved Vendor Master Request joins the vendor register. The approval is already saved:
        // a problem here must not make the web think it was not.
        if ($table === 'requests' && !empty($after['vendorMaster']) && rule_field($after, 'status') === 'approved' && rule_field($before, 'status') !== 'approved') {
            try {
                vendors_on_approved($store, $after);
            } catch (Throwable $e) {
                log_line('vendor register not updated: ' . get_class($e));
            }
        }
        // Notifications sent before their request arrived still hold the guess
        if ($renamed !== null) {
            foreach ($store->rows('notifications', 0) as $n) {
                $d = $n['data'];
                if (empty($n['deleted']) && isset($d['requestId'], $d['requestCode']) && $d['requestId'] === $id && $d['requestCode'] === $renamed[0]) {
                    $d['requestCode'] = $renamed[1];
                    $store->put('notifications', array('id' => $n['id'], 'data' => $d, 'sort_order' => $n['sort_order']));
                }
            }
        }
        return reply(200, array('row' => data_row_out($row, $user, $table)));
    }

    return reply(405, array('error' => 'Method not allowed'));
}
