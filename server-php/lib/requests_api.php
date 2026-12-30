<?php
// Requests are written here and nowhere else (spec 2026-12-28-request-access): the browser says what was
// filled in or pressed, and this file works out who may do it and writes the steps, the history and the
// alerts itself, all in one transaction. What was decided can therefore not be changed afterwards.
//   POST /api/requests/{id}/actions  {action, stepIndex, expectedUpdatedAt, comment?, record?, texts?, form?,
//        attachments?, toEmployeeId?, workStatus?, text?, updateId?}
//        -> {row}   400 not complete, 403 {error, reason}, 404 (also when not theirs to see),
//                   409 {error, reason: stale|decided, current}
//   GET  /api/requests/{id}/history  -> {rows}, oldest first; refused tries for admins only
//   GET  /api/dashboard              -> {requests}: where open ones wait, for directors and admins
// A new request comes in through PUT /api/data/requests/{id} (request_create).
// Never logs data, emails or ids.

/** A request that is refused: getMessage() is for the person, status the HTTP one, reason for the web. */
class RequestRefused extends Exception
{
    public $status;
    public $reason;
    /** Why a try at a decision was refused; '' when it is not one to keep on record. */
    public $attempt = '';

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
    $label = flow_department_label(rule_field($e, 'departmentId'));
    return array(
        'id' => $e === null ? '' : (string) $user['employeeId'],
        'name' => $text('name', $user['email']),
        'email' => $text('email', $user['email']),
        'position' => $text('position', $e === null ? 'ผู้ดูแลระบบ' : ''),
        // The name of today, not the one saved on the person when they were added
        'department' => $label !== null ? $label : $text('departmentName', ''),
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

/** Every history row of a request, oldest first (by when it happened: the upgrade adds earlier ones later). */
function request_history($store, $requestId)
{
    $rows = $store->find('request_history', 'request_id', $requestId);
    usort($rows, function ($a, $b) {
        $when = array((float) rule_field($a['data'], 'ms', 0) - (float) rule_field($b['data'], 'ms', 0), $a['updated_at'] - $b['updated_at']);
        return ($when[0] != 0 ? $when[0] : $when[1]) < 0 ? -1 : 1;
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
            // The same person sending it again (the first answer never reached them): one request, not two
            $stored = $store->get('requests', $id);
            if ($stored !== null) {
                if (rule_email(rule_field($stored['data'], 'requestorEmail')) !== rule_email($user['email'])) throw new RequestRefused(403, 'ระบบอัปเดตแล้ว กรุณารีเฟรชหน้า');
                return $stored;
            }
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

// ---------------------------------------------------------------- what happens to it afterwards

/** Actions that decide the step a request waits on; a refused try at one of these is kept on record. */
function request_decisions()
{
    return array('approve', 'return', 'return_to_step', 'decline', 'forward');
}

/** Trimmed text of a body field, at most 5,000 characters. */
function request_text($body, $field)
{
    $v = rule_field($body, $field);
    return is_string($v) ? trim(mb_substr($v, 0, 5000)) : '';
}

/** The person (or department) of the current step is in $user's department; once finished, of any step. */
function request_team_has_it($request, $user, $deptByEmail)
{
    $steps = array_slice(request_steps($request), 1);
    if (flow_is_open($request)) {
        $now = flow_current_step($request);
        $steps = $now === null ? array() : array($now);
    }
    foreach ($steps as $step) {
        $email = rule_email(rule_field($step, 'approverEmail'));
        if (rule_in_department(rule_field($step, 'approverDepartmentId'), $user)) return true;
        if ($email !== '' && isset($deptByEmail[$email]) && rule_in_department($deptByEmail[$email], $user)) return true;
    }
    return false;
}

/** Whom a step waits on, to be put back when it is opened again (flow_unsigned). */
function request_approver_of($step)
{
    return array_intersect_key($step, array_flip(array('approverName', 'approverRole', 'approverEmail', 'approverDepartmentId')));
}

/** An admin deciding a step that is neither theirs nor their department's. */
function request_in_place($step, $user)
{
    return !empty($user['isAdmin']) && rule_email(rule_field($step, 'approverEmail')) !== rule_email($user['email'])
        && !rule_in_department(rule_field($step, 'approverDepartmentId'), $user);
}

/** The step signed by $person: whatever it was waiting for is theirs now. */
function request_signed($step, $status, $person, $user, $comment, $nowMs)
{
    $stamp = array('approved' => 'DIGI-STAMP', 'rejected' => 'DIGI-REJECT');
    $inPlace = request_in_place($step, $user);
    $waitedOn = request_approver_of($step);
    unset($step['inPlace'], $step['inPlaceOf']);
    $step = array_merge($step, array(
        'status' => $status,
        'approverName' => $person['name'],
        'approverRole' => $person['position'],
        'approverEmail' => $person['email'],
        'timestamp' => request_stamp($nowMs),
        'comment' => $comment,
        'digitalSignatureHash' => $stamp[$status] . '-' . (int) $nowMs . '-' . strtoupper($status) . '-' . $person['id'],
    ));
    // Their department must not get to see the request because of it (lib/request_access.php)
    if ($inPlace) $step = array_merge($step, array('inPlace' => true, 'inPlaceOf' => $waitedOn));
    return $step;
}

/** What the person recorded on the step, put where it belongs: array($request, $record|null). */
function request_apply_record($request, $task, $action, $body)
{
    $sent = rule_field($body, 'record');
    $where = flow_record_field($task, $action);
    if ($sent === null || $sent === array()) {
        // The requester's head reads the request and decides (until 2026-12-29 each item was ticked)
        if ($where !== null && $action === 'approve' && $task !== 'vendor_head_check') throw new RequestRefused(400, 'ขั้นนี้ต้องกรอกข้อมูลในหน้าคำร้อง');
        return array($request, null);
    }
    if ($where === null || !is_array($sent) || array_keys($sent) !== array($where[1]) || !is_array($sent[$where[1]]) || empty($request[$where[0]])) {
        throw new RequestRefused(400, 'ข้อมูลที่บันทึกไม่ใช่ของขั้นนี้');
    }
    $request[$where[0]][$where[1]] = $sent[$where[1]];
    return array($request, $sent);
}

/**
 * A new vendor needs a code of its own: with one already in the register, the approval would write over that
 * vendor. Asked again at every later step, as another request may have taken the code in between.
 */
function request_check_new_code($store, $request, $task)
{
    $vm = rule_field($request, 'vendorMaster', array());
    if (!request_is_vendor($request) || rule_field($vm, 'action') !== 'create' || ($code = vendor_code_given($vm)) === '') return;
    $owner = vendor_with_code($store, $code);
    if ($owner === null) return;
    $name = rule_field($owner, 'name');
    throw new RequestRefused(400, "Vendor Code $code " . (is_string($name) && $name !== '' ? "เป็นของ \"$name\"" : 'มี') . ' ในทะเบียนอยู่แล้ว '
        . ($task === 'vendor_approve' ? 'กรุณาส่งกลับผู้บันทึกเพื่อแก้รหัส' : 'กรุณาใช้รหัสอื่น'), 'code_taken');
}

/** The summary texts the web writes from the form's data. $all: the title too, and answers not sent are dropped. */
function request_apply_texts($request, $body, $all)
{
    $texts = rule_field($body, 'texts');
    if (!is_array($texts)) return $request;
    if (isset($texts['details']) && is_string($texts['details'])) $request['details'] = $texts['details'];
    if (isset($texts['answers']) && is_array($texts['answers'])) $request['answers'] = $texts['answers'];
    elseif ($all) unset($request['answers']);
    if ($all && isset($texts['title']) && is_string($texts['title']) && trim($texts['title']) !== '') $request['title'] = $texts['title'];
    return $request;
}

/** Closes the alerts asking someone to decide this request. */
function request_close_alerts($store, $requestId, $taken)
{
    foreach ($store->rows('notifications', 0) as $row) {
        $n = $row['data'];
        if ($row['deleted'] || rule_field($n, 'requestId') !== $requestId || rule_field($n, 'actionTaken') || rule_field($n, 'kind') === 'blocked') continue;
        $row['data'] = array_merge($n, array('read' => true, 'actionTaken' => $taken));
        $store->put('notifications', $row);
    }
}

/** The flow as it is now, and its steps when the request still has the same ones: array($flow|null, $configs). */
function request_flow_now($store, $request)
{
    $id = rule_field($request, 'workflowId');
    $row = is_string($id) && $id !== '' && strlen($id) <= 100 ? $store->get('workflows', $id) : null;
    $configs = $row !== null && isset($row['data']['steps']) && is_array($row['data']['steps']) ? $row['data']['steps'] : array();
    return $row !== null && flow_matches(request_steps($request), $configs) ? array($row['data'], $configs) : array(null, $configs);
}

/**
 * Carries out one decision on the current step. Returns array($request after, history: array($comment, $record),
 * alerts: array of functions to call once it is stored). Permission is checked before this.
 */
function request_decide($store, $request, $action, $body, $user, $person, $employees, $nowMs)
{
    $at = (int) $request['currentStepIndex'];
    $step = $request['steps'][$at];
    $task = (string) rule_field($step, 'task', '');
    $comment = request_text($body, 'comment');
    $system = 'ระบบเอกสารภายในองค์กร DeskOS';
    list($flow, $configs) = request_flow_now($store, $request);
    $tell = function ($i, $sender) use ($store, $configs, $nowMs) {
        return function ($r) use ($store, $configs, $nowMs, $i, $sender) {
            request_notify_step($store, $r, $i, isset($configs[$i]) ? $configs[$i] : null, $sender, $nowMs);
        };
    };
    if ($action !== 'approve' && $action !== 'forward' && $comment === '') throw new RequestRefused(400, 'กรุณาระบุเหตุผล');
    list($request, $record) = request_apply_record($request, $task, $action, $body);

    if ($action === 'approve') {
        request_check_new_code($store, $request, $task);
        // The summary texts change with what was recorded; the last Vendor step adds the Vendor Code to them
        if ($record !== null || $task === 'vendor_approve') $request = request_apply_texts($request, $body, false);
        $comment = $comment !== '' ? $comment : 'อนุมัติเรียบร้อย';
        $request['steps'][$at] = request_signed($step, 'approved', $person, $user, $comment, $nowMs);
        $next = flow_next($request['steps'], $flow === null ? null : $configs, $at);
        if ($next < count($request['steps'])) {
            $request['steps'][$next]['status'] = 'pending';
            $request['currentStepIndex'] = $next;
            $request['status'] = 'in_review';
            return array($request, array($comment, $record), $tell($next, "$system (ส่งต่อจาก {$person['name']})"));
        }
        $request['status'] = 'approved';
        return array($request, array($comment, $record), function ($r) use ($store, $user, $person, $system, $nowMs) {
            if (request_is_mine($r, $user)) return;
            $vm = rule_field($r, 'vendorMaster', array());
            $code = rule_field(rule_field($vm, 'maker'), 'vendorCode');
            if (!$code) $code = rule_field(rule_field(rule_field($vm, 'review'), 'setup'), 'vendorCode');
            request_notify($store, $r, 'completed', rule_field($r, 'requestorEmail'), (string) rule_field($r, 'requestorName', ''),
                "$system (อนุมัติขั้นสุดท้ายโดย {$person['name']})", is_string($code) && $code !== '' ? "อนุมัติเรียบร้อย · Vendor Code: $code" : 'อนุมัติเรียบร้อย', $nowMs);
        });
    }
    if ($action === 'return') {
        $request['steps'][$at] = request_signed($step, 'rejected', $person, $user, "ตีกลับ: $comment", $nowMs);
        $request['status'] = 'returned';
        return array($request, array($comment, $record), null);
    }
    if ($action === 'forward') {
        $formId = rule_field($request, 'formId');
        $form = is_string($formId) && $formId !== '' ? $store->get('menu_permissions', $formId) : null;
        if ($form === null || empty($form['data']['requesterAddsSteps']) || !empty($form['data']['template'])) throw new RequestRefused(400, 'แบบฟอร์มนี้ส่งต่อไม่ได้');
        $to = flow_active_employee($employees, rule_field($body, 'toEmployeeId'));
        if ($to === null || rule_email(rule_field($to, 'email')) === '' || rule_email($to['email']) === rule_email(rule_field($step, 'approverEmail'))) {
            throw new RequestRefused(400, 'กรุณาเลือกคนที่จะส่งต่อให้');
        }
        $forward = array('fromName' => $person['name'], 'fromEmail' => $person['email'], 'toName' => (string) rule_field($to, 'name', ''), 'toEmail' => $to['email'], 'reason' => $comment, 'at' => request_stamp($nowMs));
        if (request_in_place($step, $user)) $forward['inPlace'] = true;
        $forwards = isset($step['forwards']) && is_array($step['forwards']) ? $step['forwards'] : array();
        // A step open to a whole department now belongs to the one person it was given to
        unset($step['approverDepartmentId']);
        $request['steps'][$at] = array_merge($step, array(
            'approverName' => $forward['toName'], 'approverRole' => (string) rule_field($to, 'position', ''), 'approverEmail' => $to['email'],
            'forwards' => array_merge($forwards, array($forward)),
        ));
        return array($request, array($comment, array('toName' => $forward['toName'], 'toEmail' => $forward['toEmail'])), $tell($at, "$system (ส่งต่อจาก {$person['name']})"));
    }

    // Only the head of accounting's step: turn down for good, or back to whoever keyed it in
    if ($task !== 'vendor_approve') throw new RequestRefused(400, 'ขั้นนี้ทำรายการนี้ไม่ได้');
    if ($action === 'decline') {
        $request['steps'][$at] = request_signed($step, 'rejected', $person, $user, "ไม่อนุมัติ: $comment", $nowMs);
        $request['status'] = 'rejected';
        return array($request, array($comment, null), null);
    }
    foreach ($request['steps'] as $to => $s) {
        if ($to >= $at || rule_field($s, 'task') !== 'vendor_review') continue;
        $request['steps'] = flow_return_to($request['steps'], $at, $to, $comment);
        $request['currentStepIndex'] = $to;
        return array($request, array($comment, null), $tell($to, "{$person['name']} (ส่งกลับให้แก้ไข)"));
    }
    throw new RequestRefused(400, 'ขั้นนี้ทำรายการนี้ไม่ได้');
}

/** The requester sends a returned request again; same return value as request_decide(). */
function request_resubmit($store, $id, $request, $body, $user, $person, $employees, $nowMs)
{
    $steps = $request['steps'];
    $returnedAt = -1;
    foreach ($steps as $i => $s) {
        if ($returnedAt < 0 && rule_field($s, 'status') === 'rejected') $returnedAt = $i;
    }
    if ($returnedAt < 1) throw new RequestRefused(409, 'คำร้องนี้ไม่ได้ถูกตีกลับ', 'decided');

    // The form as filled in now. The number, the date, the name and what others recorded are kept, except
    // the Vendor checks that are made again on the changed data (Compliance looked at it once and stays)
    $form = rule_field($body, 'form');
    foreach (is_array($form) ? $form : array() as $key => $sent) {
        if (!is_array($sent) || empty($request[$key]) || !in_array($key, array_column(request_templates(), 0), true)) throw new RequestRefused(400, 'แบบฟอร์มกับขั้นตอนไม่ตรงกัน');
        $handled = request_handler_fields();
        $keep = array_merge(array('docNo', 'refNo', 'date', 'requestDate', 'requestedBy'), isset($handled[$key]) ? array_diff($handled[$key], array('headCheck', 'review')) : array());
        $request[$key] = array_merge(request_clean_form($key, $sent), array_intersect_key($request[$key], array_flip($keep)));
    }
    if (isset($body['attachments']) && is_array($body['attachments'])) {
        $request['attachments'] = request_clean_attachments($body['attachments']);
        if (!request_link_files($store, $request, $id, $user)) throw new RequestRefused(400, 'ไฟล์แนบไม่ถูกต้อง');
    }
    $request = request_apply_texts($request, $body, true);

    // A request made on an older flow goes back to the step that sent it
    list($flow, $configs) = request_flow_now($store, $request);
    $start = flow_resubmit_start($flow, $returnedAt);
    $steps = flow_resubmit($steps, $flow === null ? null : $configs, $start, $returnedAt, function ($i) use ($configs, $request, $employees) {
        // Someone the requester picked on the form is not looked up again
        return rule_field($configs[$i], 'approverType') === 'requester_picks' ? array() : flow_approver($configs[$i], (string) rule_field($request, 'requestorId', ''), $employees);
    });
    $note = request_text($body, 'comment');
    $line = 'ส่งใหม่ ' . request_stamp($nowMs) . ($note !== '' ? ": $note" : '');
    $first = (string) rule_field($steps[0], 'comment', '');
    $steps[0]['comment'] = $first !== '' ? "$first\n$line" : $line;
    $request['steps'] = $steps;
    $request['status'] = 'in_review';
    $request['currentStepIndex'] = $start;
    return array($request, array($note, null), function ($r) use ($store, $configs, $start, $person, $nowMs) {
        request_notify_step($store, $r, $start, isset($configs[$start]) ? $configs[$start] : null, "{$person['name']} (ส่งใหม่หลังแก้ไข)", $nowMs);
    });
}

/** The work board column and the progress notes: nothing here changes what was decided. */
function request_progress($request, $action, $body, $user, $person, $deptByEmail, $nowMs)
{
    $open = flow_is_open($request);
    $notes = isset($request['progressUpdates']) && is_array($request['progressUpdates']) ? array_values($request['progressUpdates']) : array();
    $entry = function ($text, $extra = array()) use ($person, $user, $nowMs) {
        return array_merge(array('id' => 'pu-' . bin2hex(random_bytes(8)), 'text' => $text, 'by' => $person['name'], 'byEmail' => rule_email($user['email']), 'at' => request_stamp($nowMs)), $extra);
    };
    $denied = new RequestRefused(403, 'ไม่มีสิทธิ์ทำรายการนี้', 'not_yours');
    if ($action !== 'progress_add' && !$open) throw new RequestRefused(403, 'คำร้องนี้ปิดแล้ว แก้ไขไม่ได้', 'closed');

    if ($action === 'progress_edit' || $action === 'progress_delete') {
        foreach ($notes as $i => $n) {
            if (rule_field($n, 'id') !== rule_field($body, 'updateId')) continue;
            if (!empty($n['system']) || (empty($user['isAdmin']) && rule_email(rule_field($n, 'byEmail')) !== rule_email($user['email']))) throw $denied;
            if ($action === 'progress_delete') {
                array_splice($notes, $i, 1);
            } else {
                if (request_text($body, 'text') === '') throw new RequestRefused(400, 'กรุณาพิมพ์ข้อความ');
                $notes[$i] = array_merge($n, array('text' => request_text($body, 'text'), 'editedAt' => request_stamp($nowMs)));
            }
            $request['progressUpdates'] = $notes;
            return $request;
        }
        throw new RequestRefused(404, 'ไม่พบบันทึกนี้');
    }

    if (empty($user['isAdmin']) && flow_may_act($request, $user) !== '' && !request_team_has_it($request, $user, $deptByEmail)) throw $denied;
    if ($action === 'work_status') {
        $labels = array('todo' => 'เตรียมดำเนินการ', 'doing' => 'กำลังดำเนินการ', 'waiting' => 'รอตรวจ/รอตอบกลับ', 'done' => 'เสร็จสิ้น');
        $status = rule_field($body, 'workStatus');
        if (!is_string($status) || !isset($labels[$status])) throw new RequestRefused(400, 'สถานะงานไม่ถูกต้อง');
        $request['workStatus'] = $status;
        $request['workStatusBy'] = $person['name'];
        $request['workStatusAt'] = request_stamp($nowMs);
        $notes[] = $entry("ย้ายไป \"{$labels[$status]}\"", array('system' => true));
    } else {
        if (request_text($body, 'text') === '') throw new RequestRefused(400, 'กรุณาพิมพ์ข้อความ');
        $notes[] = $entry(request_text($body, 'text'));
        $request['updatedAt'] = request_stamp($nowMs);
    }
    $request['progressUpdates'] = $notes;
    return $request;
}

/**
 * Keeps a refused try on record and, on a Vendor request, tells the head of accounting (once per person
 * and step). The same click by the same person within a minute is a double click, not a try.
 */
function request_record_refused($store, $request, $user, $action, $stepIndex, $why, $nowMs)
{
    $steps = request_steps($request);
    if (!isset($steps[$stepIndex])) $stepIndex = (int) rule_field($request, 'currentStepIndex', 0);
    $email = rule_email($user['email']);
    foreach (request_history($store, $request['id']) as $h) {
        if ($h['action'] === $action && $h['stepIndex'] === $stepIndex && $h['byEmail'] === $email && $nowMs - $h['ms'] <= 60000) return;
    }
    $minute = (int) floor($nowMs / 60000);
    request_history_add($store, $request, $user, 'refused', $stepIndex, "$action: $why", null, $nowMs, 'x-' . sha1(json_encode(array($request['id'], $stepIndex, $email, $action, $minute))));
    $head = $steps ? end($steps) : null;
    if (!request_is_vendor($request) || $head === null || rule_email(rule_field($head, 'approverEmail')) === $email) return;
    $person = request_person($user, request_employees($store));
    request_notify($store, $request, 'blocked', rule_field($head, 'approverEmail'), (string) rule_field($head, 'approverName', ''), "{$person['name']} ($email)",
        'ระบบปฏิเสธการบันทึกผลที่ขั้น "' . rule_field($steps[$stepIndex], 'stepTitle', '') . '"', $nowMs, 'blocked-' . sha1(json_encode(array($request['id'], $stepIndex, $email))));
}

/** One action on a stored request, read and written in one transaction. Returns the stored row, or throws. */
function request_act($store, $id, $body, $user, $nowMs)
{
    $action = $body['action'];
    $decides = in_array($action, request_decisions(), true);
    return $store->atomic(function () use ($store, $id, $body, $user, $nowMs, $action, $decides) {
        $row = $store->get('requests', $id);
        if ($row === null) throw new RequestRefused(404, 'ไม่พบคำร้อง');
        $request = array_merge($row['data'], array('id' => $id));
        $deptByEmail = departments_by_email($store);
        $sees = request_can_see($request, $user, $deptByEmail);
        // A refusal that stays on record; whoever may not see the request only learns that there is none
        $refuse = function ($status, $message, $reason) use ($sees) {
            $e = new RequestRefused($sees ? $status : 404, $sees ? $message : 'ไม่พบคำร้อง', $sees ? $reason : '');
            $e->attempt = $reason;
            return $e;
        };
        if ($decides) {
            if ($sees && !is_int(rule_field($body, 'stepIndex'))) throw new RequestRefused(400, 'ไม่ได้ระบุขั้นของคำร้อง');
            if (rule_field($body, 'stepIndex') !== (int) rule_field($request, 'currentStepIndex', -1) || flow_current_step($request) === null) {
                throw $refuse(409, 'ขั้นนี้มีผลแล้ว หน้าจอแสดงข้อมูลล่าสุดแล้ว', 'decided');
            }
            $why = flow_may_act($request, $user);
            $messages = array('not_yours' => 'ขั้นนี้ไม่ได้รอคุณดำเนินการ', 'self' => 'ผู้ขอทำขั้นของคำร้องตัวเองไม่ได้', 'duty' => 'คนบันทึกกับคนอนุมัติต้องเป็นคนละคน');
            if ($why !== '') throw $refuse(403, isset($messages[$why]) ? $messages[$why] : 'ไม่มีสิทธิ์ทำรายการนี้', $why);
        } elseif ($action === 'resubmit') {
            if (!request_is_mine($request, $user)) throw $refuse(403, 'ส่งใหม่ได้เฉพาะผู้ยื่นคำร้อง', 'not_yours');
            if (rule_field($request, 'status') !== 'returned') throw new RequestRefused(409, 'คำร้องนี้ไม่ได้ถูกตีกลับ หน้าจอแสดงข้อมูลล่าสุดแล้ว', 'decided');
        } elseif (!$sees) {
            throw new RequestRefused(404, 'ไม่พบคำร้อง');
        }

        $employees = request_employees($store);
        $person = request_person($user, $employees);
        if (!$decides && $action !== 'resubmit') {
            $after = request_progress($request, $action, $body, $user, $person, $deptByEmail, $nowMs);
            return $store->put('requests', array('id' => $id, 'data' => $after, 'sort_order' => $row['sort_order']), $row['updated_at']);
        }
        // Decided on what the person saw, never on something newer they have not read
        if (!is_int(rule_field($body, 'expectedUpdatedAt'))) throw new RequestRefused(400, 'ข้อมูลไม่ครบ กรุณารีเฟรชหน้า');
        if ($body['expectedUpdatedAt'] !== (int) $row['updated_at']) throw new StoreConflict($row);

        list($after, $said, $alert) = $action === 'resubmit'
            ? request_resubmit($store, $id, $request, $body, $user, $person, $employees, $nowMs)
            : request_decide($store, $request, $action, $body, $user, $person, $employees, $nowMs);
        $after['updatedAt'] = request_stamp($nowMs);
        $after['access'] = request_access_after($request, $after);
        $saved = $store->put('requests', array('id' => $id, 'data' => $after, 'sort_order' => $row['sort_order']), $row['updated_at']);
        request_history_add($store, $after, $user, $action, (int) $request['currentStepIndex'], $said[0], $said[1], $nowMs);
        request_close_alerts($store, $id, $action === 'approve' ? 'approved' : ($action === 'forward' ? 'forwarded' : 'rejected'));
        if ($alert !== null) call_user_func($alert, $after);
        return $saved;
    });
}

/** Where every open request waits, for the dashboard: no requester, no approver, no content. */
function request_dashboard($store)
{
    $deptByEmail = departments_by_email($store);
    $out = array();
    foreach ($store->rows('requests', 0) as $row) {
        $r = $row['data'];
        if ($row['deleted'] || !flow_is_open($r)) continue;
        $steps = request_steps($r);
        $at = (int) rule_field($r, 'currentStepIndex', 0);
        $step = isset($steps[$at]) ? $steps[$at] : null;
        $email = rule_email(rule_field($step, 'approverEmail'));
        $dept = rule_field($step, 'approverDepartmentId');
        $since = $at > 0 && isset($steps[$at - 1]) ? rule_field($steps[$at - 1], 'timestamp') : null;
        $category = rule_field($r, 'ticketCategory');
        $out[] = array(
            'id' => $row['id'],
            'code' => rule_field($r, 'code'),
            'title' => rule_field($r, 'title'),
            'status' => rule_field($r, 'status'),
            'step' => (string) rule_field($step, 'stepTitle', ''),
            'departmentId' => $dept ? $dept : (isset($deptByEmail[$email]) ? $deptByEmail[$email] : null),
            'createdAt' => rule_field($r, 'createdAt'),
            'stepSince' => $since ? $since : rule_field($r, 'createdAt'),
            'ticketCategory' => $category ? $category : rule_field(rule_field($r, 'email'), 'category'),
        );
    }
    return $out;
}

/** dd.mm.yyyy hh:mm (Thai time) as milliseconds, or null. */
function request_stamp_ms($stamp)
{
    if (!is_string($stamp) || !preg_match('/^(\d{1,2})\.(\d{1,2})\.(\d{4}) (\d{1,2}):(\d{2})/', $stamp, $m)) return null;
    return (gmmktime((int) $m[4], (int) $m[5], 0, (int) $m[2], (int) $m[1], (int) $m[3]) - 7 * 3600) * 1000;
}

/**
 * Puts what the steps of an older request still show into the history (rows marked 'imported'): sending it
 * again clears those steps, and the results would be gone. Only the latest result of each step was ever
 * kept. Returns false when there was nothing to add.
 */
function request_upgrade_history($store, $id, $request)
{
    $known = array();
    foreach (request_history($store, $id) as $h) {
        if ($h['action'] === 'submit') return false;
        if (in_array($h['action'], request_decisions(), true)) $known[$h['stepIndex']] = true;
    }
    $rows = array();
    $ms = 0;
    $add = function ($i, $action, $name, $email, $at, $comment, $record) use ($id, $request, &$rows, &$ms) {
        $time = request_stamp_ms($at);
        $ms = max($ms, $time === null ? 0 : $time);
        $row = array(
            'requestId' => $id, 'round' => 1, 'stepIndex' => $i, 'stepTitle' => (string) rule_field($request['steps'][$i], 'stepTitle', ''),
            'action' => $action, 'byEmail' => rule_email($email), 'byName' => (string) $name, 'at' => (string) $at, 'ms' => $ms,
            'comment' => (string) $comment, 'imported' => true,
        );
        if ($record !== null) $row['record'] = $record;
        $rows[] = $row;
    };
    foreach (request_steps($request) as $i => $step) {
        $name = rule_field($step, 'approverName', '');
        $email = rule_field($step, 'approverEmail', '');
        $comment = (string) rule_field($step, 'comment', '');
        if ($i === 0) {
            $add(0, 'submit', rule_field($request, 'requestorName', $name), rule_field($request, 'requestorEmail', $email), rule_field($request, 'createdAt', ''), $comment, null);
            continue;
        }
        if (isset($known[$i])) continue;
        foreach (isset($step['forwards']) && is_array($step['forwards']) ? $step['forwards'] : array() as $f) {
            $add($i, 'forward', rule_field($f, 'fromName', ''), rule_field($f, 'fromEmail', ''), rule_field($f, 'at', ''), rule_field($f, 'reason', ''), array('toName' => rule_field($f, 'toName', ''), 'toEmail' => rule_field($f, 'toEmail', '')));
        }
        $status = rule_field($step, 'status');
        if (!in_array($status, array('approved', 'rejected'), true)) continue;
        $action = $status === 'approved' ? 'approve' : (rule_field($request, 'status') === 'rejected' ? 'decline' : 'return');
        $where = flow_record_field(rule_field($step, 'task'), $action);
        $record = $where === null ? null : rule_field(rule_field($request, $where[0]), $where[1]);
        $add($i, $action, $name, $email, rule_field($step, 'timestamp', ''), $action === 'approve' ? $comment : preg_replace('/^(ตีกลับ|ไม่อนุมัติ): /u', '', $comment), $record ? array($where[1] => $record) : null);
    }
    foreach ($rows as $n => $row) $store->put('request_history', array('id' => 'old-' . sha1(json_encode(array($id, $n))), 'data' => $row));
    return count($rows) > 0;
}

/**
 * Did an admin sign step $i of an older request in someone's place? Null when not; else whom it waited on
 * (as request_approver_of()), or array() when nothing tells. $told: "request id/step title" => alert.
 */
function request_upgrade_in_place($store, $config, $request, $i, $employees, $told)
{
    $step = $request['steps'][$i];
    $email = rule_email(rule_field($step, 'approverEmail'));
    if ($email === '' || !in_array(rule_field($step, 'status'), array('approved', 'rejected'), true)) return null;
    $signer = request_active_by_email($employees, $email);
    if (rule_field($signer, 'role') !== 'system_admin' && !in_array($email, admin_emails($config), true)) return null;
    $of = array();
    $forwards = isset($step['forwards']) && is_array($step['forwards']) ? $step['forwards'] : array();
    $alert = rule_field($request, 'id', '') . '/' . rule_field($step, 'stepTitle', '');
    if (rule_field($step, 'approverDepartmentId')) {
        $of = flow_approver(array('approverType' => 'department', 'approverDepartmentId' => $step['approverDepartmentId'], 'title' => rule_field($step, 'stepTitle', '')), '', $employees);
    } elseif ($forwards) {
        $last = end($forwards);
        $of = array('approverName' => rule_field($last, 'toName', ''), 'approverRole' => '', 'approverEmail' => rule_field($last, 'toEmail', ''));
    } elseif (isset($told[$alert])) {
        $of = array('approverName' => rule_field($told[$alert], 'recipientName', ''), 'approverRole' => '', 'approverEmail' => rule_field($told[$alert], 'recipientEmail', ''));
    } else {
        list($flow, $configs) = request_flow_now($store, $request);
        if ($flow !== null && rule_field($configs[$i], 'approverType') !== 'requester_picks') $of = request_approver_of(flow_approver($configs[$i], (string) rule_field($request, 'requestorId', ''), $employees));
    }
    $admin = array('email' => $email, 'isAdmin' => true, 'departmentId' => rule_field($signer, 'departmentId'));
    return request_in_place($of, $admin) ? $of : null;
}

/**
 * Brings requests stored before the access rules under them (tools/upgrade-requests.php; safe to run again):
 * who each has reached, and its files tied to it. Until then only the requester and admins see one.
 * 'skipped': attached files that are missing, on another request, or not uploaded by the requester.
 * 'history': requests whose earlier results were added to the history, which began with these rules.
 * 'inPlace': steps an admin had signed in someone's place, so that the admin's department gets no access.
 */
function requests_upgrade($store, $config = array())
{
    return $store->atomic(function () use ($store, $config) {
        $count = array('requests' => 0, 'files' => 0, 'skipped' => 0, 'history' => 0, 'inPlace' => 0);
        $employees = request_employees($store);
        $told = array();
        foreach ($store->rows('notifications', 0) as $n) {
            $n = $n['deleted'] ? array() : $n['data'];
            if ($n && rule_field($n, 'kind', 'approval') === 'approval') $told[rule_field($n, 'requestId', '') . '/' . rule_field($n, 'stepTitle', '')] = $n;
        }
        foreach ($store->rows('requests', 0) as $row) {
            if ($row['deleted']) continue;
            foreach (request_file_ids($row['data']) as $id) {
                $file = strlen($id) > 100 ? null : $store->get('files', $id);
                $owner = $file === null ? null : (string) rule_field($file['data'], 'ownerId', '');
                if ($owner === $row['id']) continue;
                if ($owner !== '' || !request_link_files($store, array('attachments' => array(array('id' => $id))), $row['id'], array('email' => rule_field($row['data'], 'requestorEmail', '')))) {
                    $count['skipped']++;
                    continue;
                }
                $count['files']++;
            }
            if (request_upgrade_history($store, $row['id'], $row['data'])) $count['history']++;
            if (isset($row['data']['access'])) continue;
            $reached = array();
            foreach (request_steps($row['data']) as $i => $step) {
                $of = $i === 0 ? null : request_upgrade_in_place($store, $config, $row['data'], $i, $employees, $told);
                if ($of === null) continue;
                $row['data']['steps'][$i] = array_merge($step, array('inPlace' => true), $of ? array('inPlaceOf' => $of) : array());
                if ($of) $reached[] = rule_email($of['approverEmail']);
                $count['inPlace']++;
            }
            $row['data']['access'] = request_access_after(array('access' => array('emails' => $reached)), $row['data']);
            $store->put('requests', $row);
            $count['requests']++;
        }
        return $count;
    });
}

/** One /api/requests call (and GET /api/dashboard). $ctx as in data_handle(). Returns a reply array. */
function requests_handle($method, $path, $query, $rawBody, $ctx)
{
    $store = $ctx['store'];
    $user = current_user(array('store' => $store, 'config' => $ctx['config'], 'cookie' => $ctx['cookie'], 'nowMs' => $ctx['nowMs']));
    if ($user === null) return reply(401, array('error' => 'กรุณาเข้าสู่ระบบ'));
    if ($method !== 'GET' && !is_json_type(isset($ctx['content_type']) ? $ctx['content_type'] : '')) {
        return reply(415, array('error' => 'Content-Type must be application/json'));
    }
    if ($path === '/api/dashboard') {
        if ($method !== 'GET') return reply(405, array('error' => 'Method not allowed'));
        if (empty($user['isAdmin']) && !in_array($user['role'], array('director', 'admin'), true)) return reply(403, array('error' => 'สำหรับผู้บริหารและผู้ดูแลระบบ'));
        return reply(200, array('requests' => request_dashboard($store)));
    }
    if (!preg_match('#^/api/requests/([^/]{1,100})/(actions|history)$#', $path, $m)) return reply(404, array('error' => 'Not found'));
    if ($method !== ($m[2] === 'actions' ? 'POST' : 'GET')) return reply(405, array('error' => 'Method not allowed'));

    $id = rawurldecode($m[1]);
    if ($m[2] === 'history') {
        $row = $store->get('requests', $id);
        if ($row === null || !request_can_see($row['data'], $user, departments_by_email($store))) return reply(404, array('error' => 'ไม่พบคำร้อง'));
        $rows = array_filter(request_history($store, $id), function ($h) use ($user) {
            return $h['action'] !== 'refused' || !empty($user['isAdmin']);
        });
        return reply(200, array('rows' => array_values($rows)));
    }
    $body = json_body($rawBody);
    $action = rule_field($body, 'action');
    $known = array_merge(request_decisions(), array('resubmit', 'work_status', 'progress_add', 'progress_edit', 'progress_delete'));
    if (!is_string($action) || !in_array($action, $known, true)) return reply(400, array('error' => 'unknown action'));
    $out = function ($row) use ($store, $user) {
        return data_row_out($row, $user, 'requests', departments_by_email($store));
    };
    try {
        $row = request_act($store, $id, $body, $user, $ctx['nowMs']);
    } catch (StoreConflict $e) {
        return reply(409, array('error' => 'มีคนแก้ไขรายการนี้ไปก่อนแล้ว หน้าจอแสดงข้อมูลล่าสุดแล้ว กรุณาทำรายการอีกครั้ง', 'reason' => 'stale', 'current' => $e->current === null ? null : $out($e->current)));
    } catch (RequestRefused $e) {
        $now = $store->get('requests', $id);
        if ($e->attempt !== '' && $now !== null) {
            // On its own: what was refused has been rolled back, its trace must stay
            $store->atomic(function () use ($store, $now, $id, $user, $action, $body, $e, $ctx) {
                $step = $action === 'resubmit' ? 0 : rule_field($body, 'stepIndex');
                request_record_refused($store, array_merge($now['data'], array('id' => $id)), $user, $action, is_int($step) ? $step : -1, $e->attempt, $ctx['nowMs']);
            });
        }
        $answer = array('error' => $e->getMessage());
        if ($e->reason !== '') $answer['reason'] = $e->reason;
        if ($e->status === 409 && $now !== null) $answer['current'] = $out($now);
        return reply($e->status, $answer);
    }
    // An approved Vendor Master Request joins the vendor register. The approval is already saved:
    // a problem here must not make the web think it was not.
    if ($action === 'approve' && request_is_vendor($row['data']) && rule_field($row['data'], 'status') === 'approved') {
        try {
            vendors_on_approved($store, $row['data']);
        } catch (Throwable $e) {
            log_line('vendor register not updated: ' . get_class($e));
        }
    }
    return reply(200, array('row' => $out($row)));
}
