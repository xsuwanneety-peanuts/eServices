<?php
// /api/data/* (lib/data_api.php): changes since, put, delete, seed, with the session user's rules

define('DA_T0', 1800000000000.0);

/** A store with two employees (a: it, b: hr) and an admin by ADMIN_EMAILS; returns array(store, config, cookies). */
function da_world()
{
    $clock = 1000;
    $store = memory_store(function () use (&$clock) {
        return $clock += 5;
    });
    $store->put('employees', array('id' => 'ea', 'data' => array('id' => 'ea', 'email' => 'a@x.co', 'name' => 'A', 'role' => 'employee', 'departmentId' => 'it')));
    $store->put('employees', array('id' => 'eb', 'data' => array('id' => 'eb', 'email' => 'b@x.co', 'name' => 'B', 'role' => 'employee', 'departmentId' => 'hr')));
    $config = array('ADMIN_EMAILS' => 'boss@x.co', 'REMEMBER_DAYS' => '30', 'POLL_SECONDS' => '12');
    $cookies = array();
    foreach (array('a' => 'a@x.co', 'b' => 'b@x.co', 'admin' => 'boss@x.co') as $k => $email) {
        $set = session_open($store, $config, $email, false, DA_T0);
        $cookies[$k] = explode(';', $set)[0];
    }
    return array($store, $config, $cookies);
}

function da_call($world, $who, $method, $path, $body = null, $query = array())
{
    list($store, $config, $cookies) = $world;
    $ctx = array('store' => $store, 'config' => $config, 'cookie' => $who === null ? '' : $cookies[$who], 'content_type' => 'application/json', 'nowMs' => DA_T0 + 1000);
    $reply = data_handle($method, $path, $query, $body === null ? '' : json_encode($body), $ctx);
    return array($reply[0], json_decode($reply[2], true));
}

function da_changes($world, $who, $since = array())
{
    return da_call($world, $who, 'GET', '/api/data/changes', null, array('since' => json_encode($since)));
}

function da_ids($body, $collection)
{
    $ids = array();
    foreach (isset($body['changes'][$collection]) ? $body['changes'][$collection] : array() as $row) {
        if (empty($row['deleted'])) $ids[] = $row['id'];
    }
    return $ids;
}

test('data: changes needs a session', function () {
    $w = da_world();
    eq(da_changes($w, null)[0], 401);
});

test('data: changes returns rows since clock', function () {
    $w = da_world();
    da_call($w, 'a', 'PUT', '/api/data/teamTasks/t1', array('data' => array('id' => 't1', 'departmentId' => 'it', 'createdBy' => 'a@x.co', 'title' => 'x'), '_order' => 3));
    list($status, $body) = da_changes($w, 'b');
    eq($status, 200);
    eq(da_ids($body, 'teamTasks'), array('t1'));
    eq((float) $body['changes']['teamTasks'][0]['_order'], 3.0);
    eq($body['changes']['teamTasks'][0]['data']['title'], 'x');
    list(, $again) = da_changes($w, 'b', $body['clock']);
    eq(da_ids($again, 'teamTasks'), array(), 'nothing new since the clock');
});

test('data: deletes reach other users', function () {
    $w = da_world();
    da_call($w, 'a', 'PUT', '/api/data/teamTasks/t1', array('data' => array('id' => 't1', 'departmentId' => 'it', 'createdBy' => 'a@x.co')));
    list(, $first) = da_changes($w, 'b');
    eq(da_call($w, 'admin', 'DELETE', '/api/data/teamTasks/t1')[0], 200);
    list(, $after) = da_changes($w, 'b', $first['clock']);
    eq($after['changes']['teamTasks'][0], array('id' => 't1', 'deleted' => true, 'updatedAt' => $after['changes']['teamTasks'][0]['updatedAt']));
});

test('data: drafts only for owner', function () {
    $w = da_world();
    eq(da_call($w, 'a', 'PUT', '/api/data/requestDrafts/d1', array('data' => array('id' => 'd1', 'createdBy' => 'a@x.co')))[0], 200);
    list(, $mine) = da_changes($w, 'a');
    list(, $theirs) = da_changes($w, 'b');
    eq(da_ids($mine, 'requestDrafts'), array('d1'));
    eq(da_ids($theirs, 'requestDrafts'), array(), 'b never sees a');
    eq(da_call($w, 'b', 'DELETE', '/api/data/requestDrafts/d1')[0], 403);
});

test('data: department article hidden', function () {
    $w = da_world();
    da_call($w, 'b', 'PUT', '/api/data/kbArticles/k1', array('data' => array('id' => 'k1', 'createdBy' => 'b@x.co', 'visibility' => 'department', 'visibleDepartmentId' => 'hr', 'sharedWith' => array())));
    list(, $a) = da_changes($w, 'a');
    eq(da_ids($a, 'kbArticles'), array());
});

test('data: put forbidden by rule is 403', function () {
    $w = da_world();
    eq(da_call($w, 'a', 'PUT', '/api/data/employees/ea', array('data' => array('id' => 'ea', 'email' => 'a@x.co', 'role' => 'system_admin')))[0], 403);
});

test('data: conflict returns 409', function () {
    $w = da_world();
    $task = array('id' => 't1', 'departmentId' => 'it', 'createdBy' => 'a@x.co');
    list(, $put) = da_call($w, 'a', 'PUT', '/api/data/teamTasks/t1', array('data' => $task + array('title' => 'one')));
    $stamp = $put['row']['updatedAt'];
    eq(da_call($w, 'admin', 'PUT', '/api/data/teamTasks/t1', array('data' => $task + array('title' => 'two'), 'expectedUpdatedAt' => $stamp))[0], 200);
    list($status, $body) = da_call($w, 'a', 'PUT', '/api/data/teamTasks/t1', array('data' => $task + array('title' => 'three'), 'expectedUpdatedAt' => $stamp));
    eq($status, 409);
    eq($body['current']['data']['title'], 'two');
});

