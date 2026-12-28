<?php
// The data store: SQL Server (db_store) or memory (memory_store, for tests). Both have the same methods:
//   rows($table, $sinceMs)   every row changed after $sinceMs, deleted ones included (deleted = true)
//   get($table, $id)         one row, or null when missing or deleted
//   put($table, $row, $expectedUpdatedAt = null)
//                            saves array('id', 'data' => array, 'sort_order' => float|null) and returns the
//                            stored row. With $expectedUpdatedAt (0 = must be new), a row changed since then
//                            throws StoreConflict instead of being overwritten.
//   remove($table, $id)      marks the row deleted; returns it, or null if there was none
//   next_number($prefix, $year)  the next request number (1, 2, ...) for that form prefix and year
//   find($table, $column, $value)  live rows whose kept column (store_column_map) equals $value
//   session_put($row) / session_get($id) / session_delete($id) / session_delete_email($email)
//                            sign-ins (Task 2): array('id' (hash of the cookie's token), 'email', 'created_at',
//                            'expires_at', 'last_seen_at'), times in ms
// A row is array('id', 'data', 'sort_order', 'updated_at' (ms), 'deleted' (bool)).

class StoreConflict extends Exception
{
    /** The row as it is now (null if it no longer exists). */
    public $current;

    public function __construct($current)
    {
        parent::__construct('changed by someone else');
        $this->current = $current;
    }
}

/** The tables with the common shape (section 7). request_numbers, sessions and write_clock are separate. */
function store_tables()
{
    return array_keys(store_column_map());
}

/**
 * Columns kept beside the JSON per table: column => array(field in data, kind).
 * Kinds: text, email (lower case), bool (0/1), emails (JSON list, lower case), current_step:<field>.
 */
function store_column_map()
{
    return array(
        'requests' => array(
            'code' => array('code', 'text'),
            'form_id' => array('formId', 'text'),
            'requestor_email' => array('requestorEmail', 'email'),
            'status' => array('status', 'text'),
            'department_id' => array('departmentId', 'text'),
            'current_approver_email' => array('approverEmail', 'current_step_email'),
            'current_department_id' => array('approverDepartmentId', 'current_step_text'),
        ),
        'request_drafts' => array('created_by' => array('createdBy', 'email')),
        'files' => array(
            'owner_kind' => array('ownerKind', 'text'),
            'owner_id' => array('ownerId', 'text'),
            'uploaded_by' => array('uploadedBy', 'email'),
            'path' => array('path', 'text'),
        ),
        'notifications' => array('recipient_email' => array('recipientEmail', 'email')),
        'team_tasks' => array('department_id' => array('departmentId', 'text')),
        'menu_permissions' => array('created_by' => array('createdBy', 'email')),
        'workflows' => array('created_by' => array('createdBy', 'email')),
        'employees' => array(
            'email' => array('email', 'email'),
            'department_id' => array('departmentId', 'text'),
            'role' => array('role', 'text'),
            'disabled' => array('disabled', 'bool'),
        ),
        'kb_articles' => array(
            'created_by' => array('createdBy', 'email'),
            'visibility' => array('visibility', 'text'),
            'visible_department_id' => array('visibleDepartmentId', 'text'),
            'shared_with' => array('sharedWith', 'emails'),
        ),
        // The vendor register (lib/vendors.php): looked up on the server, never synced to the web
        'vendors' => array(
            'tax_id' => array('taxId', 'text'),
            'name_key' => array('nameKey', 'text'),
            'name_key_en' => array('nameKeyEn', 'text'),
        ),
        // What happened to each request, round by round (lib/requests_api.php): the server only adds to it
        'request_history' => array('request_id' => array('requestId', 'text')),
        // Markers such as "starting data loaded" (Firestore's meta/{id} before)
        'meta' => array(),
    );
}

/** The extra column values for one item of $table, taken from its data. */
function store_columns($table, $data)
{
    $map = store_column_map();
    $out = array();
    foreach ($map[store_table($table)] as $column => $spec) {
        list($field, $kind) = $spec;
        $source = $data;
        if (strpos($kind, 'current_step_') === 0) {
            // The step the request waits on: steps[currentStepIndex]
            $steps = isset($data['steps']) && is_array($data['steps']) ? $data['steps'] : array();
            $index = isset($data['currentStepIndex']) ? (int) $data['currentStepIndex'] : -1;
            $source = isset($steps[$index]) && is_array($steps[$index]) ? $steps[$index] : array();
            $kind = substr($kind, strlen('current_step_'));
        }
        $value = isset($source[$field]) ? $source[$field] : null;
        if ($kind === 'bool') {
            $out[$column] = $value ? 1 : 0;
        } elseif ($kind === 'emails') {
            $out[$column] = is_array($value) ? json_encode(array_values(array_map('strtolower', array_map('strval', $value)))) : null;
        } elseif ($value === null || is_array($value)) {
            $out[$column] = null;
        } else {
            $out[$column] = $kind === 'email' ? strtolower((string) $value) : (string) $value;
        }
    }
    return $out;
}

