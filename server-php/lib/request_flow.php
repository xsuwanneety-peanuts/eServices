<?php
// How a request moves through its approval steps, and who may act on it. Pure functions: requests_api.php
// uses them to write every result itself (slide V.5 p. 16), so the browser only says what was pressed.
// Two optional workflow settings change the plain "one step after another":
// - a step with checkOnce is skipped once it has an approved signature (Compliance)
// - a workflow with resubmitFromFirstApprover starts a fixed request again at step 1
// A step here is an entry of request.steps; $config is workflow.steps (null when there is none to use).

define('FLOW_UNASSIGNED', 'ยังไม่ได้กำหนดผู้อนุมัติ');

/** English department names, for "ทีม …" (the web's CORPORATE_DEPARTMENTS; a test keeps the two equal). */
function flow_department_names()
{
    return array(
        'executive' => 'Executive Office',
        'compliance_legal' => 'Office of the President',
        'internal_audit' => 'Internal Audit',
        'legal' => 'Legal',
        'new_venture' => 'New Venture, Business Development & Partnership',
        'it' => 'Information Technology',
        'sales' => 'Sales & Intermediary Distribution',
        'underwriting' => 'Underwriting (Non-Motor)',
        'claims' => 'Motor Claims',
        'claims_general' => 'Non-Motor Claims',
        'finance_invest' => 'Finance & Investment',
        'accounting_tax' => 'Accounting',
        'admin_procure' => 'Administrative & Procurement',
        'hr' => 'Human Resources',
    );
}

/** "English (Thai)" as written on documents (the web's departmentLabel()); null for an unknown department. */
function flow_department_label($id)
{
    $thai = array(
        'executive' => 'ผู้บริหาร',
        'compliance_legal' => 'สำนักกรรมการผู้จัดการ',
        'internal_audit' => 'สำนักตรวจสอบภายใน',
        'legal' => 'ฝ่ายกฎหมาย',
        'new_venture' => 'New Venture & BD',
        'it' => 'ฝ่ายเทคโนโลยีสารสนเทศ',
        'sales' => 'ฝ่ายพาณิชย์และพันธมิตรธุรกิจ',
        'underwriting' => 'ฝ่ายรับประกันภัยทั่วไป',
        'claims' => 'ฝ่ายสินไหมรถยนต์',
        'claims_general' => 'ฝ่ายสินไหมทั่วไป',
        'finance_invest' => 'ฝ่ายการเงินและการลงทุน',
        'accounting_tax' => 'ฝ่ายบัญชี',
        'admin_procure' => 'ฝ่ายธุรการ',
        'hr' => 'ฝ่ายทรัพยากรบุคคล',
    );
    $names = flow_department_names();
    return is_string($id) && isset($names[$id]) ? $names[$id] . ' (' . $thai[$id] . ')' : null;
}

/** The request has the same steps as the flow now (count and tasks); one made on an older flow keeps the plain rules. */
function flow_matches($steps, $config)
{
    if (!is_array($config) || count($config) !== count($steps)) return false;
    foreach ($steps as $i => $step) {
        if ($i > 0 && rule_field($step, 'task') !== rule_field($config[$i], 'task')) return false;
    }
    return true;
}

/** The step after $from that still needs someone; count($steps) when none is left (done). */
function flow_next($steps, $config, $from)
{
    $next = $from + 1;
    while ($next < count($steps) && !empty($config[$next]['checkOnce']) && $steps[$next]['status'] === 'approved') $next++;
    return $next;
}

/** Where a request sent back at $returnedAt starts again once the requester has fixed it. */
function flow_resubmit_start($workflow, $returnedAt)
{
    return !empty($workflow['resubmitFromFirstApprover']) ? min(1, $returnedAt) : $returnedAt;
}

