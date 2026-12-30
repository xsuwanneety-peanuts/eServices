<?php
// What happens to a request after it is sent: POST /api/requests/{id}/actions (lib/requests_api.php)

function rq_call($w, $who, $method, $path, $body = null, $nowMs = null, $type = 'application/json')
{
    list($store, $config, $cookies) = $w;
    $reply = requests_handle($method, $path, array(), $body === null ? '' : json_encode($body), array(
        'store' => $store, 'config' => $config, 'cookie' => $who === null ? '' : $cookies[$who], 'content_type' => $type,
        'nowMs' => $nowMs === null ? DA_T0 + 2000 : $nowMs,
    ));
    return array($reply[0], json_decode($reply[2], true));
}

/** $who presses $action on what is on their screen now; $extra overrides anything sent. */
function rq_act($w, $who, $id, $action, $extra = array(), $nowMs = null)
{
    $row = $w[0]->get('requests', $id);
    return rq_call($w, $who, 'POST', "/api/requests/$id/actions", array_merge(array(
        'action' => $action, 'stepIndex' => $row['data']['currentStepIndex'], 'expectedUpdatedAt' => $row['updated_at'],
    ), $extra), $nowMs);
}

/** What each step of the Vendor flow records. */
function rq_record($step)
{
    $records = array(
        1 => array('headCheck' => array('results' => array('x' => 'complete'), 'remark' => '')),
        2 => array('compliance' => array('related' => false, 'detail' => '')),
        3 => array('review' => array('checks' => array(), 'setup' => array('vendorCode' => 'C01N0009', 'status' => 'Active'))),
    );
    return isset($records[$step]) ? array('record' => $records[$step]) : array();
}

/** A Vendor request by a@ approved up to (not including) step $step. */
function rq_vendor_at($step)
{
    $w = rq_world();
    rq_put($w, 'a', 'r1', rq_vendor());
    foreach (array(1 => 'head', 2 => 'comp', 3 => 'staff', 4 => 'acc') as $i => $who) {
        if ($i >= $step) break;
        list($status, $body) = rq_act($w, $who, 'r1', 'approve', rq_record($i));
        eq($status, 200, "setup step $i " . json_encode($body, JSON_UNESCAPED_UNICODE));
    }
    return $w;
}

test('actions: a Vendor request from start to finish', function () {
    $w = rq_vendor_at(1);
    $walk = array(
        // step, who, the step it goes to, who is told
        array(1, 'head', 2, null, array('head@x.co'), array('compliance_legal')),
        array(2, 'comp', 3, null, array('comp@x.co', 'head@x.co'), array('accounting_tax', 'compliance_legal')),
        array(3, 'staff', 4, 'acc@x.co', array('acc@x.co', 'comp@x.co', 'head@x.co', 'staff@x.co'), array('accounting_tax', 'compliance_legal')),
    );
    foreach ($walk as $i => $s) {
        list($status, $body) = rq_act($w, $s[1], 'r1', 'approve', rq_record($s[0]) + array('comment' => 'ok', 'texts' => array('details' => "d{$s[0]}")));
        eq($status, 200, $s[1]);
        ok(!isset($body['row']['data']['access']));
        $d = rq_row($w, 'r1');
        eq(array($d['status'], $d['currentStepIndex'], $d['details']), array('in_review', $s[2], "d{$s[0]}"), "after {$s[1]}");
        $signed = $d['steps'][$s[0]];
        eq(array($signed['status'], $signed['approverEmail'], $signed['approverName'], $signed['timestamp'], $signed['comment']), array('approved', "{$s[1]}@x.co", strtoupper($s[1]), request_stamp(DA_T0 + 2000), 'ok'));
        eq($d['steps'][$s[2]]['status'], 'pending');
        eq($d['access'], array('emails' => $s[4], 'departments' => $s[5]));
        eq(array_column(rq_notes($w, 'r1', 'approval', true), 'recipientEmail'), $s[3] === null ? array() : array($s[3]));
        eq(count(rq_history($w, 'r1')), $i + 2);
    }
    eq($w[0]->get('vendors', 'supplier:C01N0009'), null, 'not in the register before the last signature');
    list($status) = rq_act($w, 'acc', 'r1', 'approve');
    eq($status, 200);
    $d = rq_row($w, 'r1');
    eq(array($d['status'], $d['currentStepIndex'], $d['steps'][4]['status'], $d['steps'][4]['approverEmail']), array('approved', 4, 'approved', 'acc@x.co'));
    eq($w[0]->get('vendors', 'supplier:C01N0009')['data']['requestCode'], $d['code']);
    eq(rq_notes($w, 'r1', 'approval', true), array(), 'no alert left open');
    $done = rq_notes($w, 'r1', 'completed');
    eq(array(count($done), $done[0]['recipientEmail'], $done[0]['stepTitle']), array(1, 'a@x.co', 'อนุมัติเรียบร้อย · Vendor Code: C01N0009'));
    $last = rq_history($w, 'r1', 'approve')[2];
    eq(array($last['stepTitle'], $last['record']['review']['setup']['vendorCode']), array('เจ้าหน้าที่บัญชี', 'C01N0009'));
});