/** $table if it is one of ours; anything else (never put in SQL) is refused. */
function store_table($table)
{
    if (!is_string($table) || !array_key_exists($table, store_column_map())) {
        throw new InvalidArgumentException('unknown table');
    }
    return $table;
}

/** A column of $table that find() may filter on, and $value as stored there (emails lower case). */
function store_find_column($table, $column, $value)
{
    $map = store_column_map();
    $table = store_table($table);
    if (!is_string($column) || !isset($map[$table][$column])) throw new InvalidArgumentException('unknown column');
    $kind = $map[$table][$column][1];
    $value = (string) $value;
    return array($column, strpos($kind, 'email') !== false ? strtolower(trim($value)) : $value);
}

function store_session_row($row)
{
    return array(
        'id' => (string) $row['id'],
        'email' => strtolower((string) $row['email']),
        'created_at' => (int) $row['created_at'],
        'expires_at' => (int) $row['expires_at'],
        'last_seen_at' => (int) $row['last_seen_at'],
    );
}

function store_id($id)
{
    if (!is_string($id) || $id === '' || strlen($id) > 100) throw new InvalidArgumentException('id must be 1-100 characters');
    return $id;
}

/** The item as stored: always a JSON object, Thai kept as is. */
function store_json($data)
{
    if (!is_array($data)) throw new InvalidArgumentException('data must be an object');
    return $data ? json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) : '{}';
}

/** The next updated_at: now, or one more than the last one when the clock has not moved on. */
function store_next_ms($lastMs, $nowMs)
{
    // int: now_ms() is a float, and updated_at is compared exactly
    $lastMs = (int) $lastMs;
    $nowMs = (int) $nowMs;
    return $nowMs > $lastMs ? $nowMs : $lastMs + 1;
}

// ---------------------------------------------------------------- memory (tests)

class MemoryStore
{
    private $tables = array();
    private $clocks = array();
    private $numbers = array();
    private $sessions = array();
    private $clock;

    public function __construct($clock)
    {
        $this->clock = $clock;
    }

    public function rows($table, $sinceMs)
    {
        $out = array();
        foreach ($this->table($table) as $row) {
            if ($row['updated_at'] > $sinceMs) $out[] = $this->decode($row);
        }
        usort($out, function ($a, $b) {
            return $a['updated_at'] - $b['updated_at'];
        });
        return $out;
    }

    public function get($table, $id)
    {
        $rows = $this->table($table);
        $id = store_id($id);
        return isset($rows[$id]) && !$rows[$id]['deleted'] ? $this->decode($rows[$id]) : null;
    }

    public function put($table, $row, $expectedUpdatedAt = null)
    {
        $rows = $this->table($table);
        $id = store_id(isset($row['id']) ? $row['id'] : null);
        $json = store_json(isset($row['data']) ? $row['data'] : null);
        $current = isset($rows[$id]) ? $rows[$id] : null;
        if ($expectedUpdatedAt !== null && (int) $expectedUpdatedAt !== ($current ? $current['updated_at'] : 0)) {
            throw new StoreConflict($current ? $this->decode($current) : null);
        }
        $stored = array(
            'id' => $id,
            'data' => $json,
            'sort_order' => isset($row['sort_order']) ? (float) $row['sort_order'] : null,
            'updated_at' => $this->tick($table),
            'deleted' => false,
        );
        $this->tables[$table][$id] = $stored;
        return $this->decode($stored);
    }

    public function remove($table, $id)
    {
        $rows = $this->table($table);
        $id = store_id($id);
        if (!isset($rows[$id])) return null;
        $this->tables[$table][$id]['deleted'] = true;
        $this->tables[$table][$id]['updated_at'] = $this->tick($table);
        return $this->decode($this->tables[$table][$id]);
    }

