<?php
// Requests are written here and nowhere else (spec 2026-12-28-request-access): the browser says what was
// filled in or pressed, and this file works out who may do it and writes the steps, the history and the
// alerts itself, all in one transaction. What was decided can therefore not be changed afterwards.
// Never logs data, emails or ids.

/** A request that is refused: getMessage() is for the person, status the HTTP one, reason for the web. */
class RequestRefused extends Exception
{
    public $status;
    public $reason;

    public function __construct($status, $message, $reason = '')
    {
        parent::__construct($message);
        $this->status = $status;
        $this->reason = $reason;
    }
}

/** What each standard form keeps its content in, and where its request number is printed. */
function request_templates()
{
    return array(
        'memo' => array('memo', 'docNo'),
        'it_request' => array('itRequest', null),
        'po_request' => array('poRequest', 'refNo'),
        'quotation' => array('quotation', 'docNo'),
        'vendor_master' => array('vendorMaster', 'docNo'),
    );
}

/** Parts of a form that the people handling it fill in, never the requester. */
function request_handler_fields()
{
    return array(
        'vendorMaster' => array('headCheck', 'compliance', 'review', 'maker', 'checker'),
        'itRequest' => array('work', 'acceptance'),
    );
}

/** dd.mm.yyyy hh:mm, Thai time, as every stamp on a request. */
function request_stamp($nowMs)
{
    return gmdate('d.m.Y H:i', (int) floor($nowMs / 1000) + 7 * 3600);
}

/** The Employee Directory: id => data. */
function request_employees($store)
{
    $out = array();
    foreach ($store->rows('employees', 0) as $row) {
        if (!$row['deleted']) $out[$row['id']] = array_merge($row['data'], array('id' => $row['id']));
    }
    return $out;
}

/** The signed-in person as written on documents. Admins may have no directory entry. */
function request_person($user, $employees)
{
    $e = isset($user['employeeId'], $employees[$user['employeeId']]) ? $employees[$user['employeeId']] : null;
    $text = function ($field, $else) use ($e) {
        $v = rule_field($e, $field);
        return is_string($v) && $v !== '' ? $v : $else;
    };
    return array(
        'id' => $e === null ? '' : (string) $user['employeeId'],
        'name' => $text('name', $user['email']),
        'email' => $text('email', $user['email']),
        'position' => $text('position', $e === null ? 'ผู้ดูแลระบบ' : ''),
        'department' => $text('departmentName', ''),
    );
}

/** The employee with this email who can still be given work, or null. */
function request_active_by_email($employees, $email)
{
    $email = rule_email($email);
    if ($email === '') return null;
    foreach ($employees as $e) {
        if (rule_email(rule_field($e, 'email')) === $email) return empty($e['disabled']) ? $e : null;
    }
    return null;
}

// ---------------------------------------------------------------- history and alerts

/** Every history row of a request, oldest first. */
function request_history($store, $requestId)
{
    $rows = $store->find('request_history', 'request_id', $requestId);
    usort($rows, function ($a, $b) {
        return $a['updated_at'] < $b['updated_at'] ? -1 : 1;
    });
    return array_map(function ($row) {
        return array_merge($row['data'], array('id' => $row['id']));
    }, $rows);
}

/**
 * Adds one history row. A resubmit opens the next round. $id: only for rows that must not be written
 * twice (refused tries). Returns false when that id is already there.
 */
function request_history_add($store, $request, $user, $action, $stepIndex, $comment, $record, $nowMs, $id = null)
{
    if ($id !== null && $store->get('request_history', $id) !== null) return false;
    $round = $action === 'resubmit' ? 2 : 1;
    foreach (request_history($store, $request['id']) as $h) {
        if ($h['action'] === 'resubmit') $round++;
    }
    $steps = request_steps($request);
    $person = request_person($user, request_employees($store));
    $row = array(
        'requestId' => $request['id'],
        'round' => $round,
        'stepIndex' => $stepIndex,
        'stepTitle' => isset($steps[$stepIndex]) ? (string) rule_field($steps[$stepIndex], 'stepTitle', '') : '',
        'action' => $action,
        'byEmail' => rule_email($user['email']),
        'byName' => $person['name'],
        'at' => request_stamp($nowMs),
        'ms' => (int) $nowMs,
        'comment' => (string) $comment,
    );
    if ($record !== null) $row['record'] = $record;
    $store->put('request_history', array('id' => $id !== null ? $id : 'h-' . bin2hex(random_bytes(12)), 'data' => $row));
    return true;
}

