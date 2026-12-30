<?php
// A new request: the server builds it (lib/requests_api.php, request_create). Also the shared world
// of the request tests: people, forms and flows like the real ones.

/** da_world() plus a@'s head, Compliance, Accounting, a director, a switched-off person, and five forms. */
function rq_world()
{
    $w = da_world();
    list($store, $config) = $w;
    $people = array(
        // who => id, department, role, reports to
        'a' => array('ea', 'it', 'employee', 'e-head'),
        'head' => array('e-head', 'sales', 'employee', null),
        'mate' => array('e-mate', 'sales', 'employee', null),
        'comp' => array('e-comp', 'compliance_legal', 'employee', null),
        'staff' => array('e-staff', 'accounting_tax', 'employee', 'e-acc'),
        'staff2' => array('e-staff2', 'accounting_tax', 'employee', 'e-acc'),
        'acc' => array('e-acc', 'accounting_tax', 'manager', null),
        'dir' => array('e-dir', 'claims', 'director', null),
        'it2' => array('e-it2', 'it', 'employee', null),
    );
    foreach ($people as $who => $p) {
        $store->put('employees', array('id' => $p[0], 'data' => array(
            'id' => $p[0], 'email' => "$who@x.co", 'name' => strtoupper($who), 'position' => "Pos $who", 'role' => $p[2],
            'departmentId' => $p[1], 'departmentName' => "Dept $p[1]", 'reportsToId' => $p[3],
        )));
        $w[2][$who] = explode(';', session_open($store, $config, "$who@x.co", false, DA_T0))[0];
    }
    $store->put('employees', array('id' => 'e-off', 'data' => array('id' => 'e-off', 'email' => 'off@x.co', 'name' => 'OFF', 'role' => 'employee', 'departmentId' => 'it', 'disabled' => true)));

    $flow = function ($id, $form, $steps, $extra = array()) use ($store) {
        $all = array(array('id' => "$id-0", 'stepIndex' => 0, 'title' => 'ผู้ขอ', 'approverType' => 'requester', 'sendEmailNotification' => true));
        foreach ($steps as $i => $s) $all[] = array_merge(array('id' => "$id-" . ($i + 1), 'stepIndex' => $i + 1, 'sendEmailNotification' => true), $s);
        $store->put('workflows', array('id' => $id, 'data' => array_merge(array('id' => $id, 'formId' => $form, 'formTitle' => "T $form", 'steps' => $all), $extra)));
    };
    $form = function ($id, $flowId, $extra = array()) use ($store) {
        $store->put('menu_permissions', array('id' => $id, 'data' => array_merge(array('id' => $id, 'menuName' => $id, 'workflowId' => $flowId), $extra)));
    };
    $form('f-vendor', 'w-vendor', array('template' => 'vendor_master'));
    $flow('w-vendor', 'f-vendor', array(
        array('title' => 'หัวหน้าแผนก', 'approverType' => 'reports_to', 'task' => 'vendor_head_check'),
        array('title' => 'Compliance', 'approverType' => 'department', 'approverDepartmentId' => 'compliance_legal', 'task' => 'vendor_compliance', 'checkOnce' => true),
        array('title' => 'เจ้าหน้าที่บัญชี', 'approverType' => 'department', 'approverDepartmentId' => 'accounting_tax', 'task' => 'vendor_review'),
        array('title' => 'หัวหน้าบัญชี', 'approverType' => 'employee', 'approverEmployeeId' => 'e-acc', 'task' => 'vendor_approve'),
    ), array('resubmitFromFirstApprover' => true));
    $form('f-memo', 'w-memo', array('template' => 'memo'));
    $flow('w-memo', 'f-memo', array(
        array('title' => 'ผู้ตรวจสอบ', 'approverType' => 'requester_picks'),
        array('title' => 'ผู้อนุมัติ', 'approverType' => 'requester_picks'),
    ));
    $form('f-ticket', 'w-ticket', array('requesterAddsSteps' => true, 'docPrefix' => 'Ticket', 'createdBy' => 'b@x.co'));
    $flow('w-ticket', 'f-ticket', array());
    $form('f-it', 'w-it', array('template' => 'it_request'));
    $flow('w-it', 'f-it', array(
        array('title' => 'หัวหน้า', 'approverType' => 'reports_to'),
        array('title' => 'ทีม IT', 'approverType' => 'department', 'approverDepartmentId' => 'it', 'task' => 'it_work'),
        array('title' => 'รับมอบ', 'approverType' => 'requester', 'task' => 'acceptance'),
    ));
    // The older IT form names its flow only from the flow's side
    $form('f-access', null);
    $flow('w-access', 'f-access', array(array('title' => 'หัวหน้า', 'approverType' => 'reports_to', 'sendEmailNotification' => false)));
    // Made by b@: a form of their own dressed up as the Vendor form, with a flow that skips everyone
    $form('f-fake', 'w-fake', array('template' => 'vendor_master', 'createdBy' => 'b@x.co'));
    $flow('w-fake', 'f-fake', array(array('title' => 'ok', 'approverType' => 'employee', 'approverEmployeeId' => 'eb')), array('createdBy' => 'b@x.co'));
    return $w;
}