    public function next_number($prefix, $year)
    {
        $key = $prefix . '|' . (int) $year;
        $this->numbers[$key] = (isset($this->numbers[$key]) ? $this->numbers[$key] : 0) + 1;
        return $this->numbers[$key];
    }

    /** Sets the counter to at least $lastNo (the importer, so numbering continues after imported codes). */
    public function raise_number($prefix, $year, $lastNo)
    {
        $key = $prefix . '|' . (int) $year;
        $this->numbers[$key] = max(isset($this->numbers[$key]) ? $this->numbers[$key] : 0, (int) $lastNo);
    }

    public function find($table, $column, $value)
    {
        list($column, $value) = store_find_column($table, $column, $value);
        $out = array();
        foreach ($this->table($table) as $row) {
            if ($row['deleted']) continue;
            $columns = store_columns($table, json_decode($row['data'], true));
            if ((string) $columns[$column] === $value) $out[] = $this->decode($row);
        }
        return $out;
    }

    /** Runs $fn; when it throws, everything it wrote is undone. Calls may be nested. */
    public function atomic($fn)
    {
        $before = array($this->tables, $this->clocks, $this->numbers);
        try {
            return call_user_func($fn);
        } catch (Throwable $e) {
            list($this->tables, $this->clocks, $this->numbers) = $before;
            throw $e;
        }
    }

    public function session_put($row)
    {
        $row = store_session_row($row);
        $this->sessions[$row['id']] = $row;
    }

    public function session_get($id)
    {
        return isset($this->sessions[$id]) ? $this->sessions[$id] : null;
    }

    public function session_delete($id)
    {
        unset($this->sessions[$id]);
    }

    public function session_delete_email($email)
    {
        $email = strtolower(trim((string) $email));
        $n = 0;
        foreach ($this->sessions as $id => $row) {
            if ($row['email'] === $email) {
                unset($this->sessions[$id]);
                $n++;
            }
        }
        return $n;
    }

    private function table($table)
    {
        store_table($table);
        return isset($this->tables[$table]) ? $this->tables[$table] : array();
    }

    private function tick($table)
    {
        $last = isset($this->clocks[$table]) ? $this->clocks[$table] : 0;
        $this->clocks[$table] = store_next_ms($last, call_user_func($this->clock));
        return $this->clocks[$table];
    }

    private function decode($row)
    {
        $row['data'] = json_decode($row['data'], true);
        return $row;
    }
}

function memory_store($clock = null)
{
    return new MemoryStore($clock !== null ? $clock : 'now_ms');
}

// ---------------------------------------------------------------- SQL Server

class SqlServerStore
{
    private $conn;
    private $dbName;
    private $clock;
    private $depth = 0;

    public function __construct($conn, $dbName, $clock)
    {
        $this->conn = $conn;
        $this->dbName = $dbName;
        $this->clock = $clock;
    }

    public function rows($table, $sinceMs)
    {
        $table = store_table($table);
        $rows = $this->select(
            "SELECT id, data, sort_order, updated_at, deleted FROM dbo.$table WHERE updated_at > ? ORDER BY updated_at",
            array((int) $sinceMs)
        );
        return array_map(array($this, 'decode'), $rows);
    }

    public function get($table, $id)
    {
        $table = store_table($table);
        $rows = $this->select("SELECT id, data, sort_order, updated_at, deleted FROM dbo.$table WHERE id = ? AND deleted = 0", array(store_id($id)));
        return $rows ? $this->decode($rows[0]) : null;
    }

    public function put($table, $row, $expectedUpdatedAt = null)
    {
        $table = store_table($table);
        $id = store_id(isset($row['id']) ? $row['id'] : null);
        $data = isset($row['data']) ? $row['data'] : null;
        $json = store_json($data);
        $sort = isset($row['sort_order']) ? (float) $row['sort_order'] : null;
        $columns = store_columns($table, $data);
        $self = $this;
        return $this->transaction(function () use ($self, $table, $id, $json, $sort, $columns, $expectedUpdatedAt) {
            $ms = $self->tick($table);
            $current = $self->select("SELECT id, data, sort_order, updated_at, deleted FROM dbo.$table WITH (UPDLOCK, HOLDLOCK) WHERE id = ?", array($id));
            $current = $current ? $self->decode($current[0]) : null;
            if ($expectedUpdatedAt !== null && (int) $expectedUpdatedAt !== ($current ? $current['updated_at'] : 0)) {
                throw new StoreConflict($current);
            }
            $names = array_keys($columns);
            $values = array_values($columns);
            if ($current) {
                $set = implode('', array_map(function ($c) {
                    return ", $c = ?";
                }, $names));
                $self->exec("UPDATE dbo.$table SET data = ?, sort_order = ?, updated_at = ?, deleted = 0$set WHERE id = ?",
                    array_merge(array($json, $sort, $ms), $values, array($id)));
            } else {
                $cols = implode('', array_map(function ($c) {
                    return ", $c";
                }, $names));
                $marks = str_repeat(', ?', count($names));
                $self->exec("INSERT INTO dbo.$table (id, data, sort_order, updated_at, deleted$cols) VALUES (?, ?, ?, ?, 0$marks)",
                    array_merge(array($id, $json, $sort, $ms), $values));
            }
            return array('id' => $id, 'data' => json_decode($json, true), 'sort_order' => $sort, 'updated_at' => $ms, 'deleted' => false);
        });
    }

