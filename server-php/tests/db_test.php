<?php
// The data store (lib/db.php). The same contract runs on the in-memory store always, and on a real
// SQL Server when TEST_DB_SERVER is set and sqlsrv is loaded (see README.md).

/** Registers the store contract for one store kind. $make returns a fresh, empty store. */
function store_contract($kind, $make)
{
    $t = function ($name, $fn) use ($kind, $make) {
        test("db ($kind): $name", function () use ($fn, $make) {
            $fn(call_user_func($make));
        });
    };

    $t('put then rows(0) returns the row', function ($s) {
        $saved = $s->put('requests', array('id' => 'r1', 'data' => array('id' => 'r1', 'title' => 'ขอเครื่องพิมพ์'), 'sort_order' => 2.5));
        $rows = $s->rows('requests', 0);
        eq(count($rows), 1);
        eq($rows[0]['id'], 'r1');
        eq($rows[0]['data']['title'], 'ขอเครื่องพิมพ์', 'Thai text round-trips');
        eq($rows[0]['sort_order'], 2.5);
        eq($rows[0]['deleted'], false);
        ok($rows[0]['updated_at'] > 0, 'updated_at set');
        eq($rows[0]['updated_at'], $saved['updated_at'], 'put returns the stored row');
    });

    $t('rows($since) returns only rows changed after $since', function ($s) {
        $a = $s->put('employees', array('id' => 'a', 'data' => array('email' => 'a@x.co')));
        $s->put('employees', array('id' => 'b', 'data' => array('email' => 'b@x.co')));
        $rows = $s->rows('employees', $a['updated_at']);
        eq(count($rows), 1);
        eq($rows[0]['id'], 'b');
    });

    $t('every write gets a later updated_at, even in the same millisecond', function ($s) {
        $a = $s->put('employees', array('id' => 'a', 'data' => array()));
        $b = $s->put('employees', array('id' => 'a', 'data' => array('x' => 1)));
        ok($b['updated_at'] > $a['updated_at'], 'second write is later');
    });

    $t('remove marks the row deleted and rows() still returns it', function ($s) {
        $a = $s->put('notifications', array('id' => 'n1', 'data' => array('recipientEmail' => 'a@x.co')));
        $removed = $s->remove('notifications', 'n1');
        eq($removed['deleted'], true);
        $rows = $s->rows('notifications', $a['updated_at']);
        eq(count($rows), 1);
        eq($rows[0]['id'], 'n1');
        eq($rows[0]['deleted'], true);
        eq($s->get('notifications', 'n1'), null, 'get() hides deleted rows');
    });

    $t('remove of a missing id returns null and creates nothing', function ($s) {
        eq($s->remove('notifications', 'none'), null);
        eq(count($s->rows('notifications', 0)), 0);
    });

    $t('put on a deleted row brings it back', function ($s) {
        $s->put('team_tasks', array('id' => 't1', 'data' => array('title' => 'a')));
        $s->remove('team_tasks', 't1');
        $s->put('team_tasks', array('id' => 't1', 'data' => array('title' => 'b')));
        $row = $s->get('team_tasks', 't1');
        eq($row['data']['title'], 'b');
        eq($row['deleted'], false);
    });

    $t('get returns the row or null', function ($s) {
        eq($s->get('workflows', 'w1'), null);
        $s->put('workflows', array('id' => 'w1', 'data' => array('formId' => 'f')));
        eq($s->get('workflows', 'w1')['data']['formId'], 'f');
    });

    $t('put with an old expectedUpdatedAt is a conflict and changes nothing', function ($s) {
        $first = $s->put('requests', array('id' => 'r1', 'data' => array('title' => 'v1')));
        $s->put('requests', array('id' => 'r1', 'data' => array('title' => 'v2')), $first['updated_at']);
        try {
            $s->put('requests', array('id' => 'r1', 'data' => array('title' => 'v3')), $first['updated_at']);
        } catch (StoreConflict $e) {
            eq($e->current['data']['title'], 'v2', 'the conflict carries the current row');
            eq($s->get('requests', 'r1')['data']['title'], 'v2', 'not overwritten');
            return;
        }
        throw new Exception('expected StoreConflict');
    });

    $t('expectedUpdatedAt 0 means "must be new"', function ($s) {
        $s->put('requests', array('id' => 'r1', 'data' => array()), 0);
        try {
            $s->put('requests', array('id' => 'r1', 'data' => array()), 0);
        } catch (StoreConflict $e) {
            return;
        }
        throw new Exception('expected StoreConflict');
    });

    $t('next_number counts per prefix and year', function ($s) {
        eq($s->next_number('MEMO', 2026), 1);
        eq($s->next_number('MEMO', 2026), 2);
        eq($s->next_number('MEMO', 2027), 1, 'a new year starts again');
        eq($s->next_number('REQ', 2026), 1, 'another prefix has its own count');
    });

    $t('atomic keeps all writes or none', function ($s) {
        try {
            $s->atomic(function () use ($s) {
                $s->put('requests', array('id' => 'r1', 'data' => array('title' => 'x')));
                $s->put('request_history', array('id' => 'h1', 'data' => array('requestId' => 'r1')));
                $s->next_number('VMR', 2026);
                throw new RuntimeException('stop');
            });
        } catch (RuntimeException $e) {
        }
        eq($s->get('requests', 'r1'), null);
        eq($s->find('request_history', 'request_id', 'r1'), array());
        eq($s->next_number('VMR', 2026), 1, 'the number was not used up');
    });

    $t('atomic nests and returns the value', function ($s) {
        eq($s->atomic(function () use ($s) {
            return $s->atomic(function () use ($s) {
                return $s->next_number('VMR', 2026);
            });
        }), 1);
    });

    $t('an unknown table is refused', function ($s) {
        try {
            $s->rows('users; DROP TABLE requests', 0);
        } catch (InvalidArgumentException $e) {
            return;
        }
        throw new Exception('expected InvalidArgumentException');
    });

    $t('find returns live rows whose column matches, emails in any case', function ($s) {
        $s->put('employees', array('id' => 'e1', 'data' => array('email' => 'Somchai@JMI.co.th', 'role' => 'manager')));
        $s->put('employees', array('id' => 'e2', 'data' => array('email' => 'other@jmi.co.th')));
        $s->put('employees', array('id' => 'e3', 'data' => array('email' => 'somchai@jmi.co.th')));
        $s->remove('employees', 'e3');
        $found = $s->find('employees', 'email', 'SOMCHAI@jmi.co.th');
        eq(count($found), 1);
        eq($found[0]['id'], 'e1');
        eq($found[0]['data']['role'], 'manager');
        eq($s->find('employees', 'email', 'nobody@jmi.co.th'), array());
    });

    $t('find refuses a column that is not kept beside the JSON', function ($s) {
        try {
            $s->find('employees', 'name; DROP TABLE employees', 'x');
        } catch (InvalidArgumentException $e) {
            return;
        }
        throw new Exception('expected InvalidArgumentException');
    });

    $t('sessions: put, get, delete one, delete every one of an email', function ($s) {
        $row = array('id' => str_repeat('a', 64), 'email' => 'a@x.co', 'created_at' => 1000, 'expires_at' => 5000, 'last_seen_at' => 1000);
        $s->session_put($row);
        $s->session_put(array_merge($row, array('id' => str_repeat('b', 64))));
        $s->session_put(array_merge($row, array('id' => str_repeat('c', 64), 'email' => 'b@x.co')));
        eq($s->session_get(str_repeat('a', 64)), $row);
        eq($s->session_get('missing'), null);
        $s->session_delete(str_repeat('a', 64));
        eq($s->session_get(str_repeat('a', 64)), null);
        eq($s->session_delete_email('A@x.co'), 1, 'removes the other session of a@x.co');
        eq($s->session_get(str_repeat('b', 64)), null);
        ok($s->session_get(str_repeat('c', 64)) !== null, 'other people keep theirs');
    });

    $t('an empty or over-long id is refused', function ($s) {
        foreach (array('', str_repeat('x', 101)) as $id) {
            try {
                $s->put('requests', array('id' => $id, 'data' => array()));
            } catch (InvalidArgumentException $e) {
                continue;
            }
            throw new Exception('expected InvalidArgumentException for id length ' . strlen($id));
        }
    });
}