/**
 * An alert in the system for one person. $kind: 'approval' (their turn), 'completed' (their request is
 * approved) or 'blocked' (someone tried what they may not; for the head of accounting).
 */
function request_notify($store, $request, $kind, $toEmail, $toName, $senderName, $stepTitle, $nowMs, $id = null)
{
    if (rule_email($toEmail) === '') return;
    if ($id !== null && $store->get('notifications', $id) !== null) return;
    $id = $id !== null ? $id : 'email-' . bin2hex(random_bytes(12));
    $data = array(
        'id' => $id,
        'kind' => $kind,
        'requestId' => $request['id'],
        'requestCode' => (string) rule_field($request, 'code', ''),
        'requestTitle' => (string) rule_field($request, 'title', ''),
        'recipientEmail' => $toEmail,
        'recipientName' => $toName,
        'senderName' => $senderName,
        'stepTitle' => $stepTitle,
        'createdAt' => request_stamp($nowMs),
        'read' => false,
    );
    if (rule_field($request, 'amount') !== null) $data['amount'] = $request['amount'];
    // Newest first on the web, which lists by _order
    $store->put('notifications', array('id' => $id, 'data' => $data, 'sort_order' => -1 * (float) $nowMs));
}

/** Tells whoever step $i waits on, unless the flow has that step's alert switched off. */
function request_notify_step($store, $request, $i, $stepConfig, $senderName, $nowMs)
{
    if (rule_field($stepConfig, 'sendEmailNotification', true) === false) return;
    $step = $request['steps'][$i];
    request_notify($store, $request, 'approval', rule_field($step, 'approverEmail'), (string) rule_field($step, 'approverName', ''), $senderName, (string) rule_field($step, 'stepTitle', ''), $nowMs);
}

// ---------------------------------------------------------------- what the browser may fill in

/** The attachments as sent, only their known fields. */
function request_clean_attachments($list)
{
    $out = array();
    foreach (is_array($list) ? array_values($list) : array() as $a) {
        if (is_array($a)) $out[] = array_intersect_key($a, array_flip(array('id', 'name', 'size', 'type', 'chunks', 'label')));
    }
    return $out;
}

/** A form's content without the parts that others fill in. */
function request_clean_form($key, $form)
{
    $theirs = request_handler_fields();
    return array_diff_key($form, array_flip(isset($theirs[$key]) ? $theirs[$key] : array()));
}

/** $text with the number the browser guessed replaced by the one given here. */
function request_swap_code($text, $guess, $code)
{
    return is_string($text) ? str_replace($guess, $code, $text) : $text;
}

/** The form's template content key of a sent request ('' when it is a form without a layout), or null when they do not match. */
function request_template_key($sent, $form)
{
    $templates = request_templates();
    $template = $form === null ? null : rule_field($form, 'template');
    $want = is_string($template) && isset($templates[$template]) ? $templates[$template][0] : '';
    foreach ($templates as $t) {
        if (!empty($sent[$t[0]]) && $t[0] !== $want) return null;
    }
    return $want === '' || (!empty($sent[$want]) && is_array($sent[$want])) ? $want : null;
}

/**
 * The form and flow a new request names, checked against each other: with the Vendor form's data but
 * someone's own flow, Compliance and Accounting would never see it. Returns array($form|null, $flow, $key).
 */