    public function remove($table, $id)
    {
        $table = store_table($table);
        $id = store_id($id);
        $self = $this;
        return $this->transaction(function () use ($self, $table, $id) {
            $ms = $self->tick($table);
            $self->exec("UPDATE dbo.$table SET deleted = 1, updated_at = ? WHERE id = ?", array($ms, $id));
            $rows = $self->select("SELECT id, data, sort_order, updated_at, deleted FROM dbo.$table WHERE id = ?", array($id));
            return $rows ? $self->decode($rows[0]) : null;
        });
    }

    public function next_number($prefix, $year)
    {
        $prefix = (string) $prefix;
        $year = (int) $year;
        if ($prefix === '' || strlen($prefix) > 30) throw new InvalidArgumentException('prefix must be 1-30 characters');
        $self = $this;
        return $this->transaction(function () use ($self, $prefix, $year) {
            // UPDLOCK + HOLDLOCK: a second caller waits here until the first commits, even for a new year
            $found = $self->select('SELECT last_no FROM dbo.request_numbers WITH (UPDLOCK, HOLDLOCK) WHERE prefix = ? AND year = ?', array($prefix, $year));
            if (!$found) {
                $self->exec('INSERT INTO dbo.request_numbers (prefix, year, last_no) VALUES (?, ?, 1)', array($prefix, $year));
                return 1;
            }
            $self->exec('UPDATE dbo.request_numbers SET last_no = last_no + 1 WHERE prefix = ? AND year = ?', array($prefix, $year));
            return (int) $found[0]['last_no'] + 1;
        });
    }

    /** Sets the counter to at least $lastNo (the importer, so numbering continues after imported codes). */
    public function raise_number($prefix, $year, $lastNo)
    {
        $self = $this;
        $this->transaction(function () use ($self, $prefix, $year, $lastNo) {
            $found = $self->select('SELECT last_no FROM dbo.request_numbers WITH (UPDLOCK, HOLDLOCK) WHERE prefix = ? AND year = ?', array((string) $prefix, (int) $year));
            if (!$found) {
                $self->exec('INSERT INTO dbo.request_numbers (prefix, year, last_no) VALUES (?, ?, ?)', array((string) $prefix, (int) $year, (int) $lastNo));
            } elseif ((int) $found[0]['last_no'] < (int) $lastNo) {
                $self->exec('UPDATE dbo.request_numbers SET last_no = ? WHERE prefix = ? AND year = ?', array((int) $lastNo, (string) $prefix, (int) $year));
            }
        });
    }

    public function find($table, $column, $value)
    {
        list($column, $value) = store_find_column($table, $column, $value);
        $table = store_table($table);
        $rows = $this->select("SELECT id, data, sort_order, updated_at, deleted FROM dbo.$table WHERE $column = ? AND deleted = 0 ORDER BY id", array($value));
        return array_map(array($this, 'decode'), $rows);
    }

    /** Runs $fn in one transaction; when it throws, everything it wrote is undone. Calls may be nested. */
    public function atomic($fn)
    {
        return $this->transaction($fn);
    }

    public function session_put($row)
    {
        $row = store_session_row($row);
        $this->exec('INSERT INTO dbo.sessions (id, email, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)',
            array($row['id'], $row['email'], $row['created_at'], $row['expires_at'], $row['last_seen_at']));
    }

    public function session_get($id)
    {
        $rows = $this->select('SELECT id, email, created_at, expires_at, last_seen_at FROM dbo.sessions WHERE id = ?', array((string) $id));
        return $rows ? store_session_row($rows[0]) : null;
    }

