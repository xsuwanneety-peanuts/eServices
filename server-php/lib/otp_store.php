<?php
// Where the new OTP keeps its codes, requests, lockouts and audit log: one SQLite file in DATA_DIR
// (otp.sqlite) until the SQL Server tables exist. Times are whole seconds. Keyed by email, the one
// id that is the same in stage 1 (Firebase) and session mode. Codes are stored only as HMACs.
// BEGIN IMMEDIATE takes the file's write lock, so counting and writing in one transaction is atomic
// across PHP-FPM workers (company manual S4); busy_timeout makes the others wait instead of failing.

class OtpStore
{
    private $pdo;
    private $depth = 0;

    public function __construct($pdo)
    {
        $this->pdo = $pdo;
    }

    /** Runs $fn($this) in one write transaction; rolls back and rethrows on an exception. */
    public function transaction($fn)
    {
        if ($this->depth > 0) return call_user_func($fn, $this);
        $this->pdo->exec('BEGIN IMMEDIATE');
        $this->depth++;
        try {
            $result = call_user_func($fn, $this);
            $this->depth--;
            $this->pdo->exec('COMMIT');
            return $result;
        } catch (Throwable $e) {
            $this->depth--;
            $this->pdo->exec('ROLLBACK');
            throw $e;
        }
    }

    private function run($sql, $params)
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt;
    }

    private function one($sql, $params)
    {
        $row = $this->run($sql, $params)->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }

    public function add_request($email, $ip, $now)
    {
        $this->run('INSERT INTO otp_requests (email, ip, created_at) VALUES (?, ?, ?)', array($email, $ip, (int) $now));
    }

    public function count_requests_ip($ip, $since)
    {
        $row = $this->one('SELECT COUNT(*) AS n FROM otp_requests WHERE ip = ? AND created_at >= ?', array($ip, (int) $since));
        return (int) $row['n'];
    }

    public function count_requests_email($email, $since)
    {
        $row = $this->one('SELECT COUNT(*) AS n FROM otp_requests WHERE email = ? AND created_at >= ?', array($email, (int) $since));
        return (int) $row['n'];
    }

    public function last_request_at($email)
    {
        $row = $this->one('SELECT MAX(created_at) AS t FROM otp_requests WHERE email = ?', array($email));
        return $row['t'] === null ? null : (int) $row['t'];
    }

    /** One verify-otp call from $ip (for the per-IP verify cap). */
    public function add_verify($ip, $now)
    {
        $this->run('INSERT INTO otp_verifies (ip, created_at) VALUES (?, ?)', array($ip, (int) $now));
    }

    public function count_verifies_ip($ip, $since)
    {
        $row = $this->one('SELECT COUNT(*) AS n FROM otp_verifies WHERE ip = ? AND created_at >= ?', array($ip, (int) $since));
        return (int) $row['n'];
    }

    /** Marks every unused code of $email used, then adds the new one; returns its id. */
    public function replace_code($email, $hash, $expiresAt, $now)
    {
        $store = $this;
        return $this->transaction(function () use ($store, $email, $hash, $expiresAt, $now) {
            $store->run('UPDATE login_otps SET used_at = ? WHERE email = ? AND used_at IS NULL', array((int) $now, $email));
            $store->run(
                'INSERT INTO login_otps (email, otp_hash, expires_at, used_at, created_at) VALUES (?, ?, ?, NULL, ?)',
                array($email, $hash, (int) $expiresAt, (int) $now)
            );
            return (int) $store->pdo->lastInsertId();
        });
    }

    public function delete_code($id)
    {
        $this->run('DELETE FROM login_otps WHERE id = ?', array((int) $id));
    }

    /** The newest unused, unexpired code of $email: array(id, otp_hash), or null. */
    public function latest_code($email, $now)
    {
        $row = $this->one(
            'SELECT id, otp_hash FROM login_otps WHERE email = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1',
            array($email, (int) $now)
        );
        return $row === null ? null : array('id' => (int) $row['id'], 'otp_hash' => $row['otp_hash']);
    }

    /** True only for the one request that marks the code used. */
    public function use_code($id, $now)
    {
        return $this->run('UPDATE login_otps SET used_at = ? WHERE id = ? AND used_at IS NULL', array((int) $now, (int) $id))->rowCount() === 1;
    }

    public function user_state($email)
    {
        $row = $this->one('SELECT failed_count, lockout_until FROM otp_users WHERE email = ?', array($email));
        if ($row === null) return array('failed' => 0, 'lockout_until' => 0);
        return array('failed' => (int) $row['failed_count'], 'lockout_until' => (int) $row['lockout_until']);
    }

    /** One more wrong code; at $max the account is locked until $lockoutUntil and the count restarts. True when locked now. */
    public function add_failure($email, $max, $lockoutUntil)
    {
        $store = $this;
        return $this->transaction(function () use ($store, $email, $max, $lockoutUntil) {
            $store->run(
                'INSERT INTO otp_users (email, failed_count, lockout_until) VALUES (?, 1, 0)
                 ON CONFLICT(email) DO UPDATE SET failed_count = failed_count + 1',
                array($email)
            );
            $state = $store->user_state($email);
            if ($state['failed'] < $max) return false;
            $store->run('UPDATE otp_users SET failed_count = 0, lockout_until = ? WHERE email = ?', array((int) $lockoutUntil, $email));
            return true;
        });
    }

    public function clear_failures($email)
    {
        $this->run('UPDATE otp_users SET failed_count = 0, lockout_until = 0 WHERE email = ?', array($email));
    }

    /** Appends one audit row. Never pass a code or a token in $reason. */
    public function audit($action, $email, $ok, $reason, $ip, $userAgent, $now)
    {
        $this->run(
            'INSERT INTO audit_log (action, email, ok, reason, ip, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            array($action, $email, $ok ? 1 : 0, (string) $reason, (string) $ip, substr((string) $userAgent, 0, 300), (int) $now)
        );
    }

    public function audit_rows()
    {
        return $this->run('SELECT * FROM audit_log ORDER BY id', array())->fetchAll(PDO::FETCH_ASSOC);
    }

    /** Drops codes and requests older than a day (a request inside the last hour is never dropped). */
    public function prune($now)
    {
        $before = (int) $now - 86400;
        $this->run('DELETE FROM otp_requests WHERE created_at < ?', array($before));
        $this->run('DELETE FROM login_otps WHERE created_at < ?', array($before));
        $this->run('DELETE FROM otp_verifies WHERE created_at < ?', array($before));
    }
}

