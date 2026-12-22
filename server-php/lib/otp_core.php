<?php
// The new OTP's rules, in the order of the company manual (4.1 send-otp, 4.2 verify-otp).
// $ctx: config, http, store (OtpStore), ip, ua, now (seconds), account($email, $create) -> uid or
// OtpFailure, signed_in($email, $uid) -> array('token' => …) (stage 1) or array('cookie', 'user')
// (session mode). Never logs or audits a code, a session token or the Core Email token.

function otp_core_messages()
{
    return array(
        'badEmail' => 'กรุณาระบุอีเมลบริษัทให้ถูกต้อง',
        'badInput' => 'กรุณาระบุอีเมลและรหัส OTP 6 หลัก',
        'sendCap' => 'ขอรหัสบ่อยเกินไป กรุณาลองใหม่ภายหลัง',
        'verifyCap' => 'ทำรายการบ่อยเกินไป กรุณาลองใหม่ภายหลัง',
    );
}

/** The one 401 text for every failed check; the minutes follow LOGIN_LOCKOUT_MINUTES. */
function otp_core_denied($config)
{
    return 'รหัส OTP ไม่ถูกต้องหรือหมดอายุ หากลองหลายครั้งแล้ว กรุณารอ ' . otp_setting($config, 'LOGIN_LOCKOUT_MINUTES') . ' นาที';
}

/** Trimmed, lower-case email on exactly ALLOWED_EMAIL_DOMAIN, or null. */
function otp_core_email($raw, $config)
{
    if (!is_string($raw)) return null;
    $email = strtolower(trim($raw));
    $domain = strtolower(trim((string) $config['ALLOWED_EMAIL_DOMAIN']));
    if ($domain === '' || !preg_match('/^[^\s@]+@[^\s@]+$/', $email)) return null;
    return substr($email, -strlen('@' . $domain)) === '@' . $domain ? $email : null;
}

function otp_core_hash($config, $code)
{
    return hash_hmac('sha256', $code, (string) $config['OTP_HMAC_SECRET']);
}

/** A random code of OTP_LENGTH digits, zero-padded, from a CSPRNG with no bias (S1). */
function otp_core_code($config)
{
    $len = otp_setting($config, 'OTP_LENGTH');
    return str_pad((string) random_int(0, (int) pow(10, $len) - 1), $len, '0', STR_PAD_LEFT);
}

/**
 * POST send-otp. Returns array('reply' => reply array, 'after' => callable|null): the caller sends
 * the reply first, then runs 'after' (finding the account and sending the mail), so the reply
 * looks and takes the same whether or not the email has an account (S5).
 */
function otp_send($body, $ctx)
{
    $config = $ctx['config'];
    $store = $ctx['store'];
    $now = (int) $ctx['now'];
    $msg = otp_core_messages();
    $email = otp_core_email(isset($body['email']) ? $body['email'] : null, $config);
    if ($email === null) return array('reply' => reply(400, array('error' => $msg['badEmail'])), 'after' => null);

    $cooldown = otp_setting($config, 'OTP_COOLDOWN_SECONDS');
    $blocked = $store->transaction(function ($s) use ($email, $ctx, $now, $config, $cooldown, $msg) {
        if ($s->count_requests_ip($ctx['ip'], $now - 3600) >= otp_setting($config, 'OTP_MAX_PER_HOUR_PER_IP')) {
            return reply(429, array('error' => $msg['sendCap']));
        }
        $last = $s->last_request_at($email);
        if ($last !== null && $now - $last < $cooldown) {
            $left = $cooldown - ($now - $last);
            return reply(429, array('error' => 'กรุณารอ ' . $left . ' วินาที', 'secondsLeft' => $left));
        }
        if ($s->count_requests_email($email, $now - 3600) >= otp_setting($config, 'OTP_MAX_PER_HOUR')) {
            return reply(429, array('error' => $msg['sendCap']));
        }
        $s->add_request($email, $ctx['ip'], $now);
        return null;
    });
    if ($blocked !== null) return array('reply' => $blocked, 'after' => null);

    $after = function () use ($email, $ctx, $now, $config, $store) {
        $audit = function ($action, $ok, $reason) use ($store, $email, $ctx, $now) {
            $store->audit($action, $email, $ok, $reason, $ctx['ip'], $ctx['ua'], $now);
        };
        $store->prune($now);
        try {
            call_user_func($ctx['account'], $email, true);
        } catch (OtpFailure $e) {
            return $audit('send_skipped', false, 'no_account');
        } catch (Exception $e) {
            return $audit('send_failed', false, 'account_lookup');
        }
        $state = $store->user_state($email);
        if ($state['lockout_until'] > $now) return $audit('send_skipped', false, 'locked');
        $code = otp_core_code($config);
        $id = $store->replace_code($email, otp_core_hash($config, $code), $now + otp_setting($config, 'OTP_TTL_MINUTES') * 60, $now);
        // The name only makes the greeting: a failed lookup sends the code without it
        $name = '';
        if (isset($ctx['name_of'])) {
            try {
                $name = (string) call_user_func($ctx['name_of'], $email);
            } catch (Exception $e) {
                $name = '';
            }
        }
        $sent = send_otp_mail($config, $ctx['http'], $email, $code, $name);
        if (!$sent['ok']) {
            $store->delete_code($id);
            return $audit('send_failed', false, $sent['reason']);
        }
        $audit('send_ok', true, $sent['reason']);
    };
    return array('reply' => reply(200, array('ok' => true)), 'after' => $after);
}

