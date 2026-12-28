<?php
// Who may read and write what (lib/data_rules.php), ported 1:1 from firestore.rules

function rule_user($email, $dept = 'it', $admin = false)
{
    return array('email' => $email, 'name' => '', 'employeeId' => 'e', 'role' => $admin ? 'system_admin' : 'employee', 'departmentId' => $dept, 'isAdmin' => $admin);
}

function rules_people()
{
    return array(
        'a' => rule_user('a@x.co', 'it'),
        'b' => rule_user('b@x.co', 'hr'),
        'admin' => rule_user('boss@x.co', 'it', true),
    );
}

test('rules: requests read by the people involved; only admin deletes', function () {
    $p = rules_people();
    $r = array('id' => 'r1', 'requestorEmail' => 'a@x.co');
    ok(data_can_read('requests', $r, $p['a']), 'requester');
    ok(!data_can_read('requests', $r, $p['b']), 'someone else');
    ok(data_can_read('requests', $r, $p['admin']), 'admin');
    ok(!data_can_write('requests', null, $r, $p['admin']), 'created by requests_api.php only');
    ok(!data_can_write('requests', $r, $r + array('status' => 'approved'), $p['admin']), 'and changed there only');
    ok(!data_can_write('requests', $r, null, $p['a']), 'owner cannot delete');
    ok(data_can_write('requests', $r, null, $p['admin']), 'admin deletes');
});

test('rules: a notification is for its recipient and admins', function () {
    $p = rules_people();
    $n = array('id' => 'n1', 'recipientEmail' => 'A@x.co');
    ok(data_can_read('notifications', $n, $p['a']), 'recipient');
    ok(!data_can_read('notifications', $n, $p['b']), 'someone else');
    ok(!data_can_read('notifications', array('id' => 'n2'), rule_user('')), 'no recipient, no email');
    ok(data_can_read('notifications', $n, $p['admin']), 'admin');
    ok(data_can_write('notifications', $n, $n + array('read' => true), $p['a']), 'marks it read');
    ok(!data_can_write('notifications', $n, $n + array('read' => true), $p['b']), 'not theirs');
    ok(!data_can_write('notifications', $n, null, $p['b']));
    ok(data_can_write('notifications', $n, null, $p['admin']));
});

test('rules: employees read by all, written by admin only', function () {
    $p = rules_people();
    $e = array('id' => 'e1', 'email' => 'a@x.co');
    ok(data_can_read('employees', $e, $p['b']));
    ok(!data_can_write('employees', $e, $e + array('role' => 'system_admin'), $p['a']), 'no self-promotion');
    ok(!data_can_write('employees', null, $e, $p['a']));
    ok(data_can_write('employees', $e, $e + array('name' => 'A'), $p['admin']));
});

test('rules: forms and workflows created as self, changed by owner or admin', function () {
    $p = rules_people();
    foreach (array('menu_permissions', 'workflows') as $t) {
        $f = array('id' => 'f1', 'createdBy' => 'a@x.co');
        ok(data_can_read($t, $f, $p['b']), "$t read");
        ok(data_can_write($t, null, $f, $p['a']), "$t create as self");
        ok(!data_can_write($t, null, $f, $p['b']), "$t create as someone else");
        ok(data_can_write($t, null, array('id' => 'f2'), $p['admin']), "$t admin creates");
        ok(data_can_write($t, $f, $f + array('label' => 'x'), $p['a']), "$t owner updates");
        ok(!data_can_write($t, $f, array('createdBy' => 'b@x.co') + $f, $p['a']), "$t owner cannot hand it to someone else");
        ok(!data_can_write($t, $f, $f + array('label' => 'x'), $p['b']), "$t other cannot update");
        ok(data_can_write($t, $f, null, $p['a']) && !data_can_write($t, $f, null, $p['b']) && data_can_write($t, $f, null, $p['admin']), "$t delete");
    }
});