function request_form_and_flow($store, $sent)
{
    $get = function ($table, $id) use ($store) {
        $row = is_string($id) && $id !== '' && strlen($id) <= 100 ? $store->get($table, $id) : null;
        return $row === null ? null : array_merge($row['data'], array('id' => $row['id']));
    };
    $refuse = new RequestRefused(400, 'แบบฟอร์มกับขั้นตอนไม่ตรงกัน');
    $flow = $get('workflows', rule_field($sent, 'workflowId'));
    if ($flow === null || empty($flow['steps']) || !is_array($flow['steps'])) throw $refuse;
    $formId = rule_field($sent, 'formId');
    if ($formId === null) {
        // The older IT request window names only the flow; never the flow of a standard form
        $form = null;
        if (rule_field($get('menu_permissions', rule_field($flow, 'formId')), 'template')) throw $refuse;
    } else {
        $form = $get('menu_permissions', $formId);
        if ($form === null) throw $refuse;
        $own = rule_field($form, 'workflowId');
        if ($own ? $own !== $flow['id'] : rule_field($flow, 'formId') !== $form['id']) throw $refuse;
        // Standard forms come with the system; nobody "made" them
        if (rule_field($form, 'template') && rule_email(rule_field($form, 'createdBy')) !== '') throw $refuse;
    }
    $key = request_template_key($sent, $form);
    if ($key === null) throw $refuse;
    return array($form, $flow, $key);
}

// ---------------------------------------------------------------- a new request

/** The steps of a new request, and the flow's settings for each: array($steps, $configs). */
function request_first_steps($form, $flow, $sent, $person, $employees, $nowMs)
{
    $configs = array_values($flow['steps']);
    $picked = array_values(request_steps($sent));
    $chosen = function ($i) use ($picked, $employees) {
        $e = isset($picked[$i]) ? request_active_by_email($employees, rule_field($picked[$i], 'approverEmail')) : null;
        if ($e === null) throw new RequestRefused(400, 'กรุณาเลือกผู้อนุมัติที่ยังใช้งานระบบให้ครบทุกขั้น');
        return $e;
    };
    $steps = array(array(
        'stepIndex' => 0,
        'stepTitle' => (string) rule_field($configs[0], 'title', ''),
        'approverName' => $person['name'],
        'approverRole' => $person['position'],
        'approverEmail' => $person['email'],
        'status' => 'approved',
        'timestamp' => request_stamp($nowMs),
        'comment' => 'ส่งคำร้องขอผ่านระบบ DeskOS เรียบร้อยแล้ว',
        'digitalSignatureHash' => 'DIGI-SIGN-CREATED-' . (int) $nowMs . '-AUTH',
    ));
    for ($i = 1; $i < count($configs); $i++) {
        $who = rule_field($configs[$i], 'approverType') === 'requester_picks'
            ? flow_person_fields($configs[$i], $chosen($i))
            : flow_approver($configs[$i], $person['id'], $employees);
        $steps[] = array_merge(array('stepIndex' => $i, 'stepTitle' => (string) rule_field($configs[$i], 'title', '')), $who, array('status' => 'waiting'));
    }
    $fixed = count($configs);
    if (count($picked) > $fixed) {
        if (!rule_field($form, 'requesterAddsSteps') || count($picked) > $fixed + 20) throw new RequestRefused(400, 'แบบฟอร์มกับขั้นตอนไม่ตรงกัน');
        for ($i = $fixed; $i < count($picked); $i++) {
            $title = mb_substr((string) rule_field($picked[$i], 'stepTitle', ''), 0, 200);
            $config = array('title' => $title);
            $steps[] = array_merge(array('stepIndex' => $i, 'stepTitle' => $title), flow_person_fields($config, $chosen($i)), array('status' => 'waiting'));
            $configs[] = $config;
        }
    }
    if (count($steps) < 2) throw new RequestRefused(400, 'กรุณาเลือกผู้รับคำร้องอย่างน้อย 1 คน');
    $steps[1]['status'] = 'pending';
    return array($steps, $configs);
}