test('actions: sent back by Accounting and sent again: head first, Compliance skipped, round 1 kept', function () {
    $w = rq_vendor_at(4);
    list($status) = rq_act($w, 'acc', 'r1', 'return', array('comment' => 'เลขบัญชีผิด'));
    eq($status, 200);
    $d = rq_row($w, 'r1');
    eq(array($d['status'], $d['steps'][4]['status'], $d['steps'][4]['comment']), array('returned', 'rejected', 'ตีกลับ: เลขบัญชีผิด'));
    list($status, $body) = rq_act($w, 'a', 'r1', 'resubmit', array(
        'comment' => 'แก้แล้ว', 'texts' => array('title' => 'ใหม่', 'details' => 'd2'),
        'form' => array('vendorMaster' => array('nameTh' => 'ชื่อใหม่', 'docNo' => 'X', 'review' => array('forged' => 1), 'compliance' => array('forged' => 1))),
    ));
    eq($status, 200, json_encode($body, JSON_UNESCAPED_UNICODE));
    $d = rq_row($w, 'r1');
    eq(array($d['status'], $d['currentStepIndex'], $d['title'], $d['details']), array('in_review', 1, 'ใหม่', 'd2'));
    eq(array_column($d['steps'], 'status'), array('approved', 'pending', 'approved', 'waiting', 'waiting'));
    $vm = $d['vendorMaster'];
    eq(array($vm['nameTh'], $vm['docNo'], $vm['requestedBy'], $vm['compliance']), array('ชื่อใหม่', $d['code'], 'A', rq_record(2)['record']['compliance']));
    ok(!isset($vm['headCheck']) && !isset($vm['review']), 'head and Accounting check again');
    ok(strpos($d['steps'][0]['comment'], 'ส่งใหม่ ') !== false && strpos($d['steps'][0]['comment'], ': แก้แล้ว') !== false);
    eq(array_column(rq_notes($w, 'r1', 'approval', true), 'recipientEmail'), array('head@x.co'));
    eq(rq_act($w, 'head', 'r1', 'approve', rq_record(1))[0], 200);
    eq(rq_row($w, 'r1')['currentStepIndex'], 3, 'Compliance passed already');
    $h = rq_history($w, 'r1');
    eq(array_column($h, 'action'), array('submit', 'approve', 'approve', 'approve', 'return', 'resubmit', 'approve'));
    eq(array_column($h, 'round'), array(1, 1, 1, 1, 1, 2, 2));
    eq($h[3]['record']['review']['setup']['vendorCode'], 'C01N0009', 'round 1 still readable');
});