store_contract('memory', function () {
    return memory_store();
});

store_contract('sqlite', function () {
    return sqlite_store(temp_dir() . '/deskos.sqlite');
});

test('db: data_store picks sqlite when DB_DRIVER is sqlite or DB_SERVER is empty', function () {
    ok(data_store(array('DB_DRIVER' => '', 'DB_SERVER' => '', 'DATA_DIR' => temp_dir())) instanceof SqliteStore);
    ok(data_store(array('DB_DRIVER' => 'sqlite', 'DB_SERVER' => 'x,1433', 'DATA_DIR' => temp_dir())) instanceof SqliteStore);
});

test('db: sqlite file survives reopening', function () {
    $path = temp_dir() . '/deskos.sqlite';
    sqlite_store($path)->put('meta', array('id' => 'seed', 'data' => array('at' => 1)));
    $row = sqlite_store($path)->get('meta', 'seed');
    eq($row['data'], array('at' => 1));
});

if (extension_loaded('sqlsrv') && getenv('TEST_DB_SERVER')) {
    store_contract('sqlsrv', function () {
        static $schemaApplied = false;
        $config = array(
            'DB_SERVER' => getenv('TEST_DB_SERVER'),
            'DB_NAME' => getenv('TEST_DB_NAME') ?: 'DeskOS_Test',
            'DB_USER' => getenv('TEST_DB_USER') ?: 'sa',
            'DB_PASS' => getenv('TEST_DB_PASS') ?: '',
        );
        if (!$schemaApplied) {
            // Twice: the schema must be safe to run again
            db_apply_schema($config, dirname(__DIR__) . '/sql/001_schema.sql');
            db_apply_schema($config, dirname(__DIR__) . '/sql/001_schema.sql');
            $schemaApplied = true;
        }
        $s = db_store($config);
        $s->wipe_for_tests();
        return $s;
    });
}

