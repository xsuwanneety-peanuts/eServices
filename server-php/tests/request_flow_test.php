<?php
// How a request moves through its steps (lib/request_flow.php). fixtures/flow.json holds the cases the
// web's own rules were tested with before they moved here.

function rf_sorted($value)
{
    if (!is_array($value)) return $value;
    ksort($value);
    return array_map('rf_sorted', $value);
}

test('flow: same results as the web had', function () {
    $fixture = json_decode(file_get_contents(__DIR__ . '/fixtures/flow.json'), true);
    ok(count($fixture['cases']) >= 17, 'cases loaded');
    foreach ($fixture['cases'] as $c) {
        $a = $c['args'];
        switch ($c['fn']) {
            case 'next': $got = flow_next($a[0], $a[1], $a[2]); break;
            case 'start': $got = flow_resubmit_start($a[0], $a[1]); break;
            case 'matches': $got = flow_matches($a[0], $a[1]); break;
            case 'return_to': $got = flow_return_to($a[0], $a[1], $a[2], $a[3]); break;
            case 'resubmit':
                $got = flow_resubmit($a[0], $a[1], $a[2], $a[3], function ($i) use ($a) {
                    return $a[4][$i];
                });
                break;
            default: throw new Exception('unknown fn');
        }
        eq(rf_sorted($got), rf_sorted($c['expected']), $c['name']);
    }
    eq(rf_sorted(flow_department_names()), rf_sorted($fixture['departments']), 'departments');
});

function rf_employees()
{
    $e = function ($id, $reportsTo, $disabled = false) {
        return array('id' => $id, 'name' => "N $id", 'email' => "$id@x.co", 'position' => "P $id", 'reportsToId' => $reportsTo, 'disabled' => $disabled);
    };
    return array('req' => $e('req', 'head'), 'head' => $e('head', 'top'), 'top' => $e('top', null),
        'req2' => $e('req2', 'off'), 'off' => $e('off', 'top', true), 'alone' => $e('alone', null));
}

test('flow: the approver of a step comes from the directory', function () {
    $named = function ($id, $task = null) {
        $out = array('approverName' => "N $id", 'approverRole' => "P $id", 'approverEmail' => "$id@x.co");
        if ($task !== null) $out['task'] = $task;
        return $out;
    };
    $nobody = array('approverName' => 'ยังไม่ได้กำหนดผู้อนุมัติ', 'approverRole' => 'ขั้น', 'approverEmail' => '');
    $step = function ($type, $extra = array()) {
        return array_merge(array('title' => 'ขั้น', 'approverType' => $type), $extra);
    };
    $all = rf_employees();
    eq(flow_approver($step('requester'), 'req', $all), $named('req'));
    eq(flow_approver($step('reports_to', array('task' => 'vendor_head_check')), 'req', $all), $named('head', 'vendor_head_check'));
    eq(flow_approver($step('reports_to_2'), 'req', $all), $named('top'));
    eq(flow_approver($step('reports_to_2'), 'req2', $all), $named('top'), 'through a switched-off manager');
    eq(flow_approver($step('employee', array('approverEmployeeId' => 'top')), 'req', $all), $named('top'));
    eq(flow_approver($step('reports_to'), 'req2', $all), $nobody, 'switched off');
    eq(flow_approver($step('reports_to'), 'alone', $all), $nobody, 'no manager set');
    eq(flow_approver($step('employee', array('approverEmployeeId' => 'gone')), 'req', $all), $nobody, 'unknown');
    eq(flow_approver(null, 'req', $all), array('approverName' => 'ยังไม่ได้กำหนดผู้อนุมัติ', 'approverRole' => '', 'approverEmail' => ''));
    eq(flow_approver($step('department', array('approverDepartmentId' => 'it', 'task' => 'it_work')), 'req', $all),
        array('approverName' => 'ทีม Information Technology', 'approverRole' => 'ขั้น', 'approverEmail' => '', 'approverDepartmentId' => 'it', 'task' => 'it_work'));
});

/** A request waiting on step 1: $holder an email or a department id. */
function rf_waiting($step, $vendor = false, $status = 'in_review')
{
    $r = array('requestorEmail' => 'req@x.co', 'requestorId' => 'e-req', 'status' => $status, 'currentStepIndex' => 1,
        'steps' => array(ra_step('approved', 'req@x.co'), $step));
    if ($vendor) $r['vendorMaster'] = array('nameTh' => 'x');
    return $r;
}

