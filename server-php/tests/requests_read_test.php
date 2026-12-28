<?php
// Reading a request's history, and the dashboard (lib/requests_api.php)

test('history: every round, without refused tries; admins see those too', function () {
    $w = rq_vendor_at(4);
    rq_act($w, 'acc', 'r1', 'return', array('comment' => 'x'));
    rq_act($w, 'a', 'r1', 'resubmit', array('comment' => 'y'));
    rq_act($w, 'b', 'r1', 'approve');
    $path = '/api/requests/r1/history';
    list($status, $body) = rq_call($w, 'a', 'GET', $path);
    eq($status, 200);
    eq(array_column($body['rows'], 'action'), array('submit', 'approve', 'approve', 'approve', 'return', 'resubmit'));
    eq(array_column($body['rows'], 'round'), array(1, 1, 1, 1, 1, 2));
    eq(array_column(rq_call($w, 'admin', 'GET', $path)[1]['rows'], 'action')[6], 'refused');
    foreach (array('b', 'dir', 'mate') as $who) eq(rq_call($w, $who, 'GET', $path)[0], 404, $who);
    eq(rq_call($w, 'admin', 'GET', '/api/requests/none/history')[0], 404);
    eq(rq_call($w, 'admin', 'POST', $path, array())[0], 405);
});

test('dashboard: directors and admins see where open requests wait, and nothing else about them', function () {
    $w = rq_vendor_at(3);
    rq_put($w, 'a', 'r2', rq_ticket(array('mate@x.co'), array('ticketCategory' => 'claim')));
    rq_put($w, 'a', 'r3', rq_ticket(array('mate@x.co')));
    rq_act($w, 'mate', 'r3', 'approve');
    $row = $w[0]->get('requests', 'r2');
    $w[0]->put('requests', array('id' => 'r4', 'data' => array('id' => 'r4', 'code' => 'E-1', 'title' => 'mail', 'status' => 'pending', 'currentStepIndex' => 1, 'createdAt' => '01.01.2027 09:00', 'email' => array('category' => 'renewal'),
        'steps' => array(array('status' => 'approved'), array('status' => 'pending', 'approverEmail' => '')))));
    foreach (array('dir', 'admin') as $who) {
        list($status, $body) = rq_call($w, $who, 'GET', '/api/dashboard');
        eq($status, 200, $who);
        $by = array_column($body['requests'], null, 'id');
        ksort($by);
        eq(array_keys($by), array('r1', 'r2', 'r4'), 'open ones only');
        foreach ($by as $r) eq(array_keys($r), array('id', 'code', 'title', 'status', 'step', 'departmentId', 'createdAt', 'stepSince', 'ticketCategory'));
        eq(array($by['r1']['departmentId'], $by['r1']['step'], $by['r1']['stepSince']), array('accounting_tax', 'เจ้าหน้าที่บัญชี', request_stamp(DA_T0 + 2000)));
        eq(array($by['r2']['departmentId'], $by['r2']['ticketCategory']), array('sales', 'claim'), 'by the person it waits on');
        eq(array($by['r4']['departmentId'], $by['r4']['ticketCategory'], $by['r4']['stepSince']), array(null, 'renewal', '01.01.2027 09:00'));
    }
    foreach (array('a', 'acc') as $who) eq(rq_call($w, $who, 'GET', '/api/dashboard')[0], 403, $who);
    eq(rq_call($w, null, 'GET', '/api/dashboard')[0], 401);
    eq(rq_call($w, 'dir', 'POST', '/api/dashboard', array())[0], 405);
    $e = $w[0]->get('employees', 'e-dir');
    $e['data']['role'] = 'admin';
    $w[0]->put('employees', $e);
    eq(rq_call($w, 'dir', 'GET', '/api/dashboard')[0], 200, 'the older name of the same role');
});