/** A step to be decided again: no signature, no comment. One an admin signed in someone's place waits on that person. */
function flow_unsigned($step, $status)
{
    if (isset($step['inPlaceOf']) && is_array($step['inPlaceOf'])) $step = array_merge($step, $step['inPlaceOf']);
    unset($step['timestamp'], $step['digitalSignatureHash'], $step['comment'], $step['inPlace'], $step['inPlaceOf']);
    $step['status'] = $status;
    return $step;
}

/**
 * The steps of a request sent back at $returnedAt, starting again at $start. Step 0 and the steps after
 * $returnedAt stay. $fresh($i) gives the approver fields of step $i as at submission (a department step
 * goes back to the whole team, not to whoever signed it last).
 */
function flow_resubmit($steps, $config, $start, $returnedAt, $fresh)
{
    $reason = 'ตีกลับครั้งก่อน: ' . preg_replace('/^ตีกลับ: /u', '', (string) rule_field($steps[$returnedAt], 'comment', ''));
    foreach ($steps as $i => $step) {
        if ($i < $start || $i > $returnedAt) continue;
        if ($start === $returnedAt) {
            // Back to the same approver, keeping the earlier reason visible
            $steps[$i] = array_merge(flow_unsigned($step, 'pending'), array('comment' => $reason));
        } elseif ($i !== $start && $i !== $returnedAt && !empty($config[$i]['checkOnce']) && $step['status'] === 'approved') {
            continue;
        } else {
            $steps[$i] = array_merge(flow_unsigned($step, $i === $start ? 'pending' : 'waiting'), call_user_func($fresh, $i));
            if ($i === $returnedAt) $steps[$i]['comment'] = $reason;
        }
    }
    return $steps;
}

/**
 * Sent back from step $from to the earlier step $to (the head of accounting to the maker, slide 14): $to
 * waits again on the person who signed it, not on their whole team; the steps after it up to $from wait again.
 */
function flow_return_to($steps, $from, $to, $reason)
{
    foreach ($steps as $i => $step) {
        if ($i === $to) {
            unset($step['approverDepartmentId'], $step['inPlaceOf']);
            $steps[$i] = array_merge(flow_unsigned($step, 'pending'), array('comment' => "ส่งกลับผู้บันทึก: $reason"));
        } elseif ($i > $to && $i <= $from) {
            unset($step['timestamp'], $step['digitalSignatureHash']);
            $step['status'] = 'waiting';
            $steps[$i] = $step;
        }
    }
    return $steps;
}

/** An employee who can still be given work, or null. $employees: id => data. */
function flow_active_employee($employees, $id)
{
    return is_string($id) && isset($employees[$id]) && empty($employees[$id]['disabled']) ? $employees[$id] : null;
}

/** The approver fields of a step whose approver is this employee (null: nobody yet, an admin acts in their place). */
function flow_person_fields($step, $person)
{
    $out = $person !== null
        ? array('approverName' => (string) rule_field($person, 'name', ''), 'approverRole' => (string) rule_field($person, 'position', ''), 'approverEmail' => (string) rule_field($person, 'email', ''))
        : array('approverName' => FLOW_UNASSIGNED, 'approverRole' => (string) rule_field($step, 'title', ''), 'approverEmail' => '');
    if (!empty($step['task'])) $out['task'] = $step['task'];
    return $out;
}