test('actions: the head only reads and decides; the steps after still record theirs', function () {
    $w = rq_vendor_at(1);
    eq(rq_act($w, 'head', 'r1', 'return')[0], 400, 'a return needs its reason');
    list($status, $body) = rq_act($w, 'head', 'r1', 'approve', array('comment' => 'เห็นชอบ'));
    eq($status, 200, json_encode($body, JSON_UNESCAPED_UNICODE));
    $d = rq_row($w, 'r1');
    eq(array($d['currentStepIndex'], $d['steps'][1]['status'], isset($d['vendorMaster']['headCheck'])), array(2, 'approved', false));
    eq(rq_act($w, 'comp', 'r1', 'approve')[0], 400, 'Compliance has to answer');
    // A page opened before this still sends its ticks
    $w = rq_vendor_at(1);
    eq(rq_act($w, 'head', 'r1', 'approve', rq_record(1))[0], 200);
});

test('actions: the head of accounting sends it back to the one who keyed it in, not the team', function () {
    $w = rq_vendor_at(4);
    eq(rq_act($w, 'acc', 'r1', 'return_to_step', array('comment' => 'รหัสผิด'))[0], 200);
    $d = rq_row($w, 'r1');
    eq(array($d['status'], $d['currentStepIndex'], $d['steps'][3]['status'], $d['steps'][3]['approverEmail'], $d['steps'][4]['status']), array('in_review', 3, 'pending', 'staff@x.co', 'waiting'));
    eq(array_column(rq_notes($w, 'r1', 'approval', true), 'recipientEmail'), array('staff@x.co'));
    eq(rq_act($w, 'staff2', 'r1', 'approve', rq_record(3))[1]['reason'], 'not_yours');
    eq(rq_act($w, 'staff', 'r1', 'approve', rq_record(3))[0], 200);
    eq(rq_act($w, 'acc', 'r1', 'decline', array('comment' => 'ไม่ซื้อ'))[0], 200);
    $d = rq_row($w, 'r1');
    eq(array($d['status'], $d['steps'][4]['comment']), array('rejected', 'ไม่อนุมัติ: ไม่ซื้อ'));
    eq($w[0]->get('vendors', 'supplier:C01N0009'), null);
});

test('actions: only the last Vendor step turns down for good or sends back to the maker', function () {
    $w = rq_vendor_at(3);
    foreach (array('decline', 'return_to_step') as $action) eq(rq_act($w, 'staff', 'r1', $action, array('comment' => 'x'))[0], 400, $action);
});

test('actions: handing a ticket on', function () {
    $w = rq_world();
    rq_put($w, 'a', 'r1', rq_ticket(array('mate@x.co')));
    eq(rq_act($w, 'mate', 'r1', 'forward', array('toEmployeeId' => 'e-off', 'comment' => 'x'))[0], 400, 'switched off');
    eq(rq_act($w, 'mate', 'r1', 'forward', array('toEmployeeId' => 'e-dir', 'comment' => 'ฝากด้วย'))[0], 200);
    $step = rq_row($w, 'r1')['steps'][1];
    eq(array($step['approverEmail'], $step['status'], $step['forwards'][0]['fromEmail'], $step['forwards'][0]['reason']), array('dir@x.co', 'pending', 'mate@x.co', 'ฝากด้วย'));
    foreach (array('mate', 'dir') as $who) eq(da_ids(da_changes($w, $who)[1], 'requests'), array('r1'), $who);
    eq(array_column(rq_notes($w, 'r1', 'approval', true), 'recipientEmail'), array('dir@x.co'));
    eq(rq_act($w, 'mate', 'r1', 'approve')[1]['reason'], 'not_yours', 'no longer theirs');
    rq_put($w, 'a', 'r2', rq_memo(array('mate@x.co', 'dir@x.co')));
    eq(rq_act($w, 'mate', 'r2', 'forward', array('toEmployeeId' => 'e-dir', 'comment' => 'x'))[0], 400, 'a memo keeps its approvers');
});

