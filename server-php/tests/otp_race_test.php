<?php
// Parallel requests against one SQLite file, as PHP-FPM workers do (company manual S4, checklist 9)

/** Starts $n workers with the same arguments, lets them go at once; returns their reply statuses. */
function race($n, $args)
{
    $dir = dirname($args[1]);
    $go = $dir . '/go-' . bin2hex(random_bytes(4));
    $procs = array();
    for ($i = 0; $i < $n; $i++) {
        $cmd = array_merge(array(PHP_BINARY, __DIR__ . '/fixtures/otp_worker.php', $args[0], $args[1], $go), array_slice($args, 2));
        $pipes = array();
        $p = proc_open($cmd, array(1 => array('pipe', 'w'), 2 => array('pipe', 'w')), $pipes);
        $procs[] = array($p, $pipes);
    }
    usleep(300000); // wait for workers
    touch($go);
    $statuses = array();
    foreach ($procs as $item) {
        list($p, $pipes) = $item;
        $out = stream_get_contents($pipes[1]);
        $err = stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        proc_close($p);
        if (trim($err) !== '') throw new Exception('worker error: ' . trim($err));
        $statuses[] = (int) trim($out);
    }
    return $statuses;
}

test('10 parallel send-otp for one email: exactly 1 ok', function () {
    $db = temp_dir() . '/otp.sqlite';
    otp_store_open($db);
    $statuses = race(10, array('send', $db, 'a@jaymartinsurance.co.th'));
    eq(count(array_keys($statuses, 200)), 1, 'statuses ' . implode(',', $statuses));
    eq(count(array_keys($statuses, 429)), 9);
});

test('2 parallel verify with the right code: exactly 1 ok', function () {
    $db = temp_dir() . '/otp.sqlite';
    $store = otp_store_open($db);
    $store->replace_code('a@jaymartinsurance.co.th', hash_hmac('sha256', '123456', str_repeat('r', 40)), 1800000600, 1800000000);
    for ($round = 0; $round < 3; $round++) {
        if ($round > 0) $store->replace_code('a@jaymartinsurance.co.th', hash_hmac('sha256', '123456', str_repeat('r', 40)), 1800000600, 1800000000);
        $statuses = race(2, array('verify', $db, 'a@jaymartinsurance.co.th', '123456'));
        sort($statuses);
        eq($statuses, array(200, 401), 'round ' . $round);
    }
});

test('20 parallel wrong codes: only 5 are checked, then locked', function () {
    for ($round = 0; $round < 3; $round++) {
        $db = temp_dir() . '/otp.sqlite';
        $store = otp_store_open($db);
        $store->replace_code('a@jaymartinsurance.co.th', hash_hmac('sha256', '123456', str_repeat('r', 40)), 1800000600, 1800000000);
        $statuses = race(20, array('verify', $db, 'a@jaymartinsurance.co.th', '000000'));
        eq(array_values(array_unique($statuses)), array(401));
        $wrong = 0;
        foreach ($store->audit_rows() as $row) if (strpos($row['reason'], 'wrong') === 0) $wrong++;
        eq($wrong, 5, 'round ' . $round . ': codes compared');
        eq($store->user_state('a@jaymartinsurance.co.th')['failed'], 0, 'round ' . $round . ': the count restarted at the lock');
    }
});