    public function session_delete($id)
    {
        $this->exec('DELETE FROM dbo.sessions WHERE id = ?', array((string) $id));
    }

    public function session_delete_email($email)
    {
        $stmt = sqlsrv_query($this->conn, 'DELETE FROM dbo.sessions WHERE email = ?', array(strtolower(trim((string) $email))));
        if ($stmt === false) throw new Exception('database error: ' . sqlsrv_error_text());
        $n = sqlsrv_rows_affected($stmt);
        sqlsrv_free_stmt($stmt);
        return (int) $n;
    }

    /** Empties every table. Only on a database whose name ends in _Test. */
    public function wipe_for_tests()
    {
        if (substr($this->dbName, -5) !== '_Test') throw new Exception('wipe_for_tests only runs on a *_Test database');
        foreach (store_tables() as $table) $this->exec("DELETE FROM dbo.$table", array());
        $this->exec('DELETE FROM dbo.request_numbers', array());
        $this->exec('DELETE FROM dbo.sessions', array());
        $this->exec('UPDATE dbo.write_clock SET last_ms = 0', array());
    }

    /** Which of the expected tables exist (for selftest). */
    public function missing_tables()
    {
        $want = array_merge(store_tables(), array('request_numbers', 'sessions', 'write_clock'));
        $have = array();
        foreach ($this->select("SELECT name FROM sys.tables WHERE schema_id = SCHEMA_ID('dbo')", array()) as $r) $have[] = $r['name'];
        return array_values(array_diff($want, $have));
    }

    // ---- helpers (public so the transaction closures can call them; not part of the store's contract)

    /** Takes this table's next updated_at. Must run inside a transaction: the row stays locked until commit. */
    public function tick($table)
    {
        $now = (int) call_user_func($this->clock);
        $rows = $this->select('SELECT last_ms FROM dbo.write_clock WITH (UPDLOCK) WHERE table_name = ?', array($table));
        if (!$rows) throw new Exception("write_clock has no row for $table: run sql/001_schema.sql");
        $ms = store_next_ms((int) $rows[0]['last_ms'], $now);
        $this->exec('UPDATE dbo.write_clock SET last_ms = ? WHERE table_name = ?', array($ms, $table));
        return $ms;
    }

    public function select($sql, $params)
    {
        $stmt = $this->run($sql, $params);
        $rows = array();
        while (($row = sqlsrv_fetch_array($stmt, SQLSRV_FETCH_ASSOC)) !== null) {
            if ($row === false) throw new Exception('read failed: ' . sqlsrv_error_text());
            $rows[] = $row;
        }
        sqlsrv_free_stmt($stmt);
        return $rows;
    }

    public function exec($sql, $params)
    {
        sqlsrv_free_stmt($this->run($sql, $params));
    }

    public function decode($row)
    {
        return array(
            'id' => $row['id'],
            'data' => json_decode($row['data'], true),
            'sort_order' => $row['sort_order'] === null ? null : (float) $row['sort_order'],
            'updated_at' => (int) $row['updated_at'],
            'deleted' => (bool) $row['deleted'],
        );
    }

    private function run($sql, $params)
    {
        $stmt = sqlsrv_query($this->conn, $sql, $params);
        if ($stmt === false) throw new Exception('database error: ' . sqlsrv_error_text());
        return $stmt;
    }

    private function transaction($fn)
    {
        if ($this->depth > 0) return call_user_func($fn);
        if (!sqlsrv_begin_transaction($this->conn)) throw new Exception('database error: ' . sqlsrv_error_text());
        $this->depth++;
        try {
            $result = call_user_func($fn);
        } catch (Throwable $e) {
            $this->depth--;
            sqlsrv_rollback($this->conn);
            throw $e;
        }
        $this->depth--;
        if (!sqlsrv_commit($this->conn)) throw new Exception('database error: ' . sqlsrv_error_text());
        return $result;
    }
}

/** The driver's messages, without anything from the connection settings. */
function sqlsrv_error_text()
{
    $errors = sqlsrv_errors();
    if (!$errors) return 'unknown';
    $parts = array();
    foreach ($errors as $e) $parts[] = $e['code'] . ' ' . $e['message'];
    return implode('; ', $parts);
}