test('actions: IT work and acceptance, the requester accepting their own', function () {
    $w = rq_world();
    rq_put($w, 'a', 'r1', array('code' => 'ITR-2027-00001', 'title' => 't', 'formId' => 'f-it', 'workflowId' => 'w-it', 'itRequest' => array('symptom' => 's')));
    eq(rq_act($w, 'head', 'r1', 'approve')[0], 200);
    eq(rq_act($w, 'it2', 'r1', 'approve')[0], 400, 'the work record is missing');
    eq(rq_act($w, 'it2', 'r1', 'approve', array('record' => array('work' => array('result' => 'done'))))[0], 200);
    eq(rq_act($w, 'a', 'r1', 'approve', array('record' => array('acceptance' => array('ok' => true))))[0], 200);
    $d = rq_row($w, 'r1');
    eq(array($d['status'], $d['itRequest']), array('approved', array('symptom' => 's', 'work' => array('result' => 'done'), 'acceptance' => array('ok' => true))));
    eq(rq_notes($w, 'r1', 'completed'), array(), 'they closed it themselves');
});

test('actions: who may decide, and when', function () {
    // who => result while open at the head's step, while returned, when finished
    $sees = array('head' => array(200, 409, 409), 'a' => array(403, 409, 409), 'admin' => array(200, 409, 409));
    $hidden = array('mate' => 404, 'dir' => 404, 'b' => 404, 'comp' => 404, 'acc' => 404);
    foreach (array('approve', 'return') as $action) {
        foreach (array('open', 'returned', 'approved', 'rejected') as $state) {
            foreach (array_merge(array_keys($sees), array_keys($hidden)) as $who) {
                $w = rq_vendor_at(1);
                if ($state !== 'open') {
                    $row = $w[0]->get('requests', 'r1');
                    $row['data']['status'] = $state;
                    $row['data']['steps'][1]['status'] = $state === 'approved' ? 'approved' : 'rejected';
                    $w[0]->put('requests', $row);
                }
                $before = rq_row($w, 'r1');
                list($status) = rq_act($w, $who, 'r1', $action, rq_record(1) + array('comment' => 'x'));
                $want = isset($hidden[$who]) ? 404 : $sees[$who][$state === 'open' ? 0 : ($state === 'returned' ? 1 : 2)];
                eq($status, $want, "$who $action $state");
                if ($want !== 200) {
                    eq(rq_row($w, 'r1'), $before, "$who $action $state changes nothing");
                    eq(count(rq_history($w, 'r1', 'refused')), 1, "$who $action $state is on record");
                }
            }
        }
    }
});

test('actions: nobody passes the duty rules, admins included', function () {
    $w = rq_world();
    rq_put($w, 'admin', 'r1', rq_vendor());
    list($status, $body) = rq_act($w, 'admin', 'r1', 'approve', rq_record(1));
    eq(array($status, $body['reason']), array(403, 'self'));
    $w = rq_vendor_at(3);
    list($status, $body) = rq_act($w, 'acc', 'r1', 'approve', rq_record(3));
    eq(array($status, $body['reason']), array(403, 'duty'), 'the head of accounting does not key it in');
    eq(rq_act($w, 'admin', 'r1', 'approve', rq_record(3))[0], 200);
    list($status, $body) = rq_act($w, 'admin', 'r1', 'approve');
    eq(array($status, $body['reason']), array(403, 'duty'), 'nor does the admin who keyed it in approve it');
});

test('actions: an admin in someone\'s place signs with their own name and brings nobody along', function () {
    $w = rq_world();
    $row = $w[0]->get('employees', 'e-it2');
    $row['data']['role'] = 'system_admin';
    $w[0]->put('employees', $row);
    rq_put($w, 'b', 'r1', rq_memo(array('mate@x.co', 'dir@x.co')));
    eq(rq_act($w, 'it2', 'r1', 'approve')[0], 200);
    eq(rq_row($w, 'r1')['steps'][1]['approverEmail'], 'it2@x.co');
    eq(rq_act($w, 'dir', 'r1', 'progress_add', array('text' => 'x'))[0], 200);
    eq(rq_act($w, 'dir', 'r1', 'approve')[0], 200);
    ok(!in_array('it2@x.co', rq_row($w, 'r1')['access']['emails'], true), 'not later either');
    eq(da_ids(da_changes($w, 'a')[1], 'requests'), array(), 'the admin\'s department sees nothing');
});