/** Opens (and creates if needed) the store at $path. */
function otp_store_open($path)
{
    $pdo = new PDO('sqlite:' . $path);
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_TIMEOUT, 5);
    $pdo->exec('PRAGMA busy_timeout = 5000');
    $pdo->exec('PRAGMA journal_mode = WAL');
    $pdo->exec('CREATE TABLE IF NOT EXISTS otp_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, ip TEXT NOT NULL, created_at INTEGER NOT NULL)');
    $pdo->exec('CREATE INDEX IF NOT EXISTS otp_requests_email ON otp_requests (email, created_at)');
    $pdo->exec('CREATE INDEX IF NOT EXISTS otp_requests_ip ON otp_requests (ip, created_at)');
    $pdo->exec('CREATE TABLE IF NOT EXISTS otp_verifies (id INTEGER PRIMARY KEY AUTOINCREMENT, ip TEXT NOT NULL, created_at INTEGER NOT NULL)');
    $pdo->exec('CREATE INDEX IF NOT EXISTS otp_verifies_ip ON otp_verifies (ip, created_at)');
    $pdo->exec('CREATE TABLE IF NOT EXISTS login_otps (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, otp_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER NULL, created_at INTEGER NOT NULL)');
    $pdo->exec('CREATE INDEX IF NOT EXISTS login_otps_email ON login_otps (email, used_at)');
    $pdo->exec('CREATE TABLE IF NOT EXISTS otp_users (email TEXT PRIMARY KEY, failed_count INTEGER NOT NULL DEFAULT 0, lockout_until INTEGER NOT NULL DEFAULT 0)');
    $pdo->exec('CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL, email TEXT NULL, ok INTEGER NOT NULL, reason TEXT NOT NULL, ip TEXT NOT NULL, user_agent TEXT NOT NULL, created_at INTEGER NOT NULL)');
    return new OtpStore($pdo);
}