function rq_put($w, $who, $id, $data, $extra = array())
{
    return da_call($w, $who, 'PUT', "/api/data/requests/$id", array_merge(array('data' => array_merge(array('id' => $id), $data)), $extra));
}

function rq_vendor($extra = array())
{
    return array_merge(array(
        'code' => 'VMR-2027-00001', 'title' => 'สร้างผู้ขาย: ทดสอบ', 'formId' => 'f-vendor', 'workflowId' => 'w-vendor',
        'departmentId' => 'accounting_tax', 'details' => 'd', 'vendorMaster' => array('docNo' => 'VMR-2027-00001', 'action' => 'create', 'nameTh' => 'ทดสอบ'),
    ), $extra);
}

/** A step as the web sends it for a person the requester chose. */
function rq_step($email, $title = 'x')
{
    return array('stepTitle' => $title, 'approverEmail' => $email);
}

function rq_memo($emails, $extra = array())
{
    return array_merge(array(
        'code' => 'MEMO-2027-00001', 'title' => 'เรื่อง', 'formId' => 'f-memo', 'workflowId' => 'w-memo', 'memo' => array('docNo' => '', 'to' => 'x'),
        'steps' => array_merge(array(rq_step('a@x.co')), array_map('rq_step', $emails)),
    ), $extra);
}

function rq_ticket($emails, $extra = array())
{
    return array_merge(array(
        'code' => 'TICKET-2027-00001', 'title' => 'เรื่อง', 'formId' => 'f-ticket', 'workflowId' => 'w-ticket', 'details' => 'd',
        'steps' => array_merge(array(rq_step('a@x.co')), array_map('rq_step', $emails)),
    ), $extra);
}

function rq_row($w, $id)
{
    return $w[0]->get('requests', $id)['data'];
}

/** History rows of a request, oldest first; only $action when given. */
function rq_history($w, $id, $action = null)
{
    return array_values(array_filter(request_history($w[0], $id), function ($h) use ($action) {
        return $action === null || $h['action'] === $action;
    }));
}

/** Notifications of a request; only $kind ('approval' also when unset), and only open ones when $open. */
function rq_notes($w, $id, $kind = null, $open = false)
{
    $out = array();
    foreach ($w[0]->rows('notifications', 0) as $row) {
        $n = $row['data'];
        if ($row['deleted'] || $n['requestId'] !== $id) continue;
        if ($kind !== null && rule_field($n, 'kind', 'approval') !== $kind) continue;
        if ($open && !empty($n['actionTaken'])) continue;
        $out[] = $n;
    }
    return $out;
}