test('actions: sent back by an admin in someone\'s place, it returns to that person', function () {
    $w = rq_world();
    $row = $w[0]->get('employees', 'e-it2');
    $row['data']['role'] = 'system_admin';
    $w[0]->put('employees', $row);
    $again = function ($id, $who) use ($w) {
        eq(rq_act($w, 'it2', $id, 'return', array('comment' => 'แก้ชื่อ'))[0], 200);
        eq(rq_act($w, $who, $id, 'resubmit')[0], 200);
        return rq_row($w, $id);
    };
    rq_put($w, 'b', 'r1', rq_memo(array('mate@x.co', 'dir@x.co')));
    $d = $again('r1', 'b');
    eq(array($d['steps'][1]['approverEmail'], $d['steps'][1]['approverName'], $d['steps'][1]['comment']), array('mate@x.co', 'MATE', 'ตีกลับครั้งก่อน: แก้ชื่อ'));
    ok(!isset($d['steps'][1]['inPlace']) && !isset($d['steps'][1]['inPlaceOf']));
    ok(!in_array('it2@x.co', $d['access']['emails'], true));
    eq(da_ids(da_changes($w, 'a')[1], 'requests'), array(), 'the admin\'s department sees nothing');
    eq(array_column(rq_notes($w, 'r1', 'approval', true), 'recipientEmail'), array('mate@x.co'));
    eq(rq_act($w, 'mate', 'r1', 'approve')[0], 200);
    // A step open to a team goes back to the team
    rq_put($w, 'a', 'r2', rq_vendor());
    $row = $w[0]->get('workflows', 'w-vendor');
    unset($row['data']['resubmitFromFirstApprover']);
    $w[0]->put('workflows', $row);
    eq(rq_act($w, 'head', 'r2', 'approve', rq_record(1))[0], 200);
    $d = $again('r2', 'a');
    eq(array($d['steps'][2]['approverEmail'], $d['steps'][2]['approverDepartmentId']), array('', 'compliance_legal'));
    eq(rq_act($w, 'comp', 'r2', 'approve', rq_record(2))[0], 200);
});

test('actions: two teammates approve at once: one result', function () {
    $w = rq_vendor_at(3);
    $seen = array('stepIndex' => 3, 'expectedUpdatedAt' => $w[0]->get('requests', 'r1')['updated_at']);
    $first = rq_act($w, 'staff', 'r1', 'approve', $seen + rq_record(3));
    $second = rq_act($w, 'staff2', 'r1', 'approve', $seen + rq_record(3));
    eq($first[0], 200);
    eq(array($second[0], $second[1]['reason']), array(409, 'decided'));
    eq($second[1]['current']['data']['currentStepIndex'], 4, 'shown as it is now');
    eq(count(rq_history($w, 'r1', 'approve')), 3);
    eq(count(rq_notes($w, 'r1', 'approval', true)), 1);
});

test('actions: the same click twice within a minute alerts nobody', function () {
    $w = rq_vendor_at(3);
    $seen = array('stepIndex' => 3, 'expectedUpdatedAt' => $w[0]->get('requests', 'r1')['updated_at']) + rq_record(3);
    eq(rq_act($w, 'staff', 'r1', 'approve', $seen)[0], 200);
    eq(rq_act($w, 'staff', 'r1', 'approve', $seen, DA_T0 + 61000)[1]['reason'], 'decided');
    eq(array(count(rq_history($w, 'r1', 'refused')), count(rq_notes($w, 'r1', 'blocked'))), array(0, 0));
    eq(rq_act($w, 'staff', 'r1', 'approve', $seen, DA_T0 + 63000)[1]['reason'], 'decided');
    eq(array(count(rq_history($w, 'r1', 'refused')), count(rq_notes($w, 'r1', 'blocked'))), array(1, 1), 'later it is a try to change the result');
});

