<?php
// The new OTP's SQLite store (lib/otp_store.php)

function fresh_otp_store()
{
    return otp_store_open(temp_dir() . '/otp.sqlite');
}

test('replace code supersedes old', function () {
    $s = fresh_otp_store();
    $first = $s->replace_code('a@x.co', 'h1', 2000, 1000);
    $second = $s->replace_code('a@x.co', 'h2', 2001, 1001);
    ok($second !== $first);
    $latest = $s->latest_code('a@x.co', 1500);
    eq($latest['id'], $second);
    eq($latest['otp_hash'], 'h2');
    // The first one is marked used, so it can never be used again
    eq($s->use_code($first, 1500), false);
});

test('use code only once', function () {
    $s = fresh_otp_store();
    $id = $s->replace_code('a@x.co', 'h', 2000, 1000);
    eq($s->use_code($id, 1100), true);
    eq($s->use_code($id, 1101), false);
    eq($s->latest_code('a@x.co', 1102), null);
});

test('expired code not returned', function () {
    $s = fresh_otp_store();
    $s->replace_code('a@x.co', 'h', 999, 900);
    eq($s->latest_code('a@x.co', 1000), null);
});

test('codes are per email', function () {
    $s = fresh_otp_store();
    $s->replace_code('a@x.co', 'ha', 2000, 1000);
    $s->replace_code('b@x.co', 'hb', 2000, 1000);
    $a = $s->latest_code('a@x.co', 1500);
    eq($a['otp_hash'], 'ha');
});

test('delete code', function () {
    $s = fresh_otp_store();
    $id = $s->replace_code('a@x.co', 'h', 2000, 1000);
    $s->delete_code($id);
    eq($s->latest_code('a@x.co', 1500), null);
});

test('request counts by email and ip', function () {
    $s = fresh_otp_store();
    $s->add_request('a@x.co', '1.1.1.1', 1000);
    $s->add_request('a@x.co', '2.2.2.2', 1100);
    $s->add_request('b@x.co', '1.1.1.1', 1200);
    eq($s->count_requests_email('a@x.co', 1000), 2);
    eq($s->count_requests_email('a@x.co', 1050), 1);
    eq($s->count_requests_ip('1.1.1.1', 1000), 2);
    eq($s->last_request_at('a@x.co'), 1100);
    eq($s->last_request_at('nobody@x.co'), null);
});

test('verify counts by ip', function () {
    $s = fresh_otp_store();
    $s->add_verify('1.1.1.1', 1000);
    $s->add_verify('1.1.1.1', 1100);
    $s->add_verify('2.2.2.2', 1100);
    eq($s->count_verifies_ip('1.1.1.1', 1000), 2);
    eq($s->count_verifies_ip('1.1.1.1', 1050), 1);
    $s->prune(1100 + 86401);
    eq($s->count_verifies_ip('1.1.1.1', 0), 0);
});

test('failures lock at max', function () {
    $s = fresh_otp_store();
    eq($s->user_state('a@x.co'), array('failed' => 0, 'lockout_until' => 0));
    for ($i = 1; $i <= 4; $i++) eq($s->add_failure('a@x.co', 5, 9999), false, 'failure ' . $i);
    eq($s->user_state('a@x.co'), array('failed' => 4, 'lockout_until' => 0));
    eq($s->add_failure('a@x.co', 5, 9999), true);
    eq($s->user_state('a@x.co'), array('failed' => 0, 'lockout_until' => 9999));
    $s->clear_failures('a@x.co');
    eq($s->user_state('a@x.co'), array('failed' => 0, 'lockout_until' => 0));
});

test('prune keeps last hour', function () {
    $s = fresh_otp_store();
    $now = 200000;
    $s->add_request('a@x.co', '1.1.1.1', $now - 3600);
    $s->add_request('a@x.co', '1.1.1.1', $now - 90000);
    $s->replace_code('a@x.co', 'h', $now - 89000, $now - 90000);
    $s->prune($now);
    eq($s->count_requests_email('a@x.co', 0), 1);
    eq($s->latest_code('a@x.co', 0), null);
});

test('transaction rolls back', function () {
    $s = fresh_otp_store();
    try {
        $s->transaction(function ($st) {
            $st->add_request('a@x.co', '1.1.1.1', 1000);
            throw new Exception('stop');
        });
        ok(false, 'expected the exception to come through');
    } catch (Exception $e) {
        eq($e->getMessage(), 'stop');
    }
    eq($s->count_requests_email('a@x.co', 0), 0);
    eq($s->transaction(function ($st) { return 'done'; }), 'done');
});

test('transaction rolls back on a php error too', function () {
    $s = fresh_otp_store();
    try {
        $s->transaction(function ($st) {
            $st->add_request('a@x.co', '1.1.1.1', 1000);
            throw new TypeError('bad');
        });
    } catch (Throwable $e) {
        eq(get_class($e), 'TypeError');
    }
    eq($s->count_requests_email('a@x.co', 0), 0);
    // The store is usable again afterwards (no transaction left open)
    $s->transaction(function ($st) { $st->add_request('b@x.co', '1.1.1.1', 1000); });
    eq($s->count_requests_email('b@x.co', 0), 1);
});

test('audit is kept', function () {
    $s = fresh_otp_store();
    $s->audit('send_ok', 'a@x.co', true, '', '1.1.1.1', 'UA', 1000);
    $rows = $s->audit_rows();
    eq(count($rows), 1);
    eq($rows[0]['action'], 'send_ok');
    eq((int) $rows[0]['ok'], 1);
    eq($rows[0]['ip'], '1.1.1.1');
});

test('store reopens the same file', function () {
    $path = temp_dir() . '/otp.sqlite';
    otp_store_open($path)->add_request('a@x.co', '1.1.1.1', 1000);
    eq(otp_store_open($path)->count_requests_email('a@x.co', 0), 1);
});