// ---- The columns kept beside the JSON, for searching and permission checks (section 7) ----

test('db: store_tables lists the 10 data tables', function () {
    eq(store_tables(), array(
        'requests', 'request_drafts', 'files', 'notifications', 'team_tasks',
        'menu_permissions', 'workflows', 'employees', 'kb_articles', 'vendors', 'request_history', 'meta',
    ));
});

test('db: request columns include who the current step waits on', function () {
    $cols = store_columns('requests', array(
        'code' => 'MEMO-2026-0001',
        'formId' => 'memo',
        'requestorEmail' => 'A@X.co',
        'status' => 'in_review',
        'departmentId' => 'it',
        'currentStepIndex' => 1,
        'steps' => array(
            array('approverEmail' => 'boss@x.co'),
            array('approverEmail' => 'IT@x.co', 'approverDepartmentId' => 'it'),
        ),
    ));
    eq($cols, array(
        'code' => 'MEMO-2026-0001',
        'form_id' => 'memo',
        'requestor_email' => 'a@x.co',
        'status' => 'in_review',
        'department_id' => 'it',
        'current_approver_email' => 'it@x.co',
        'current_department_id' => 'it',
    ));
});

test('db: missing fields become null columns', function () {
    $cols = store_columns('requests', array('currentStepIndex' => 5, 'steps' => array()));
    eq($cols['code'], null);
    eq($cols['current_approver_email'], null);
    eq($cols['current_department_id'], null);
});

test('db: employee, article and file columns', function () {
    eq(store_columns('employees', array('email' => 'B@x.co', 'departmentId' => 'hr', 'role' => 'manager', 'disabled' => true)), array(
        'email' => 'b@x.co', 'department_id' => 'hr', 'role' => 'manager', 'disabled' => 1,
    ));
    eq(store_columns('employees', array('email' => 'c@x.co'))['disabled'], 0, 'not disabled unless set');
    eq(store_columns('kb_articles', array(
        'createdBy' => 'w@x.co', 'visibility' => 'department', 'visibleDepartmentId' => 'it', 'sharedWith' => array('S@x.co'),
    )), array(
        'created_by' => 'w@x.co', 'visibility' => 'department', 'visible_department_id' => 'it', 'shared_with' => '["s@x.co"]',
    ));
    eq(store_columns('files', array('ownerKind' => 'request', 'ownerId' => 'r1', 'uploadedBy' => 'u@x.co', 'path' => 'ab/cd.bin')), array(
        'owner_kind' => 'request', 'owner_id' => 'r1', 'uploaded_by' => 'u@x.co', 'path' => 'ab/cd.bin',
    ));
});