/** Stores a new request from what the browser sent: array('row' => stored row) or array('error', 'status'). */
function request_create($store, $id, $sent, $user, $nowMs)
{
    try {
        return array('row' => $store->atomic(function () use ($store, $id, $sent, $user, $nowMs) {
            // A deleted request's history and files must not pass to a new one
            if ($store->find('request_history', 'request_id', $id)) throw new RequestRefused(400, 'กรุณาส่งคำร้องอีกครั้ง');
            $guess = rule_field($sent, 'code');
            if (!is_string($guess) || !preg_match('/^[A-Za-z][A-Za-z0-9]{0,19}-\d{4}-\d{1,9}$/', $guess)) throw new RequestRefused(400, 'เลขที่คำร้องไม่ถูกต้อง');
            list($form, $flow, $key) = request_form_and_flow($store, $sent);
            $employees = request_employees($store);
            $person = request_person($user, $employees);
            list($steps, $configs) = request_first_steps($form, $flow, $sent, $person, $employees, $nowMs);

            // Only what a requester fills in; everything else below is the server's
            $r = array('id' => $id);
            foreach (array('title', 'category', 'departmentId', 'itilCategory', 'itRequestCategory', 'subCategory', 'urgency', 'impact',
                'priority', 'assignedTo', 'ticketCategory', 'details', 'formId') as $f) {
                if (isset($sent[$f]) && is_string($sent[$f])) $r[$f] = $sent[$f];
            }
            if (isset($sent['amount']) && is_numeric($sent['amount'])) $r['amount'] = $sent['amount'];
            if (isset($sent['answers']) && is_array($sent['answers'])) $r['answers'] = $sent['answers'];
            if (empty($r['title'])) $r['title'] = 'คำร้องขอใช้บริการทั่วไป';
            if (empty($r['category'])) $r['category'] = (string) rule_field($flow, 'formTitle', '');
            if (!isset($r['departmentId']) || !array_key_exists($r['departmentId'], flow_department_names())) $r['departmentId'] = $user['departmentId'] ? $user['departmentId'] : 'it';
            $r['attachments'] = request_clean_attachments(rule_field($sent, 'attachments'));
            if (!request_link_files($store, $r, $id, $user)) throw new RequestRefused(400, 'ไฟล์แนบไม่ถูกต้อง');

            $code = data_assign_code($store, $guess, $nowMs);
            $r['code'] = $code;
            $r['details'] = request_swap_code(isset($r['details']) ? $r['details'] : '', $guess, $code);
            foreach (isset($r['answers']) ? $r['answers'] : array() as $i => $a) {
                if (isset($a['value'])) $r['answers'][$i]['value'] = request_swap_code($a['value'], $guess, $code);
            }
            if ($key !== '') {
                $r[$key] = request_clean_form($key, $sent[$key]);
                foreach (request_templates() as $t) {
                    if ($t[0] === $key && $t[1] !== null) $r[$key][$t[1]] = $code;
                }
                if ($key === 'vendorMaster') $r[$key]['requestedBy'] = $person['name'];
            }
            $r = array_merge($r, array(
                'requestorId' => $person['id'],
                'requestorName' => $person['name'],
                'requestorEmail' => $person['email'],
                'requestorDepartment' => $person['department'],
                'createdAt' => request_stamp($nowMs),
                'updatedAt' => request_stamp($nowMs),
                'status' => 'in_review',
                'workflowId' => $flow['id'],
                'currentStepIndex' => 1,
                'steps' => $steps,
            ));
            $r['access'] = request_access_after(null, $r);
            $row = $store->put('requests', array('id' => $id, 'data' => $r, 'sort_order' => -1 * (float) $nowMs));
            request_history_add($store, $r, $user, 'submit', 0, '', null, $nowMs);
            $from = $person['name'] . ($person['department'] !== '' ? ' (' . $person['department'] . ')' : '');
            request_notify_step($store, $r, 1, $configs[1], $from, $nowMs);
            return $row;
        }));
    } catch (RequestRefused $e) {
        return array('error' => $e->getMessage(), 'status' => $e->status);
    }
}
