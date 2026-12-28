<?php
// Who may see a request, its files and its history (spec 2026-12-28-request-access). Pure functions,
// except the two that read the Employee Directory.
// The server keeps who a request has reached on the request itself, in `access`: {emails, departments}.
// It is worked out here on every write, only ever grows, and is never taken from or sent to the browser.

/** A Vendor Master Request: colleagues of a named approver do not see it. */
function request_is_vendor($data)
{
    return !empty($data['vendorMaster']);
}

function request_steps($data)
{
    return isset($data['steps']) && is_array($data['steps']) ? $data['steps'] : array();
}

/** A request's `access` as two clean lists. */
function request_access_of($data)
{
    $access = is_array($data) && isset($data['access']) && is_array($data['access']) ? $data['access'] : array();
    return array(
        'emails' => isset($access['emails']) && is_array($access['emails']) ? $access['emails'] : array(),
        'departments' => isset($access['departments']) && is_array($access['departments']) ? $access['departments'] : array(),
    );
}

/**
 * `access` for $after: what $before had, plus every step that has been reached (not 'waiting') and
 * whoever handed a step on. $actingInPlace: an admin who signed someone else's step, not added (admins
 * see everything, and their department must not come along).
 */
function request_access_after($before, $after, $actingInPlace = '')
{
    $access = request_access_of($before);
    $skip = rule_email($actingInPlace);
    foreach (request_steps($after) as $i => $step) {
        if ($i === 0 || !is_array($step)) continue;
        foreach (isset($step['forwards']) && is_array($step['forwards']) ? $step['forwards'] : array() as $f) {
            $access['emails'][] = rule_email(rule_field($f, 'fromEmail'));
        }
        if (rule_field($step, 'status', 'waiting') === 'waiting') continue;
        $email = rule_email(rule_field($step, 'approverEmail'));
        if ($email !== $skip) $access['emails'][] = $email;
        $dept = rule_field($step, 'approverDepartmentId');
        if (is_string($dept)) $access['departments'][] = $dept;
    }
    foreach ($access as $k => $list) {
        $list = array_values(array_unique(array_filter($list, function ($v) {
            return is_string($v) && $v !== '';
        })));
        sort($list);
        $access[$k] = $list;
    }
    return $access;
}

/** Is $user the person who sent this request? */
function request_is_mine($data, $user)
{
    $email = rule_email($user['email']);
    if ($email !== '' && rule_email(rule_field($data, 'requestorEmail')) === $email) return true;
    $id = rule_field($data, 'requestorId');
    return is_string($id) && $id !== '' && isset($user['employeeId']) && $user['employeeId'] === $id;
}

/** $deptByEmail: departments_by_email(), for "colleagues of a named approver" (not on a Vendor request). */
function request_can_see($data, $user, $deptByEmail)
{
    if (!empty($user['isAdmin']) || request_is_mine($data, $user)) return true;
    $access = request_access_of($data);
    $email = rule_email($user['email']);
    if ($email !== '' && in_array($email, $access['emails'], true)) return true;
    foreach ($access['departments'] as $dept) {
        if (rule_in_department($dept, $user)) return true;
    }
    if (request_is_vendor($data)) return false;
    foreach ($access['emails'] as $e) {
        if (isset($deptByEmail[$e]) && rule_in_department($deptByEmail[$e], $user)) return true;
    }
    return false;
}

/** Sign-in email (lower case) => department, from the Employee Directory. */
function departments_by_email($store)
{
    $out = array();
    foreach ($store->rows('employees', 0) as $row) {
        $email = $row['deleted'] ? '' : rule_email(rule_field($row['data'], 'email'));
        if ($email !== '') $out[$email] = rule_field($row['data'], 'departmentId');
    }
    return $out;
}

/** Changes whenever what $user may see may have changed without the requests changing: the web then reads all again. */
function access_key($store, $user)
{
    $latest = 0;
    foreach ($store->rows('employees', 0) as $row) $latest = max($latest, $row['updated_at']);
    return sha1(json_encode(array($user['email'], !empty($user['isAdmin']), $user['role'], $user['departmentId'], $latest)));
}