/** The approver fields of workflow step $step for a request by $requestorId, looked up in $employees (id => data). */
function flow_approver($step, $requestorId, $employees)
{
    $type = rule_field($step, 'approverType');
    $dept = rule_field($step, 'approverDepartmentId');
    if ($type === 'department' && $dept) {
        $names = flow_department_names();
        $out = array('approverName' => 'ทีม ' . (isset($names[$dept]) ? $names[$dept] : $dept), 'approverRole' => (string) rule_field($step, 'title', ''), 'approverEmail' => '', 'approverDepartmentId' => $dept);
        if (!empty($step['task'])) $out['task'] = $step['task'];
        return $out;
    }
    $managerOf = function ($id) use ($employees) {
        return is_string($id) && isset($employees[$id]) ? rule_field($employees[$id], 'reportsToId') : null;
    };
    $person = null;
    if ($type === 'requester') $person = isset($employees[$requestorId]) ? $employees[$requestorId] : null;
    elseif ($type === 'reports_to') $person = flow_active_employee($employees, $managerOf($requestorId));
    // The line still runs through a switched-off manager to the one above them
    elseif ($type === 'reports_to_2') $person = flow_active_employee($employees, $managerOf($managerOf($requestorId)));
    elseif ($type === 'employee') $person = flow_active_employee($employees, rule_field($step, 'approverEmployeeId'));
    return flow_person_fields($step, $person);
}

function flow_is_open($request)
{
    return in_array(rule_field($request, 'status'), array('in_review', 'pending'), true);
}

/** The step the request waits on, or null. */
function flow_current_step($request)
{
    $steps = request_steps($request);
    $i = (int) rule_field($request, 'currentStepIndex', -1);
    return flow_is_open($request) && isset($steps[$i]) && rule_field($steps[$i], 'status') === 'pending' ? $steps[$i] : null;
}

/** Segregation of duties on a Vendor request: this person already signed a step that must be someone else's. */
function flow_duty_conflict($task, $steps, $email)
{
    $signed = array();
    foreach ($steps as $step) {
        $t = rule_field($step, 'task');
        if ($t && !isset($signed[$t])) {
            $signed[$t] = rule_field($step, 'status') === 'approved' && rule_email(rule_field($step, 'approverEmail')) === $email;
            // The head of accounting is named on their step, so they may not also key in what they will approve
            if ($task === 'vendor_review' && $t === 'vendor_approve' && rule_field($step, 'status') !== 'approved' && rule_email(rule_field($step, 'approverEmail')) === $email) return true;
        }
    }
    $conflicts = array('vendor_approve' => array('vendor_review'), 'vendor_maker' => array('vendor_review', 'vendor_approve'), 'vendor_checker' => array('vendor_maker'));
    foreach (isset($conflicts[$task]) ? $conflicts[$task] : array() as $other) {
        if (!empty($signed[$other])) return true;
    }
    return false;
}

/**
 * Why $user may not decide the current step: '' (they may), 'closed' (nothing waits), 'not_yours',
 * 'self' (their own Vendor request, slide 16) or 'duty' (they signed a step that must be someone else's).
 * An admin may act in anyone's place, but not past the last two.
 */
function flow_may_act($request, $user)
{
    $step = flow_current_step($request);
    if ($step === null) return 'closed';
    $email = rule_email($user['email']);
    $named = $email !== '' && rule_email(rule_field($step, 'approverEmail')) === $email;
    if (empty($user['isAdmin']) && !$named && !rule_in_department(rule_field($step, 'approverDepartmentId'), $user)) return 'not_yours';
    if (request_is_vendor($request)) {
        if (request_is_mine($request, $user)) return 'self';
        if (flow_duty_conflict(rule_field($step, 'task'), request_steps($request), $email)) return 'duty';
    }
    return '';
}

/** Where what the person recorded on a step is kept: array(form, field), or null when the step records nothing. */
function flow_record_field($task, $action)
{
    if ($action !== 'approve' && !($action === 'return' && $task === 'vendor_head_check')) return null;
    $fields = array(
        'vendor_head_check' => array('vendorMaster', 'headCheck'),
        'vendor_compliance' => array('vendorMaster', 'compliance'),
        'vendor_review' => array('vendorMaster', 'review'),
        'vendor_maker' => array('vendorMaster', 'maker'),
        'vendor_checker' => array('vendorMaster', 'checker'),
        'it_work' => array('itRequest', 'work'),
        'acceptance' => array('itRequest', 'acceptance'),
    );
    return isset($fields[$task]) ? $fields[$task] : null;
}
