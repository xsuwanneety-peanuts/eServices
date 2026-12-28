<?php
// Who may read and write each table: firestore.rules ported 1:1 (Task 3), checked on the server so
// the browser can no longer read what it should not. Pure functions, no I/O.
// $user is session_user()'s array: email, departmentId, isAdmin (ADMIN_EMAILS or role system_admin).
// $data / $before / $after are items as the web stores them (camelCase fields); $before null = create,
// $after null = delete. Request and article files are checked by the files API, not here.

function rule_email($value)
{
    return is_string($value) ? strtolower(trim($value)) : '';
}

function rule_field($data, $name, $default = null)
{
    return is_array($data) && array_key_exists($name, $data) ? $data[$name] : $default;
}

/** createsAsSelf(): the item written says the signed-in person made it. */
function rule_as_self($after, $user)
{
    return rule_email(rule_field($after, 'createdBy')) === rule_email($user['email']);
}

/** ownsExisting(): the stored item was made by the signed-in person. */
function rule_owns($before, $user)
{
    return rule_email(rule_field($before, 'createdBy', '')) === rule_email($user['email']) && rule_email($user['email']) !== '';
}

function rule_in_department($dept, $user)
{
    return is_string($dept) && $dept !== '' && isset($user['departmentId']) && $user['departmentId'] === $dept;
}

/** canReadArticle(): everyone for 'all', else the author, people it is shared with, its department, admins. */
function rule_can_read_article($article, $user)
{
    if (!empty($user['isAdmin'])) return true;
    $visibility = rule_field($article, 'visibility', 'all');
    if ($visibility === 'all') return true;
    if (rule_email(rule_field($article, 'createdBy', '')) === rule_email($user['email'])) return true;
    $shared = rule_field($article, 'sharedWith', array());
    if (is_array($shared) && in_array(rule_email($user['email']), array_map('rule_email', $shared), true)) return true;
    return $visibility === 'department' && rule_in_department(rule_field($article, 'visibleDepartmentId', ''), $user);
}

/** $deptByEmail: departments_by_email(), needed for requests (lib/request_access.php). */
function data_can_read($table, $data, $user, $deptByEmail = array())
{
    switch ($table) {
        case 'requests':
            return request_can_see($data, $user, $deptByEmail);
        case 'notifications':
            return !empty($user['isAdmin'])
                || (rule_email($user['email']) !== '' && rule_email(rule_field($data, 'recipientEmail')) === rule_email($user['email']));
        case 'employees':
        case 'menu_permissions':
        case 'workflows':
        case 'team_tasks':
        case 'meta':
            return true;
        case 'kb_articles':
            return rule_can_read_article($data, $user);
        case 'request_drafts':
            return rule_owns($data, $user);
    }
    return false;
}

function data_can_write($table, $before, $after, $user)
{
    $admin = !empty($user['isAdmin']);
    $create = $before === null;
    $delete = $after === null;
    switch ($table) {
        case 'requests':
            // Written only by lib/requests_api.php; a finished one stays, whoever asks
            return $delete && $admin && !in_array(rule_field($before, 'status'), array('approved', 'rejected'), true);
        case 'notifications':
            if ($delete) return $admin;
            // Made and closed by the server; here one is only marked as read
            if ($create || !data_can_read($table, $before, $user)) return false;
            unset($before['read'], $after['read']);
            return $before == $after;
        case 'employees':
        case 'meta':
            return $admin;
        case 'menu_permissions':
        case 'workflows':
            // The layouts of the standard forms (Vendor, memo, …) belong to those forms
            if (!$admin && !$delete && rule_field($after, 'template')) return false;
            if ($create) return $admin || rule_as_self($after, $user);
            if ($delete) return $admin || rule_owns($before, $user);
            return $admin || (rule_owns($before, $user) && rule_as_self($after, $user));
        case 'team_tasks':
            if ($create) return rule_as_self($after, $user) && ($admin || rule_in_department(rule_field($after, 'departmentId'), $user));
            if ($delete) return $admin || rule_owns($before, $user);
            return ($admin || rule_in_department(rule_field($before, 'departmentId'), $user))
                && rule_field($after, 'departmentId') === rule_field($before, 'departmentId')
                && rule_field($after, 'createdBy') === rule_field($before, 'createdBy');
        case 'kb_articles':
            if ($create) return rule_as_self($after, $user);
            if ($delete) return $admin || rule_owns($before, $user);
            return $admin || (rule_owns($before, $user) && rule_as_self($after, $user));
        case 'request_drafts':
            if ($create) return rule_as_self($after, $user);
            if ($delete) return rule_owns($before, $user);
            return rule_owns($before, $user) && rule_as_self($after, $user);
    }
    return false;
}