test('create: the server fills in who, when, the steps, history and the alert', function () {
    $w = rq_world();
    list($status, $body) = rq_put($w, 'a', 'r1', rq_vendor());
    eq($status, 200);
    $d = $body['row']['data'];
    ok(!isset($d['access']), 'access is not sent');
    eq(array($d['requestorEmail'], $d['requestorId'], $d['requestorName'], $d['requestorDepartment']), array('a@x.co', 'ea', 'A', 'Information Technology (ฝ่ายเทคโนโลยีสารสนเทศ)'));
    eq(array($d['status'], $d['currentStepIndex'], $d['createdAt'], $d['category']), array('in_review', 1, request_stamp(DA_T0 + 1000), 'T f-vendor'));
    eq(array_column($d['steps'], 'status'), array('approved', 'pending', 'waiting', 'waiting', 'waiting'));
    eq(array($d['steps'][0]['approverEmail'], $d['steps'][0]['timestamp']), array('a@x.co', request_stamp(DA_T0 + 1000)));
    eq(array($d['steps'][1]['approverEmail'], $d['steps'][1]['task']), array('head@x.co', 'vendor_head_check'));
    eq($d['steps'][2]['approverDepartmentId'], 'compliance_legal');
    eq($d['steps'][4]['approverEmail'], 'acc@x.co');
    eq($d['vendorMaster']['docNo'], $d['code']);
    eq(rq_row($w, 'r1')['access'], array('emails' => array('head@x.co'), 'departments' => array()));
    $h = rq_history($w, 'r1');
    eq(count($h), 1);
    eq(array($h[0]['action'], $h[0]['round'], $h[0]['stepIndex'], $h[0]['byEmail'], $h[0]['byName']), array('submit', 1, 0, 'a@x.co', 'A'));
    $n = rq_notes($w, 'r1');
    eq(count($n), 1);
    eq(array($n[0]['recipientEmail'], $n[0]['requestCode'], $n[0]['stepTitle'], $n[0]['read']), array('head@x.co', $d['code'], 'หัวหน้าแผนก', false));
});

test('create: a person saved under an old department name is written with the name of today', function () {
    $w = rq_world();
    $row = $w[0]->get('employees', 'e-staff')['data'];
    $row['departmentName'] = 'Accounting, Taxation, FP&A and Actuary (บัญชีและภาษี)';
    $w[0]->put('employees', array('id' => 'e-staff', 'data' => $row));
    list($status, $body) = rq_put($w, 'staff', 'r1', rq_vendor());
    eq($status, 200);
    eq($body['row']['data']['requestorDepartment'], 'Accounting (ฝ่ายบัญชี)');
});

test('create: the stamp is Thai time', function () {
    eq(request_stamp(gmmktime(17, 30, 0, 12, 31, 2026) * 1000), '01.01.2027 00:30');
});

test('create: what the browser makes up is not kept', function () {
    $w = rq_world();
    list($status) = rq_put($w, 'a', 'r1', rq_vendor(array(
        'requestorEmail' => 'dir@x.co', 'requestorId' => 'e-dir', 'requestorName' => 'X', 'createdAt' => '01.01.2020 00:00', 'status' => 'approved', 'currentStepIndex' => 4,
        'access' => array('emails' => array('b@x.co'), 'departments' => array('hr')), 'workStatus' => 'done', 'progressUpdates' => array(array('id' => 'p')),
        'steps' => array(rq_step('dir@x.co'), array('approverEmail' => 'a@x.co', 'status' => 'approved'), rq_step('a@x.co'), rq_step('a@x.co'), rq_step('a@x.co')),
    )));
    eq($status, 200);
    $d = rq_row($w, 'r1');
    eq(array($d['requestorEmail'], $d['requestorId'], $d['status'], $d['currentStepIndex'], $d['createdAt']), array('a@x.co', 'ea', 'in_review', 1, request_stamp(DA_T0 + 1000)));
    eq(array($d['steps'][1]['approverEmail'], $d['steps'][1]['status']), array('head@x.co', 'pending'));
    eq($d['access'], array('emails' => array('head@x.co'), 'departments' => array()));
    ok(!isset($d['workStatus']) && !isset($d['progressUpdates']));
});

test('create: fields other people fill in are dropped', function () {
    $w = rq_world();
    $vm = array('nameTh' => 'x', 'requestedBy' => 'someone else');
    foreach (array('headCheck', 'compliance', 'review', 'maker', 'checker') as $k) $vm[$k] = array('x' => 1);
    rq_put($w, 'a', 'r1', rq_vendor(array('vendorMaster' => $vm)));
    eq(array_keys(rq_row($w, 'r1')['vendorMaster']), array('nameTh', 'requestedBy', 'docNo'));
    eq(rq_row($w, 'r1')['vendorMaster']['requestedBy'], 'A');
    rq_put($w, 'a', 'r2', array('code' => 'ITR-2027-00001', 'title' => 't', 'formId' => 'f-it', 'workflowId' => 'w-it', 'itRequest' => array('symptom' => 's', 'work' => array('x' => 1), 'acceptance' => array('x' => 1))));
    eq(array_keys(rq_row($w, 'r2')['itRequest']), array('symptom'));
});

