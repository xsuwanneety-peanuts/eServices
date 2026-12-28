<?php
// tools/upgrade-requests.php: requests stored before the access rules (lib/requests_api.php, requests_upgrade)

test('upgrade: old requests get their access and files, once', function () {
    $s = memory_store();
    foreach (array('r1', 'r2') as $i => $id) {
        $r = ra_request();
        unset($r['access']);
        $r['id'] = $id;
        $r['attachments'] = array(array('id' => "rqf-$i", 'name' => 'x'), array('name' => 'name only'));
        $s->put('requests', array('id' => $id, 'data' => $r, 'sort_order' => 7.0));
        $s->put('files', array('id' => "rqf-$i", 'data' => array('ownerKind' => 'request', 'ownerId' => '', 'uploadedBy' => 'Req@x.co')));
    }
    $steps = $s->get('requests', 'r1')['data']['steps'];
    eq(requests_upgrade($s), array('requests' => 2, 'files' => 2, 'skipped' => 0, 'history' => 2, 'inPlace' => 0));
    $row = $s->get('requests', 'r1');
    eq(array($row['data']['steps'], $row['sort_order']), array($steps, 7.0), 'nothing else changes');
    eq($row['data']['access'], ra_request()['access']);
    eq($s->get('files', 'rqf-1')['data']['ownerId'], 'r2');
    $stamp = $row['updated_at'];
    eq(requests_upgrade($s), array('requests' => 0, 'files' => 0, 'skipped' => 0, 'history' => 0, 'inPlace' => 0));
    eq($s->get('requests', 'r1')['updated_at'], $stamp);
});

test('upgrade: a file its requester did not upload is left alone and counted', function () {
    $s = memory_store();
    $r = ra_request();
    $r['attachments'] = array(array('id' => 'theirs'), array('id' => 'gone'), array('id' => 'other'));
    $s->put('requests', array('id' => 'r1', 'data' => $r));
    $s->put('files', array('id' => 'theirs', 'data' => array('ownerKind' => 'request', 'ownerId' => '', 'uploadedBy' => 'b@x.co')));
    $s->put('files', array('id' => 'other', 'data' => array('ownerKind' => 'request', 'ownerId' => 'r9', 'uploadedBy' => 'req@x.co')));
    eq(requests_upgrade($s), array('requests' => 0, 'files' => 0, 'skipped' => 3, 'history' => 1, 'inPlace' => 0));
    eq($s->get('files', 'theirs')['data']['ownerId'], '');
    eq($s->get('files', 'other')['data']['ownerId'], 'r9');
});

/** Request $id as it was stored before 2026-12-28: no access, no history, no mark on what an admin signed. */
function up_old($w, $id)
{
    $row = $w[0]->get('requests', $id);
    unset($row['data']['access']);
    foreach ($row['data']['steps'] as $i => $s) unset($row['data']['steps'][$i]['inPlace'], $row['data']['steps'][$i]['inPlaceOf']);
    $w[0]->put('requests', $row);
    foreach ($w[0]->find('request_history', 'request_id', $id) as $h) $w[0]->remove('request_history', $h['id']);
}

test('upgrade: results from before the history are kept in it', function () {
    $w = rq_vendor_at(3);
    eq(rq_act($w, 'staff', 'r1', 'return', array('comment' => 'เลขผิด'), DA_T0 + 600000)[0], 200);
    up_old($w, 'r1');
    eq(requests_upgrade($w[0])['history'], 1);
    eq(requests_upgrade($w[0])['history'], 0, 'once');
    eq(rq_act($w, 'a', 'r1', 'resubmit', array('comment' => 'แก้แล้ว'), DA_T0 + 1200000)[0], 200);
    $h = rq_history($w, 'r1');
    eq(array_column($h, 'action'), array('submit', 'approve', 'approve', 'return', 'resubmit'));
    eq(array_column($h, 'round'), array(1, 1, 1, 1, 2));
    eq(array_column($h, 'byEmail'), array('a@x.co', 'head@x.co', 'comp@x.co', 'staff@x.co', 'a@x.co'));
    eq(array($h[3]['comment'], $h[3]['at'], $h[3]['stepTitle'], $h[3]['imported']), array('เลขผิด', request_stamp(DA_T0 + 600000), 'เจ้าหน้าที่บัญชี', true));
    eq($h[1]['record'], rq_record(1)['record']);
    ok(!isset($h[4]['imported']));
});

test('upgrade: run late, it still adds what came before the first new result, in order', function () {
    $w = rq_vendor_at(2);
    up_old($w, 'r1');
    eq(rq_act($w, 'admin', 'r1', 'approve', rq_record(2), DA_T0 + 600000)[0], 200);
    requests_upgrade($w[0]);
    $h = rq_history($w, 'r1');
    eq(array_column($h, 'action'), array('submit', 'approve', 'approve'));
    eq(array_column($h, 'stepIndex'), array(0, 1, 2));
});

test('upgrade: a ticket handed on, and one turned down', function () {
    $w = rq_vendor_at(4);
    eq(rq_act($w, 'acc', 'r1', 'decline', array('comment' => 'ไม่ใช้แล้ว'))[0], 200);
    up_old($w, 'r1');
    $row = $w[0]->get('requests', 'r1');
    $row['data']['steps'][3]['forwards'] = array(array('fromName' => 'S2', 'fromEmail' => 'staff2@x.co', 'toName' => 'STAFF', 'toEmail' => 'staff@x.co', 'reason' => 'ฝาก', 'at' => request_stamp(DA_T0 + 1000)));
    $w[0]->put('requests', $row);
    requests_upgrade($w[0]);
    $h = rq_history($w, 'r1');
    eq(array_column($h, 'action'), array('submit', 'approve', 'approve', 'forward', 'approve', 'decline'));
    eq(array($h[3]['byEmail'], $h[3]['comment'], $h[3]['record']['toEmail'], $h[5]['comment']), array('staff2@x.co', 'ฝาก', 'staff@x.co', 'ไม่ใช้แล้ว'));
});

test('upgrade: an old result an admin signed in someone\'s place brings nobody along', function () {
    $w = rq_world();
    $row = $w[0]->get('employees', 'e-it2');
    $row['data']['role'] = 'system_admin';
    $w[0]->put('employees', $row);
    $access = array('formId' => 'f-access', 'workflowId' => 'w-access', 'code' => 'REQ-2027-0001', 'title' => 't');
    $head = $w[0]->get('employees', 'eb');
    $head['data']['reportsToId'] = 'e-mate';
    $w[0]->put('employees', $head);
    eq(rq_put($w, 'b', 'r1', $access)[0], 200);
    eq(rq_act($w, 'it2', 'r1', 'return', array('comment' => 'x'))[0], 200);
    up_old($w, 'r1');
    eq(requests_upgrade($w[0])['inPlace'], 1);
    eq(rq_row($w, 'r1')['access']['emails'], array('mate@x.co'), 'the one it waited for');
    eq(da_ids(da_changes($w, 'a')[1], 'requests'), array());
    eq(rq_act($w, 'b', 'r1', 'resubmit')[0], 200);
    eq(rq_row($w, 'r1')['steps'][1]['approverEmail'], 'mate@x.co');
});