/** Connection options from the settings (DB_SERVER, DB_NAME, DB_USER, DB_PASS, DB_TRUST_CERT). */
function db_connect_options($config, $database)
{
    $options = array(
        'Database' => $database,
        'CharacterSet' => 'UTF-8',
        'Encrypt' => true,
        // The company SQL Server may have its own (self-signed) certificate: DB_TRUST_CERT=0 once it has a trusted one
        'TrustServerCertificate' => !isset($config['DB_TRUST_CERT']) || $config['DB_TRUST_CERT'] !== '0',
        'LoginTimeout' => 10,
        'ReturnDatesAsStrings' => true,
    );
    if (isset($config['DB_USER']) && $config['DB_USER'] !== '') {
        $options['UID'] = $config['DB_USER'];
        $options['PWD'] = isset($config['DB_PASS']) ? $config['DB_PASS'] : '';
    }
    return $options;
}

function db_connect($config, $database)
{
    if (!extension_loaded('sqlsrv')) throw new Exception('the sqlsrv extension is not loaded');
    if (empty($config['DB_SERVER'])) throw new Exception('DB_SERVER is not set');
    $conn = sqlsrv_connect($config['DB_SERVER'], db_connect_options($config, $database));
    if ($conn === false) throw new Exception('cannot connect to SQL Server: ' . sqlsrv_error_text());
    return $conn;
}

// ---------------------------------------------------------------- SQLite (one file in DATA_DIR)

class SqliteStore
{
    private $pdo;
    private $clock;
    private $depth = 0;

    public function __construct($pdo, $clock)
    {
        $this->pdo = $pdo;
        $this->clock = $clock;
    }

    public function rows($table, $sinceMs)
    {
        $table = store_table($table);
        $rows = $this->select("SELECT id, data, sort_order, updated_at, deleted FROM $table WHERE updated_at > ? ORDER BY updated_at", array((int) $sinceMs));
        return array_map(array($this, 'decode'), $rows);
    }

    public function get($table, $id)
    {
        $table = store_table($table);
        $rows = $this->select("SELECT id, data, sort_order, updated_at, deleted FROM $table WHERE id = ? AND deleted = 0", array(store_id($id)));
        return $rows ? $this->decode($rows[0]) : null;
    }

    public function put($table, $row, $expectedUpdatedAt = null)
    {
        $table = store_table($table);
        $id = store_id(isset($row['id']) ? $row['id'] : null);
        $data = isset($row['data']) ? $row['data'] : null;
        $json = store_json($data);
        $sort = isset($row['sort_order']) ? (float) $row['sort_order'] : null;
        $columns = store_columns($table, $data);
        $self = $this;
        return $this->transaction(function () use ($self, $table, $id, $json, $sort, $columns, $expectedUpdatedAt) {
            $current = $self->select("SELECT id, data, sort_order, updated_at, deleted FROM $table WHERE id = ?", array($id));
            $current = $current ? $self->decode($current[0]) : null;
            if ($expectedUpdatedAt !== null && (int) $expectedUpdatedAt !== ($current ? $current['updated_at'] : 0)) {
                throw new StoreConflict($current);
            }
            $ms = $self->tick($table);
            $names = array_keys($columns);
            $values = array_values($columns);
            $cols = implode('', array_map(function ($c) {
                return ", $c";
            }, $names));
            $marks = str_repeat(', ?', count($names));
            $updates = implode('', array_map(function ($c) {
                return ", $c = excluded.$c";
            }, $names));
            $self->exec("INSERT INTO $table (id, data, sort_order, updated_at, deleted$cols) VALUES (?, ?, ?, ?, 0$marks)
                ON CONFLICT(id) DO UPDATE SET data = excluded.data, sort_order = excluded.sort_order,
                updated_at = excluded.updated_at, deleted = 0$updates",
                array_merge(array($id, $json, $sort, $ms), $values));
            return array('id' => $id, 'data' => json_decode($json, true), 'sort_order' => $sort, 'updated_at' => $ms, 'deleted' => false);
        });
    }

    public function remove($table, $id)
    {
        $table = store_table($table);
        $id = store_id($id);
        $self = $this;
        return $this->transaction(function () use ($self, $table, $id) {
            if (!$self->select("SELECT id FROM $table WHERE id = ?", array($id))) return null;
            $ms = $self->tick($table);
            $self->exec("UPDATE $table SET deleted = 1, updated_at = ? WHERE id = ?", array($ms, $id));
            $rows = $self->select("SELECT id, data, sort_order, updated_at, deleted FROM $table WHERE id = ?", array($id));
            return $self->decode($rows[0]);
        });
    }