test('create: form, flow and data must belong together', function () {
    $w = rq_world();
    $bad = array(
        'another flow' => rq_vendor(array('workflowId' => 'w-fake')),
        'no form' => rq_vendor(array('formId' => null)),
        'another form' => rq_vendor(array('formId' => 'f-memo', 'workflowId' => 'w-memo')),
        'a look-alike form' => rq_vendor(array('formId' => 'f-fake', 'workflowId' => 'w-fake')),
        'the vendor form without its data' => rq_vendor(array('vendorMaster' => null)),
        'two kinds of data' => rq_vendor(array('memo' => array('to' => 'x'))),
        'the vendor flow with no form' => array('code' => 'REQ-2027-0001', 'title' => 't', 'workflowId' => 'w-vendor'),
        'unknown flow' => rq_vendor(array('workflowId' => 'nope')),
        'unknown form' => rq_vendor(array('formId' => 'nope')),
    );
    foreach ($bad as $label => $data) {
        list($status, $body) = rq_put($w, 'b', 'r1', $data);
        eq(array($status, $body['error']), array(400, 'แบบฟอร์มกับขั้นตอนไม่ตรงกัน'), $label);
    }
    eq($w[0]->get('requests', 'r1'), null);
    eq($w[0]->next_number('VMR', 2027), 1, 'no number was used up');
});

test('create: the older IT forms, with the flow alone or with their form', function () {
    $w = rq_world();
    eq(rq_put($w, 'a', 'r1', array('code' => 'REQ-2027-0001', 'title' => 't', 'workflowId' => 'w-access'))[0], 200);
    eq(rq_put($w, 'a', 'r2', array('code' => 'REQ-2027-0001', 'title' => 't', 'workflowId' => 'w-access', 'formId' => 'f-access'))[0], 200);
    eq(count(rq_notes($w, 'r1')), 0, 'that step has its alert switched off');
});

test('create: people the requester picks must be able to act', function () {
    $w = rq_world();
    eq(rq_put($w, 'a', 'r1', rq_memo(array('mate@x.co', 'DIR@x.co')))[0], 200);
    $d = rq_row($w, 'r1');
    eq(array($d['steps'][1]['approverName'], $d['steps'][1]['approverRole'], $d['steps'][2]['approverEmail'], $d['steps'][2]['stepTitle']), array('MATE', 'Pos mate', 'dir@x.co', 'ผู้อนุมัติ'));
    foreach (array('switched off' => 'off@x.co', 'unknown' => 'who@x.co', 'nobody' => '') as $label => $email) {
        eq(rq_put($w, 'a', 'r2', rq_memo(array('mate@x.co', $email)))[0], 400, $label);
        eq(rq_put($w, 'a', 'r2', rq_ticket(array($email)))[0], 400, "$label, added step");
    }
    eq(rq_put($w, 'a', 'r2', rq_memo(array('mate@x.co')))[0], 400, 'one step not picked');
});

test('create: extra steps only on a form that lets the requester add them', function () {
    $w = rq_world();
    eq(rq_put($w, 'a', 'r1', rq_ticket(array('mate@x.co', 'it2@x.co')))[0], 200);
    eq(array_column(rq_row($w, 'r1')['steps'], 'approverEmail'), array('a@x.co', 'mate@x.co', 'it2@x.co'));
    eq(rq_put($w, 'a', 'r2', rq_memo(array('mate@x.co', 'dir@x.co', 'b@x.co')))[0], 400);
    eq(rq_put($w, 'a', 'r2', rq_ticket(array()))[0], 400, 'nobody would get it');
});