test('actions: a refused try is recorded and the head of accounting is told once', function () {
    $w = rq_vendor_at(1);
    $before = $w[0]->get('requests', 'r1');
    eq(rq_act($w, 'b', 'r1', 'approve')[0], 404);
    eq(rq_act($w, 'b', 'r1', 'approve')[0], 404);
    eq(rq_act($w, 'b', 'r1', 'approve', array('stepIndex' => 77), DA_T0 + 200000)[0], 404, 'a made-up step');
    eq(rq_call($w, 'b', 'POST', '/api/requests/r1/actions', array('action' => 'approve'), DA_T0 + 200000)[0], 404, 'or none');
    eq($w[0]->get('requests', 'r1'), $before);
    $n = rq_notes($w, 'r1', 'blocked');
    eq(array(count($n), $n[0]['recipientEmail']), array(1, 'acc@x.co'));
    ok(strpos($n[0]['stepTitle'], 'หัวหน้าแผนก') !== false && strpos($n[0]['senderName'], 'B') !== false);
    eq(count(rq_history($w, 'r1', 'refused')), 2, 'once a minute');
    rq_put($w, 'a', 'r2', rq_memo(array('mate@x.co', 'dir@x.co')));
    eq(rq_act($w, 'b', 'r2', 'approve')[0], 404);
    eq(array(count(rq_history($w, 'r2', 'refused')), count(rq_notes($w, 'r2', 'blocked'))), array(1, 0), 'other forms: on record only');
});

test('actions: a stale copy is 409 stale and not an attempt', function () {
    $w = rq_vendor_at(1);
    $seen = array('expectedUpdatedAt' => $w[0]->get('requests', 'r1')['updated_at']) + rq_record(1);
    eq(rq_act($w, 'head', 'r1', 'progress_add', array('text' => 'กำลังดู'))[0], 200);
    list($status, $body) = rq_act($w, 'head', 'r1', 'approve', $seen);
    eq(array($status, $body['reason'], $body['current']['data']['progressUpdates'][0]['text']), array(409, 'stale', 'กำลังดู'));
    eq(rq_history($w, 'r1', 'refused'), array());
    eq(rq_act($w, 'head', 'r1', 'approve', array('expectedUpdatedAt' => null) + rq_record(1))[0], 400, 'the version must be sent');
});

test('actions: record outside the step is refused', function () {
    $w = rq_vendor_at(2);
    foreach (array(
        'someone else\'s part' => rq_record(3), 'one too many' => array('record' => rq_record(2)['record'] + rq_record(3)['record']),
        'the requester\'s data' => array('record' => array('bankAccountNo' => '1')), 'nothing' => array(), 'not an object' => array('record' => array('compliance' => 'x')),
    ) as $label => $extra) eq(rq_act($w, 'comp', 'r1', 'approve', $extra)[0], 400, $label);
    $w = rq_vendor_at(4);
    eq(rq_act($w, 'acc', 'r1', 'approve', rq_record(3))[0], 400, 'a step that records nothing');
    eq(rq_act($w, 'acc', 'r1', 'return', rq_record(3) + array('comment' => 'x'))[0], 400);
});

test('actions: texts only come along with something recorded', function () {
    $w = rq_world();
    rq_put($w, 'a', 'r1', rq_memo(array('mate@x.co', 'dir@x.co')));
    eq(rq_act($w, 'mate', 'r1', 'approve', array('texts' => array('title' => 'แก้', 'details' => 'แก้')))[0], 200);
    eq(array(rq_row($w, 'r1')['title'], rq_row($w, 'r1')['details']), array('เรื่อง', ''));
    $w = rq_vendor_at(1);
    rq_act($w, 'head', 'r1', 'approve', rq_record(1) + array('texts' => array('title' => 'แก้', 'details' => 'd9')));
    eq(array(rq_row($w, 'r1')['title'], rq_row($w, 'r1')['details']), array('สร้างผู้ขาย: ทดสอบ', 'd9'), 'the title is the requester\'s');
});