    public function next_number($prefix, $year)
    {
        $prefix = (string) $prefix;
        $year = (int) $year;
        if ($prefix === '' || strlen($prefix) > 30) throw new InvalidArgumentException('prefix must be 1-30 characters');
        $self = $this;
        return $this->transaction(function () use ($self, $prefix, $year) {
            $self->exec('INSERT INTO request_numbers (prefix, year, last_no) VALUES (?, ?, 1)
                ON CONFLICT(prefix, year) DO UPDATE SET last_no = last_no + 1', array($prefix, $year));
            $rows = $self->select('SELECT last_no FROM request_numbers WHERE prefix = ? AND year = ?', array($prefix, $year));
            return (int) $rows[0]['last_no'];
        });
    }

    /** Sets the counter to at least $lastNo (the importer, so numbering continues after imported codes). */
    public function raise_number($prefix, $year, $lastNo)
    {
        $this->exec('INSERT INTO request_numbers (prefix, year, last_no) VALUES (?, ?, ?)
            ON CONFLICT(prefix, year) DO UPDATE SET last_no = MAX(last_no, excluded.last_no)', array((string) $prefix, (int) $year, (int) $lastNo));
    }

    public function find($table, $column, $value)
    {
        list($column, $value) = store_find_column($table, $column, $value);
        $table = store_table($table);
        $rows = $this->select("SELECT id, data, sort_order, updated_at, deleted FROM $table WHERE $column = ? AND deleted = 0 ORDER BY id", array($value));
        return array_map(array($this, 'decode'), $rows);
    }

    /** Runs $fn in one transaction; when it throws, everything it wrote is undone. Calls may be nested. */
    public function atomic($fn)
    {
        return $this->transaction($fn);
    }

    public function session_put($row)
    {
        $row = store_session_row($row);
        $this->exec('INSERT INTO sessions (id, email, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)',
            array($row['id'], $row['email'], $row['created_at'], $row['expires_at'], $row['last_seen_at']));
    }

    public function session_get($id)
    {
        $rows = $this->select('SELECT id, email, created_at, expires_at, last_seen_at FROM sessions WHERE id = ?', array((string) $id));
        return $rows ? store_session_row($rows[0]) : null;
    }

    public function session_delete($id)
    {
        $this->exec('DELETE FROM sessions WHERE id = ?', array((string) $id));
    }

    public function session_delete_email($email)
    {
        $stmt = $this->pdo->prepare('DELETE FROM sessions WHERE email = ?');
        $stmt->execute(array(strtolower(trim((string) $email))));
        return $stmt->rowCount();
    }

    // ---- helpers (public so the transaction closures can call them; not part of the store's contract)

    public function tick($table)
    {
        $now = (int) call_user_func($this->clock);
        $rows = $this->select('SELECT last_ms FROM write_clock WHERE table_name = ?', array($table));
        $ms = store_next_ms($rows ? (int) $rows[0]['last_ms'] : 0, $now);
        $this->exec('INSERT INTO write_clock (table_name, last_ms) VALUES (?, ?)
            ON CONFLICT(table_name) DO UPDATE SET last_ms = excluded.last_ms', array($table, $ms));
        return $ms;
    }

    public function select($sql, $params)
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public function exec($sql, $params)
    {
        $this->pdo->prepare($sql)->execute($params);
    }

    public function decode($row)
    {
        return array(
            'id' => $row['id'],
            'data' => json_decode($row['data'], true),
            'sort_order' => $row['sort_order'] === null ? null : (float) $row['sort_order'],
            'updated_at' => (int) $row['updated_at'],
            'deleted' => (bool) $row['deleted'],
        );
    }

    /** BEGIN IMMEDIATE takes the file's write lock: ticks and writes are in order across PHP workers. */
    private function transaction($fn)
    {
        if ($this->depth > 0) return call_user_func($fn);
        $this->pdo->exec('BEGIN IMMEDIATE');
        $this->depth++;
        try {
            $result = call_user_func($fn);
        } catch (Throwable $e) {
            $this->depth--;
            $this->pdo->exec('ROLLBACK');
            throw $e;
        }
        $this->depth--;
        $this->pdo->exec('COMMIT');
        return $result;
    }
}

/** CREATE statements for the SQLite file, made from store_column_map() so the two never drift apart. */
function sqlite_schema_sql()
{
    $sql = array();
    foreach (store_column_map() as $table => $columns) {
        $extra = '';
        foreach ($columns as $column => $spec) {
            $extra .= $spec[1] === 'bool' ? ", $column INTEGER NOT NULL DEFAULT 0" : ", $column TEXT NULL";
        }
        $sql[] = "CREATE TABLE IF NOT EXISTS $table (id TEXT NOT NULL PRIMARY KEY, data TEXT NOT NULL, sort_order REAL NULL, updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0$extra)";
        $sql[] = "CREATE INDEX IF NOT EXISTS ix_{$table}_updated ON $table (updated_at)";
        foreach ($columns as $column => $spec) $sql[] = "CREATE INDEX IF NOT EXISTS ix_{$table}_$column ON $table ($column)";
    }
    $sql[] = 'CREATE TABLE IF NOT EXISTS request_numbers (prefix TEXT NOT NULL, year INTEGER NOT NULL, last_no INTEGER NOT NULL, PRIMARY KEY (prefix, year))';
    $sql[] = 'CREATE TABLE IF NOT EXISTS sessions (id TEXT NOT NULL PRIMARY KEY, email TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL)';
    $sql[] = 'CREATE INDEX IF NOT EXISTS ix_sessions_email ON sessions (email)';
    $sql[] = 'CREATE TABLE IF NOT EXISTS write_clock (table_name TEXT NOT NULL PRIMARY KEY, last_ms INTEGER NOT NULL)';
    return $sql;
}

/** Opens (and creates if needed) the SQLite store at $path. $clock returns ms (default now_ms). */
function sqlite_store($path, $clock = null)
{
    $pdo = new PDO('sqlite:' . $path);
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_TIMEOUT, 5);
    $pdo->exec('PRAGMA busy_timeout = 5000');
    $pdo->exec('PRAGMA journal_mode = WAL');
    $pdo->exec('PRAGMA foreign_keys = ON');
    foreach (sqlite_schema_sql() as $statement) $pdo->exec($statement);
    return new SqliteStore($pdo, $clock !== null ? $clock : 'now_ms');
}

/**
 * The store for this server: SQLite in DATA_DIR (DB_DRIVER=sqlite, or no DB_SERVER), or SQL Server
 * (DB_DRIVER=sqlsrv, or DB_SERVER set without a DB_DRIVER).
 */
function data_store($config, $clock = null)
{
    $driver = isset($config['DB_DRIVER']) ? (string) $config['DB_DRIVER'] : '';
    if ($driver === '') $driver = empty($config['DB_SERVER']) ? 'sqlite' : 'sqlsrv';
    if ($driver === 'sqlite') {
        return sqlite_store(rtrim((string) $config['DATA_DIR'], '/\\') . '/deskos.sqlite', $clock);
    }
    if ($driver === 'sqlsrv') return db_store($config, $clock);
    throw new InvalidArgumentException('DB_DRIVER must be sqlite or sqlsrv');
}

/** The SQL Server store for $config['DB_NAME']. $clock returns ms (default now_ms). */
function db_store($config, $clock = null)
{
    if (empty($config['DB_NAME'])) throw new Exception('DB_NAME is not set');
    return new SqlServerStore(db_connect($config, $config['DB_NAME']), $config['DB_NAME'], $clock !== null ? $clock : 'now_ms');
}

/** Creates DB_NAME if missing and runs the schema file (batches split on GO lines). */
function db_apply_schema($config, $file)
{
    $name = isset($config['DB_NAME']) ? $config['DB_NAME'] : '';
    if (!preg_match('/^[A-Za-z][A-Za-z0-9_]{0,63}$/', $name)) throw new InvalidArgumentException('DB_NAME must be letters, digits and _');
    $master = db_connect($config, 'master');
    $stmt = sqlsrv_query($master, "IF DB_ID(?) IS NULL EXEC('CREATE DATABASE [$name]')", array($name));
    if ($stmt === false) throw new Exception('cannot create the database: ' . sqlsrv_error_text());
    sqlsrv_close($master);

    $conn = db_connect($config, $name);
    $sql = file_get_contents($file);
    if ($sql === false) throw new Exception('cannot read ' . $file);
    foreach (preg_split('/^\s*GO\s*$/mi', $sql) as $batch) {
        if (trim(preg_replace('/^\s*--.*$/m', '', $batch)) === '') continue;
        if (sqlsrv_query($conn, $batch) === false) throw new Exception('schema failed: ' . sqlsrv_error_text());
    }
    sqlsrv_close($conn);
}