test('create: attached files are tied to it; someone else\'s are refused and no number is used', function () {
    $w = rq_world();
    $file = function ($id, $by) use ($w) {
        $w[0]->put('files', array('id' => $id, 'data' => array('ownerKind' => 'request', 'ownerId' => '', 'uploadedBy' => $by)));
        return array('id' => $id, 'name' => 'x.pdf', 'size' => '1 KB', 'type' => 'pdf', 'evil' => 1);
    };
    $mine = $file('rqf-1', 'a@x.co');
    $theirs = $file('rqf-2', 'b@x.co');
    list($status, $body) = rq_put($w, 'a', 'r1', rq_vendor(array('attachments' => array($mine, $theirs))));
    eq(array($status, $body['error']), array(400, 'ไฟล์แนบไม่ถูกต้อง'));
    eq($w[0]->get('requests', 'r1'), null);
    eq(rq_history($w, 'r1'), array());
    eq($w[0]->get('files', 'rqf-1')['data']['ownerId'], '');
    list($status, $body) = rq_put($w, 'a', 'r1', rq_vendor(array('attachments' => array($mine))));
    eq(array($status, $body['row']['data']['code']), array(200, 'VMR-2027-00001'));
    eq($w[0]->get('files', 'rqf-1')['data']['ownerId'], 'r1');
    ok(!isset($body['row']['data']['attachments'][0]['evil']));
});

test('create: the number the server gives replaces the guess everywhere it was written', function () {
    $w = rq_world();
    $w[0]->next_number('VMR', 2027);
    $w[0]->next_number('VMR', 2027);
    $sent = rq_vendor(array('details' => "เลขที่: VMR-2027-00001\nx", 'answers' => array(array('label' => 'เลขที่', 'value' => 'VMR-2027-00001'))));
    $d = rq_put($w, 'a', 'r1', $sent)[1]['row']['data'];
    eq(array($d['code'], $d['vendorMaster']['docNo'], $d['details'], $d['answers'][0]['value']), array('VMR-2027-00003', 'VMR-2027-00003', "เลขที่: VMR-2027-00003\nx", 'VMR-2027-00003'));
    eq(rq_notes($w, 'r1')[0]['requestCode'], 'VMR-2027-00003');
});

test('create: a request needs a number of the usual shape and an id never used before', function () {
    $w = rq_world();
    eq(rq_put($w, 'a', 'r1', rq_vendor(array('code' => 'x')))[0], 400);
    eq(rq_put($w, 'a', 'r1', rq_vendor(array('code' => null)))[0], 400);
    eq(rq_put($w, 'a', 'r1', rq_vendor())[0], 200);
    eq(da_call($w, 'admin', 'DELETE', '/api/data/requests/r1')[0], 200);
    eq(rq_put($w, 'b', 'r1', rq_vendor())[0], 400, 'the deleted one\'s history and files must not pass to another');
});

test('create: an admin with no directory entry can send one too', function () {
    $w = rq_world();
    eq(rq_put($w, 'admin', 'r1', rq_ticket(array('mate@x.co')))[0], 200);
    $d = rq_row($w, 'r1');
    eq(array($d['requestorName'], $d['requestorId'], $d['steps'][0]['approverRole']), array('boss@x.co', '', 'ผู้ดูแลระบบ'));
});

test('requests: a stored one is never edited directly, not even by an admin', function () {
    $w = rq_world();
    rq_put($w, 'a', 'r1', rq_vendor());
    foreach (array('a', 'admin', 'b') as $who) {
        list($status, $body) = rq_put($w, $who, 'r1', rq_vendor(array('status' => 'approved')), array('expectedUpdatedAt' => $w[0]->get('requests', 'r1')['updated_at']));
        eq(array($status, $body['error']), array(403, 'ระบบอัปเดตแล้ว กรุณารีเฟรชหน้า'), $who);
    }
    eq(rq_row($w, 'r1')['status'], 'in_review');
});

test('requests: sent again after its answer was lost gives the stored one, not a second', function () {
    $w = rq_world();
    list($status, $first) = rq_put($w, 'a', 'r1', rq_vendor());
    eq($status, 200);
    list($status, $again) = rq_put($w, 'a', 'r1', rq_vendor(array('title' => 'typed over')));
    eq(array($status, $again['row']), array(200, $first['row']), 'the same row');
    eq(count(rq_notes($w, 'r1')), 1, 'one alert');
    eq(count($w[0]->find('request_history', 'request_id', 'r1')), 1, 'one line of history');
    // The next request takes the next number: the second try used none
    list(, $next) = rq_put($w, 'a', 'r2', rq_vendor());
    eq((int) substr($next['row']['data']['code'], -5), (int) substr($first['row']['data']['code'], -5) + 1);
    // Someone else's id, even an admin's try, stays refused and shows nothing
    foreach (array('b', 'admin') as $who) {
        list($status, $body) = rq_put($w, $who, 'r1', rq_vendor());
        eq(array($status, isset($body['row'])), array(403, false), $who);
    }
});

