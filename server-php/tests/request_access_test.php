<?php
// Who may see a request (lib/request_access.php)

function ra_step($status, $email = '', $dept = null, $extra = array())
{
    $step = array('stepIndex' => 0, 'stepTitle' => 's', 'approverName' => $email, 'approverRole' => '', 'approverEmail' => $email, 'status' => $status);
    if ($dept !== null) $step['approverDepartmentId'] = $dept;
    return array_merge($step, $extra);
}

/** Step 1 signed by head@ (sales), step 2 open to Compliance, step 3 (Accounting) not reached. */
function ra_request($vendor = true)
{
    $r = array(
        'id' => 'r1', 'code' => 'VMR-2026-00001', 'title' => 't', 'requestorEmail' => 'req@x.co', 'requestorId' => 'e-req',
        'status' => 'in_review', 'currentStepIndex' => 2,
        'steps' => array(ra_step('approved', 'req@x.co'), ra_step('approved', 'Head@x.co'), ra_step('pending', '', 'compliance_legal'), ra_step('waiting', '', 'accounting_tax')),
    );
    if ($vendor) $r['vendorMaster'] = array('nameTh' => 'x');
    $r['access'] = request_access_after(null, $r);
    return $r;
}

function ra_user($email, $dept, $role = 'employee', $admin = false)
{
    return array('email' => $email, 'name' => $email, 'employeeId' => 'e-' . strtok($email, '@'), 'role' => $role, 'departmentId' => $dept, 'isAdmin' => $admin);
}

function ra_depts()
{
    return array('req@x.co' => 'hr', 'head@x.co' => 'sales', 'mate@x.co' => 'sales');
}

test('access: who sees a Vendor request and another form', function () {
    $people = array(
        // who, sees VMR, sees memo
        array(ra_user('req@x.co', 'hr'), true, true),
        array(ra_user('head@x.co', 'sales'), true, true),
        array(ra_user('mate@x.co', 'sales'), false, true),
        array(ra_user('comp@x.co', 'compliance_legal'), true, true),
        array(ra_user('acc@x.co', 'accounting_tax'), false, false),
        array(ra_user('hr2@x.co', 'hr'), false, false),
        array(ra_user('dir@x.co', 'claims', 'director'), false, false),
        array(ra_user('old@x.co', 'claims', 'admin'), false, false),
        array(ra_user('boss@x.co', null, 'system_admin', true), true, true),
        array(ra_user('nodept@x.co', null), false, false),
    );
    foreach ($people as $p) {
        eq(request_can_see(ra_request(true), $p[0], ra_depts()), $p[1], 'VMR ' . $p[0]['email']);
        eq(request_can_see(ra_request(false), $p[0], ra_depts()), $p[2], 'memo ' . $p[0]['email']);
    }
});

test('access: the requester is known by employee id too (a changed email)', function () {
    $user = ra_user('new@x.co', 'hr');
    $user['employeeId'] = 'e-req';
    ok(request_can_see(ra_request(), $user, ra_depts()));
});

test('access: holds who was reached, lower case', function () {
    eq(ra_request()['access'], array('emails' => array('head@x.co'), 'departments' => array('compliance_legal')));
});

test('access: only grows, so an earlier signer keeps seeing a new round', function () {
    $before = ra_request();
    $after = $before;
    $after['steps'][1] = ra_step('waiting', 'other@x.co');
    $after['steps'][2]['status'] = 'waiting';
    $access = request_access_after($before, $after);
    ok(in_array('head@x.co', $access['emails'], true), 'signer kept');
    ok(!in_array('other@x.co', $access['emails'], true), 'a waiting step is not reached');
    eq($access['departments'], array('compliance_legal'));
});

test('access: whoever handed a step on keeps seeing it', function () {
    $r = ra_request();
    $r['steps'][2] = ra_step('pending', 'to@x.co', null, array('forwards' => array(array('fromEmail' => 'From@x.co', 'toEmail' => 'to@x.co'))));
    eq(request_access_after(null, $r)['emails'], array('from@x.co', 'head@x.co', 'to@x.co'));
});

test('access: an admin acting in place brings nobody along', function () {
    $r = ra_request();
    $r['steps'][1]['approverEmail'] = 'boss@x.co';
    $r['steps'][1]['inPlace'] = true;
    ok(!in_array('boss@x.co', request_access_after(null, $r)['emails'], true));
});

test('access: a request with no access field is for its requester and admins', function () {
    $r = ra_request();
    unset($r['access']);
    ok(!request_can_see($r, ra_user('head@x.co', 'sales'), ra_depts()));
    ok(request_can_see($r, ra_user('req@x.co', 'hr'), ra_depts()));
    ok(request_can_see($r, ra_user('boss@x.co', 'it', 'system_admin', true), ra_depts()));
});

test('access: a hidden request arrives as deleted, and access is never sent', function () {
    $w = da_world();
    list($store) = $w;
    $r = ra_request();
    $r['access']['emails'][] = 'a@x.co';
    $store->put('requests', array('id' => 'r1', 'data' => $r));
    list(, $a) = da_changes($w, 'a');
    list(, $b) = da_changes($w, 'b');
    eq(da_ids($a, 'requests'), array('r1'));
    ok(!isset($a['changes']['requests'][0]['data']['access']), 'access stays on the server');
    eq($b['changes']['requests'][0]['deleted'], true);
    ok(!isset($b['changes']['requests'][0]['data']));
});

test('access: a forged requester with an empty email matches nobody', function () {
    $r = ra_request();
    $r['requestorEmail'] = '';
    $r['requestorId'] = '';
    $user = ra_user('', 'hr');
    $user['employeeId'] = null;
    ok(!request_can_see($r, $user, ra_depts()));
});

test('access: accessKey changes when the directory changes', function () {
    $w = da_world();
    list($store) = $w;
    $one = da_changes($w, 'a')[1]['accessKey'];
    eq(da_changes($w, 'a')[1]['accessKey'], $one, 'steady');
    $row = $store->get('employees', 'ea');
    $row['data']['departmentId'] = 'sales';
    $store->put('employees', $row);
    ok(da_changes($w, 'a')[1]['accessKey'] !== $one, 'moved');
});