test('rules: team tasks stay in their department and with their creator', function () {
    $p = rules_people();
    $t = array('id' => 't1', 'departmentId' => 'it', 'createdBy' => 'a@x.co');
    ok(data_can_read('team_tasks', $t, $p['b']));
    ok(data_can_write('team_tasks', null, $t, $p['a']), 'create in own department as self');
    ok(!data_can_write('team_tasks', null, array('departmentId' => 'hr') + $t, $p['a']), 'not in another department');
    ok(!data_can_write('team_tasks', null, $t, $p['b']), 'not as someone else');
    ok(data_can_write('team_tasks', $t, $t + array('lane' => 'done'), $p['a']), 'department member updates');
    ok(!data_can_write('team_tasks', $t, array('departmentId' => 'hr') + $t, $p['a']), 'cannot move department');
    ok(!data_can_write('team_tasks', $t, array('createdBy' => 'z@x.co') + $t, $p['a']), 'cannot change creator');
    ok(!data_can_write('team_tasks', $t, $t + array('lane' => 'done'), $p['b']), 'other department cannot update');
    ok(data_can_write('team_tasks', $t, null, $p['a']) && !data_can_write('team_tasks', $t, null, $p['b']), 'delete owner only');
    ok(data_can_write('team_tasks', $t, null, $p['admin']), 'admin deletes');
});

test('rules: knowledge articles by visibility', function () {
    $p = rules_people();
    $all = array('id' => 'k1', 'visibility' => 'all', 'createdBy' => 'b@x.co');
    $dept = array('id' => 'k2', 'visibility' => 'department', 'visibleDepartmentId' => 'hr', 'createdBy' => 'b@x.co', 'sharedWith' => array());
    $shared = array('sharedWith' => array('A@X.co')) + $dept;
    ok(data_can_read('kb_articles', $all, $p['a']), 'all');
    ok(data_can_read('kb_articles', $dept, $p['b']), 'own department');
    ok(data_can_read('kb_articles', $shared, $p['a']), 'shared by name (case)');
    ok(data_can_read('kb_articles', $dept, $p['admin']), 'admin');
    ok(data_can_write('kb_articles', null, $all, $p['b']), 'create as self');
    ok(!data_can_write('kb_articles', null, $all, $p['a']), 'not as someone else');
    ok(data_can_write('kb_articles', $all, $all + array('title' => 'x'), $p['b']) && !data_can_write('kb_articles', $all, $all + array('title' => 'x'), $p['a']), 'update');
    ok(data_can_write('kb_articles', $all, null, $p['admin']), 'admin deletes');
});

test('rules: department article hidden', function () {
    $p = rules_people();
    $dept = array('id' => 'k2', 'visibility' => 'department', 'visibleDepartmentId' => 'hr', 'createdBy' => 'b@x.co', 'sharedWith' => array());
    ok(!data_can_read('kb_articles', $dept, $p['a']), 'other department, not shared');
    $noDept = rule_user('c@x.co', null);
    ok(!data_can_read('kb_articles', $dept, $noDept), 'no department');
});

test('rules: drafts only for owner', function () {
    $p = rules_people();
    $d = array('id' => 'd1', 'createdBy' => 'a@x.co');
    ok(data_can_read('request_drafts', $d, $p['a']));
    ok(!data_can_read('request_drafts', $d, $p['b']), 'other user');
    ok(!data_can_read('request_drafts', $d, $p['admin']), 'admins neither (as in firestore.rules)');
    ok(data_can_write('request_drafts', null, $d, $p['a']) && !data_can_write('request_drafts', null, $d, $p['b']), 'create');
    ok(data_can_write('request_drafts', $d, $d + array('title' => 'x'), $p['a']), 'update');
    ok(!data_can_write('request_drafts', $d, array('createdBy' => 'b@x.co') + $d, $p['a']), 'cannot give it away');
    ok(data_can_write('request_drafts', $d, null, $p['a']) && !data_can_write('request_drafts', $d, null, $p['b']), 'delete');
});

test('rules: meta read by all, written by admin', function () {
    $p = rules_people();
    $m = array('id' => 'seed');
    ok(data_can_read('meta', $m, $p['a']));
    ok(!data_can_write('meta', null, $m, $p['a']));
    ok(data_can_write('meta', null, $m, $p['admin']));
});

test('rules: emails compared without case', function () {
    $p = rules_people();
    $d = array('id' => 'd1', 'createdBy' => 'A@X.CO');
    ok(data_can_read('request_drafts', $d, $p['a']));
});

test('rules: unknown table refused', function () {
    $p = rules_people();
    ok(!data_can_read('sessions', array(), $p['admin']));
    ok(!data_can_write('files', null, array(), $p['admin']), 'files go through the files API');
});