test('flow: who may act on the current step', function () {
    $named = ra_step('pending', 'Head@x.co');
    $team = ra_step('pending', '', 'it');
    $head = ra_user('head@x.co', 'sales');
    $admin = ra_user('boss@x.co', null, 'system_admin', true);
    eq(flow_may_act(rf_waiting($named), $head), '');
    eq(flow_may_act(rf_waiting($named, false, 'pending'), $head), '');
    eq(flow_may_act(rf_waiting($team), ra_user('x@x.co', 'it')), '');
    eq(flow_may_act(rf_waiting($named), $admin), '');
    eq(flow_may_act(rf_waiting($named), ra_user('mate@x.co', 'sales')), 'not_yours');
    eq(flow_may_act(rf_waiting($team), ra_user('d@x.co', 'claims', 'director')), 'not_yours');
    eq(flow_may_act(rf_waiting(ra_step('pending', '')), ra_user('', null)), 'not_yours', 'nobody named, no email');
    foreach (array('returned', 'approved', 'rejected') as $s) eq(flow_may_act(rf_waiting($named, false, $s), $head), 'closed', $s);
    eq(flow_may_act(rf_waiting(ra_step('waiting', 'head@x.co')), $head), 'closed', 'the step does not wait');
});

test('flow: nobody decides their own Vendor request, but they accept their own IT work', function () {
    $mine = ra_step('pending', 'req@x.co');
    eq(flow_may_act(rf_waiting($mine, true), ra_user('req@x.co', 'it')), 'self');
    eq(flow_may_act(rf_waiting($mine, true), ra_user('req@x.co', 'it', 'system_admin', true)), 'self', 'admin too');
    eq(flow_may_act(rf_waiting(ra_step('pending', 'req@x.co', null, array('task' => 'acceptance'))), ra_user('req@x.co', 'it')), '');
});

test('flow: maker and checker are different people', function () {
    $r = rf_waiting(ra_step('approved', 'staff@x.co', null, array('task' => 'vendor_review')), true);
    $r['steps'][] = ra_step('pending', 'head@x.co', null, array('task' => 'vendor_approve'));
    $r['currentStepIndex'] = 2;
    eq(flow_may_act($r, ra_user('head@x.co', 'accounting_tax')), '');
    eq(flow_may_act($r, ra_user('staff@x.co', 'it', 'system_admin', true)), 'duty', 'an admin who keyed it in');
    $r['steps'][1]['status'] = 'pending';
    $r['steps'][1]['approverEmail'] = '';
    $r['steps'][1]['approverDepartmentId'] = 'accounting_tax';
    $r['steps'][2]['status'] = 'waiting';
    $r['currentStepIndex'] = 1;
    eq(flow_may_act($r, ra_user('head@x.co', 'accounting_tax')), 'duty', 'the head of accounting does not key it in');
    eq(flow_may_act($r, ra_user('staff@x.co', 'accounting_tax')), '');
});

test('flow: the older maker / checker steps keep their duties apart', function () {
    $r = rf_waiting(ra_step('approved', 'a@x.co', null, array('task' => 'vendor_review')), true);
    $r['steps'][] = ra_step('approved', 'b@x.co', null, array('task' => 'vendor_approve'));
    $r['steps'][] = ra_step('pending', '', 'accounting_tax', array('task' => 'vendor_maker'));
    $r['steps'][] = ra_step('waiting', '', 'accounting_tax', array('task' => 'vendor_checker'));
    $r['currentStepIndex'] = 3;
    foreach (array('a' => 'duty', 'b' => 'duty', 'c' => '') as $who => $want) eq(flow_may_act($r, ra_user("$who@x.co", 'accounting_tax')), $want, $who);
    $r['steps'][3] = ra_step('approved', 'c@x.co', null, array('task' => 'vendor_maker'));
    $r['steps'][4]['status'] = 'pending';
    $r['currentStepIndex'] = 4;
    foreach (array('c' => 'duty', 'a' => '') as $who => $want) eq(flow_may_act($r, ra_user("$who@x.co", 'accounting_tax')), $want, $who);
});

test('flow: what each step may fill in', function () {
    foreach (array(
        'vendor_head_check' => array('vendorMaster', 'headCheck'), 'vendor_compliance' => array('vendorMaster', 'compliance'),
        'vendor_review' => array('vendorMaster', 'review'), 'vendor_maker' => array('vendorMaster', 'maker'),
        'vendor_checker' => array('vendorMaster', 'checker'), 'it_work' => array('itRequest', 'work'),
        'acceptance' => array('itRequest', 'acceptance'), 'vendor_approve' => null, '' => null,
    ) as $task => $field) {
        eq(flow_record_field($task, 'approve'), $field, $task);
        eq(flow_record_field($task, 'return'), $task === 'vendor_head_check' ? $field : null, "$task return");
    }
    eq(flow_record_field('vendor_review', 'forward'), null);
});