test('requests: two tries that arrive together make one', function () {
    $w = rq_world();
    rq_put($w, 'a', 'r1', rq_vendor());
    // The second was already past "is it there yet?" when the first was stored
    $user = array('email' => 'a@x.co', 'isAdmin' => false, 'departmentId' => 'it');
    $made = request_create($w[0], 'r1', rq_vendor(), $user, DA_T0 + 5);
    eq(isset($made['error']) ? $made['error'] : $made['row']['data']['code'], rq_row($w, 'r1')['code']);
    eq(count(rq_notes($w, 'r1')), 1);
});

test('requests: a finished one is not deleted; an open one only by an admin', function () {
    $w = rq_world();
    rq_put($w, 'a', 'r1', rq_vendor());
    foreach (array('approved', 'rejected') as $status) {
        $w[0]->put('requests', array('id' => 'done', 'data' => array('id' => 'done', 'status' => $status)));
        eq(da_call($w, 'admin', 'DELETE', '/api/data/requests/done')[0], 403, $status);
    }
    eq(da_call($w, 'a', 'DELETE', '/api/data/requests/r1')[0], 403);
    eq(da_call($w, 'admin', 'DELETE', '/api/data/requests/r1')[0], 200);
});

test('requests: starting data brings no requests or alerts', function () {
    $w = rq_world();
    foreach (array('requests', 'notifications') as $name) {
        eq(da_call($w, 'admin', 'POST', '/api/data/seed', array('marker' => "m-$name", 'seeds' => array('teamTasks' => array(array('id' => 't1')), $name => array(array('id' => 'x')))))[0], 400, $name);
    }
    eq($w[0]->get('team_tasks', 't1'), null, 'nothing was stored');
});

test('notifications: the recipient marks one read, and nothing else', function () {
    $w = rq_world();
    rq_put($w, 'a', 'r1', rq_vendor(array('amount' => 5000)));
    $n = rq_notes($w, 'r1')[0];
    $put = function ($who, $data) use ($w, $n) {
        return da_call($w, $who, 'PUT', '/api/data/notifications/' . $n['id'], array('data' => $data))[0];
    };
    eq($put('b', array_merge($n, array('read' => true))), 403, 'someone else');
    eq($put('head', array_merge($n, array('actionTaken' => 'approved'))), 403, 'another field');
    eq($put('head', array_merge($n, array('stepTitle' => 'x', 'read' => true))), 403, 'both');
    eq($put('head', array_merge(array('read' => true), $n, array('read' => true))), 200, 'read');
    // A tab opened before 2026-12-28 sends its own alert after every request: no error, and nothing kept
    foreach (array('head', 'admin') as $who) {
        list($status, $body) = da_call($w, $who, 'PUT', '/api/data/notifications/new', array('data' => array('id' => 'new', 'recipientEmail' => 'head@x.co')));
        eq(array($status, $body['row']['id'], $body['row']['deleted']), array(200, 'new', true), $who);
        eq($w[0]->get('notifications', 'new'), null);
    }
    list(, $body) = da_call($w, 'head', 'PUT', '/api/data/notifications/' . $n['id'], array('data' => array_merge($n, array('actionTaken' => 'approved'))));
    eq($body['error'], 'ระบบอัปเดตแล้ว กรุณารีเฟรชหน้า');
});

test('forms: only an admin can use the layout of a standard form', function () {
    $w = rq_world();
    $form = array('id' => 'mine', 'createdBy' => 'b@x.co');
    eq(da_call($w, 'b', 'PUT', '/api/data/menuPermissions/mine', array('data' => $form + array('template' => 'vendor_master')))[0], 403);
    eq(da_call($w, 'b', 'PUT', '/api/data/menuPermissions/mine', array('data' => $form))[0], 200);
    eq(da_call($w, 'b', 'PUT', '/api/data/menuPermissions/mine', array('data' => $form + array('template' => 'memo')))[0], 403);
});