test('actions: a reason is needed to send back or turn down', function () {
    $w = rq_vendor_at(4);
    foreach (array('return', 'return_to_step', 'decline') as $action) eq(rq_act($w, 'acc', 'r1', $action, array('comment' => ' '))[0], 400, $action);
});

test('actions: only the requester sends again, only when sent back', function () {
    $w = rq_vendor_at(1);
    $send = array('texts' => array('title' => 'x', 'details' => 'x'), 'form' => array('vendorMaster' => array('nameTh' => 'x')));
    eq(rq_act($w, 'a', 'r1', 'resubmit', $send)[0], 409, 'still open');
    rq_act($w, 'head', 'r1', 'return', array('comment' => 'x'));
    foreach (array('head' => 403, 'admin' => 403, 'b' => 404) as $who => $want) eq(rq_act($w, $who, 'r1', 'resubmit', $send)[0], $want, $who);
    eq(rq_act($w, 'a', 'r1', 'resubmit', array('form' => array('memo' => array('to' => 'x'))) + $send)[0], 400, 'another form\'s data');
    eq(rq_act($w, 'a', 'r1', 'resubmit', $send)[0], 200);
    eq(rq_row($w, 'r1')['steps'][1]['status'], 'pending');
});

test('actions: files changed when sending again', function () {
    $w = rq_world();
    foreach (array('rqf-1' => 'a@x.co', 'rqf-2' => 'a@x.co', 'rqf-3' => 'b@x.co') as $id => $by) $w[0]->put('files', array('id' => $id, 'data' => array('ownerKind' => 'request', 'ownerId' => '', 'uploadedBy' => $by)));
    rq_put($w, 'a', 'r1', rq_vendor(array('attachments' => array(array('id' => 'rqf-1')))));
    rq_act($w, 'head', 'r1', 'return', array('comment' => 'x'));
    $before = rq_row($w, 'r1');
    eq(rq_act($w, 'a', 'r1', 'resubmit', array('attachments' => array(array('id' => 'rqf-3'))))[0], 400);
    eq(rq_row($w, 'r1'), $before);
    eq(rq_act($w, 'a', 'r1', 'resubmit', array('attachments' => array(array('id' => 'rqf-2'))))[0], 200);
    eq($w[0]->get('files', 'rqf-2')['data']['ownerId'], 'r1');
    eq($w[0]->get('files', 'rqf-1')['data']['ownerId'], 'r1', 'the replaced file stays as evidence');
    eq(rq_row($w, 'r1')['vendorMaster']['nameTh'], 'ทดสอบ', 'no form sent: the data stays');
});

test('actions: the work board, for the team that has it', function () {
    $w = rq_vendor_at(3);
    eq(rq_act($w, 'staff2', 'r1', 'work_status', array('workStatus' => 'doing'))[0], 200);
    $d = rq_row($w, 'r1');
    eq(array($d['workStatus'], $d['workStatusBy'], $d['progressUpdates'][0]['system'], $d['progressUpdates'][0]['text']), array('doing', 'STAFF2', true, 'ย้ายไป "กำลังดำเนินการ"'));
    foreach (array('a' => 403, 'comp' => 403, 'dir' => 404, 'admin' => 200) as $who => $want) eq(rq_act($w, $who, 'r1', 'work_status', array('workStatus' => 'todo'))[0], $want, $who);
    eq(rq_act($w, 'staff', 'r1', 'work_status', array('workStatus' => 'gone'))[0], 400);
});