test('data: unknown collection 404', function () {
    $w = da_world();
    eq(da_call($w, 'admin', 'PUT', '/api/data/sessions/x', array('data' => array('id' => 'x')))[0], 404);
    eq(da_call($w, 'admin', 'GET', '/api/data/other')[0], 404);
});

test('data: id in the path wins over the body', function () {
    $w = rq_world();
    list(, $body) = rq_put($w, 'a', 'r9', rq_vendor(array('id' => 'other')));
    eq($body['row']['id'], 'r9');
    eq($body['row']['data']['id'], 'r9');
});

test('data: new request gets server code', function () {
    $w = rq_world();
    list($store) = $w;
    $store->next_number('VMR', 2027);
    list(, $one) = rq_put($w, 'a', 'r1', rq_vendor(array('code' => 'VMR-2027-00002')));
    list(, $two) = rq_put($w, 'b', 'r2', rq_vendor(array('code' => 'VMR-2027-00002')));
    eq($one['row']['data']['code'], 'VMR-2027-00002');
    eq($two['row']['data']['code'], 'VMR-2027-00003', 'same guess, next number');
});

test('data: codes continue after import', function () {
    $w = rq_world();
    list($store) = $w;
    for ($i = 0; $i < 7; $i++) $store->next_number('MEMO', 2027);
    list(, $body) = rq_put($w, 'a', 'r1', rq_memo(array('mate@x.co', 'dir@x.co'), array('code' => 'MEMO-2027-0001')));
    eq($body['row']['data']['code'], 'MEMO-2027-0008', 'digits kept (4)');
});

test('data: seed only once', function () {
    $w = da_world();
    $seed = array('marker' => 'vendor', 'startOrder' => 1500, 'seeds' => array('menuPermissions' => array(array('id' => 'f1', 'label' => 'Vendor')), 'workflows' => array(array('id' => 'w1'))));
    eq(da_call($w, 'a', 'POST', '/api/data/seed', $seed)[0], 403, 'admins only');
    list($s1, $b1) = da_call($w, 'admin', 'POST', '/api/data/seed', $seed);
    eq(array($s1, $b1), array(200, array('seeded' => true)));
    eq(da_call($w, 'admin', 'POST', '/api/data/seed', $seed)[1], array('seeded' => false));
    list(, $c) = da_changes($w, 'a');
    eq(da_ids($c, 'menuPermissions'), array('f1'));
    eq((float) $c['changes']['menuPermissions'][0]['_order'], 1500.0);
});

test('data: put needs json and a data object', function () {
    $w = da_world();
    eq(da_call($w, 'a', 'PUT', '/api/data/requests/r1', array('nope' => 1))[0], 400);
});

test('data: writes need a json content type', function () {
    list($store, $config, $cookies) = da_world();
    $ctx = array('store' => $store, 'config' => $config, 'cookie' => $cookies['a'], 'nowMs' => DA_T0, 'content_type' => 'application/x-www-form-urlencoded');
    $body = json_encode(array('data' => array('id' => 't1', 'departmentId' => 'it', 'createdBy' => 'a@x.co')));
    $reply = data_handle('PUT', '/api/data/teamTasks/t1', array(), $body, $ctx);
    eq($reply[0], 415);
    $ctx['content_type'] = 'application/json; charset=utf-8';
    eq(data_handle('PUT', '/api/data/teamTasks/t1', array(), $body, $ctx)[0], 200);
});

test('data: every standard form prints the number the server gave', function () {
    $w = rq_world();
    list($store) = $w;
    $forms = array('memo' => array('memo', 'docNo'), 'po_request' => array('poRequest', 'refNo'), 'quotation' => array('quotation', 'docNo'), 'vendor_master' => array('vendorMaster', 'docNo'));
    foreach ($forms as $template => $f) {
        $store->put('menu_permissions', array('id' => "x-$template", 'data' => array('template' => $template, 'workflowId' => "wx-$template")));
        $store->put('workflows', array('id' => "wx-$template", 'data' => array('steps' => array(array('title' => 'r', 'approverType' => 'requester'), array('title' => 'h', 'approverType' => 'reports_to')))));
        list(, $body) = rq_put($w, 'a', "r-$template", array('code' => 'X-2027-00009', 'formId' => "x-$template", 'workflowId' => "wx-$template", $f[0] => array($f[1] => 'X-2027-00009', 'name' => 'x')));
        $d = $body['row']['data'];
        ok($d['code'] !== 'X-2027-00009', 'a new number');
        eq($d[$f[0]][$f[1]], $d['code'], $template);
        eq($d[$f[0]]['name'], 'x', 'other fields untouched');
    }
});

// ---- found in the final review

test('data: a delete from the web needs no Content-Type (it has no body)', function () {
    $w = da_world();
    list($store, $config, $cookies) = $w;
    da_call($w, 'a', 'PUT', '/api/data/requestDrafts/d1', array('data' => array('id' => 'd1', 'ownerEmail' => 'a@x.co', 'state' => '{}')));
    $ctx = array('store' => $store, 'config' => $config, 'cookie' => $cookies['a'], 'content_type' => '', 'nowMs' => DA_T0 + 2000);
    $reply = data_handle('DELETE', '/api/data/requestDrafts/d1', array(), '', $ctx);
    eq($reply[0], 200);
});