/** POST verify-otp. Returns a reply array (with Set-Cookie in session mode). */
function otp_check($body, $ctx)
{
    $config = $ctx['config'];
    $store = $ctx['store'];
    $now = (int) $ctx['now'];
    $msg = otp_core_messages();
    $len = otp_setting($config, 'OTP_LENGTH');
    $rawEmail = isset($body['email']) && is_string($body['email']) ? strtolower(trim($body['email'])) : '';
    $code = isset($body['code']) && is_string($body['code']) ? $body['code'] : '';
    if ($rawEmail === '' || !preg_match('/^\d{' . $len . '}$/', $code)) return reply(400, array('error' => $msg['badInput']));

    $capped = $store->transaction(function ($s) use ($ctx, $now, $config) {
        if ($s->count_verifies_ip($ctx['ip'], $now - 3600) >= otp_setting($config, 'VERIFY_MAX_PER_HOUR_PER_IP')) return true;
        $s->add_verify($ctx['ip'], $now);
        return false;
    });
    if ($capped) return reply(429, array('error' => $msg['verifyCap']));

    $denied = reply(401, array('error' => otp_core_denied($config)));
    $audit = function ($ok, $reason) use ($store, $rawEmail, $ctx, $now) {
        $store->audit($ok ? 'verify_ok' : 'verify_failed', $rawEmail, $ok, $reason, $ctx['ip'], $ctx['ua'], $now);
    };
    $email = otp_core_email($rawEmail, $config);
    if ($email === null) {
        $audit(false, 'no_account');
        return $denied;
    }
    try {
        $uid = call_user_func($ctx['account'], $email, false);
    } catch (OtpFailure $e) {
        $audit(false, 'no_account');
        return $denied;
    }
    // Lockout check, compare and count in one write transaction, so a burst of guesses sent at once
    // is checked one by one and stops at the lock (S4). Local SQLite only: the lock is held briefly.
    $outcome = $store->transaction(function ($s) use ($email, $now, $config, $code) {
        if ($s->user_state($email)['lockout_until'] > $now) return 'locked';
        $row = $s->latest_code($email, $now);
        if ($row === null) return 'no_code';
        if (!hash_equals($row['otp_hash'], otp_core_hash($config, $code))) {
            $until = $now + otp_setting($config, 'LOGIN_LOCKOUT_MINUTES') * 60;
            return $s->add_failure($email, otp_setting($config, 'LOGIN_MAX_ATTEMPTS'), $until) ? 'wrong_locked' : 'wrong';
        }
        if (!$s->use_code($row['id'], $now)) return 'race';
        $s->clear_failures($email);
        return 'ok';
    });
    if ($outcome !== 'ok') {
        $audit(false, $outcome);
        return $denied;
    }
    $result = call_user_func($ctx['signed_in'], $email, $uid);
    $audit(true, '');
    if (isset($result['cookie'])) return reply(200, array('user' => $result['user']), array('Set-Cookie' => $result['cookie']));
    return reply(200, array('ok' => true, 'token' => $result['token']));
}