test('actions: progress after the end adds, never edits', function () {
    $w = rq_vendor_at(3);
    eq(rq_act($w, 'staff', 'r1', 'progress_add', array('text' => ' หนึ่ง '))[0], 200);
    $note = rq_row($w, 'r1')['progressUpdates'][0];
    eq(array($note['text'], $note['by'], $note['byEmail']), array('หนึ่ง', 'STAFF', 'staff@x.co'));
    $id = array('updateId' => $note['id']);
    eq(rq_act($w, 'staff2', 'r1', 'progress_edit', $id + array('text' => 'x'))[0], 403, 'someone else\'s');
    eq(rq_act($w, 'staff', 'r1', 'progress_edit', $id + array('text' => ''))[0], 400);
    eq(rq_act($w, 'staff', 'r1', 'progress_edit', $id + array('text' => 'สอง'))[0], 200);
    eq(rq_row($w, 'r1')['progressUpdates'][0]['text'], 'สอง');
    rq_act($w, 'staff', 'r1', 'approve', rq_record(3));
    rq_act($w, 'acc', 'r1', 'approve');
    eq(rq_act($w, 'staff', 'r1', 'progress_add', array('text' => 'ปิดงาน'))[0], 200);
    eq(rq_act($w, 'staff', 'r1', 'progress_edit', $id + array('text' => 'x'))[0], 403);
    eq(rq_act($w, 'staff', 'r1', 'progress_delete', $id)[0], 403);
    eq(rq_act($w, 'admin', 'r1', 'progress_edit', $id + array('text' => 'x'))[0], 403);
    eq(rq_act($w, 'admin', 'r1', 'work_status', array('workStatus' => 'doing'))[0], 403);
    eq(array_column(rq_row($w, 'r1')['progressUpdates'], 'text'), array('สอง', 'ปิดงาน'));
});

test('actions: a note is deleted by its writer; the system\'s lines stay', function () {
    $w = rq_vendor_at(3);
    rq_act($w, 'staff', 'r1', 'work_status', array('workStatus' => 'doing'));
    rq_act($w, 'staff', 'r1', 'progress_add', array('text' => 'x'));
    list($system, $mine) = rq_row($w, 'r1')['progressUpdates'];
    eq(rq_act($w, 'admin', 'r1', 'progress_delete', array('updateId' => $system['id']))[0], 403);
    eq(rq_act($w, 'staff', 'r1', 'progress_delete', array('updateId' => 'none'))[0], 404);
    eq(rq_act($w, 'staff', 'r1', 'progress_delete', array('updateId' => $mine['id']))[0], 200);
    eq(count(rq_row($w, 'r1')['progressUpdates']), 1);
});

test('actions: a problem in the vendor register does not undo the approval', function () {
    $w = rq_vendor_at(4);
    // A change writes to an entry already there (a new vendor may not have its code)
    $row = $w[0]->get('requests', 'r1');
    $row['data']['vendorMaster']['action'] = 'change';
    $w[0]->put('requests', $row);
    $w[0]->put('vendors', array('id' => 'supplier:C01N0009', 'data' => array('code' => array('broken'), 'name' => array(), 'branch' => array())));
    eq(rq_act($w, 'acc', 'r1', 'approve')[0], 200);
    eq(rq_row($w, 'r1')['status'], 'approved');
});

test('actions: session, content type, address and action are checked', function () {
    $w = rq_vendor_at(1);
    $path = '/api/requests/r1/actions';
    eq(rq_call($w, null, 'POST', $path, array('action' => 'approve'))[0], 401);
    eq(rq_call($w, 'head', 'POST', $path, array('action' => 'approve'), null, 'text/plain')[0], 415);
    eq(rq_call($w, 'head', 'POST', $path, array('action' => 'drop'))[0], 400);
    eq(rq_call($w, 'head', 'POST', $path, array('action' => 'approve'))[0], 400, 'no step');
    eq(rq_call($w, 'head', 'GET', $path)[0], 405);
    eq(rq_call($w, 'head', 'POST', '/api/requests/none/actions', array('action' => 'approve', 'stepIndex' => 1))[0], 404);
    eq(rq_call($w, 'head', 'POST', '/api/requests/r1/other', array())[0], 404);
});
