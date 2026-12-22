<?php
// Sign-in with the company Backoffice OTP (same as otp-worker/src/index.ts):
//   POST /otp/request {email, resend?} -> {ref, proof}     the employee gets a code by email
//   POST /otp/verify  {email, otp, ref, proof} -> {token}  a Firebase custom token for their account
// The proof ties the ref to the email for 10 minutes; codes are rate-limited per email.
// Only the web pages in ALLOWED_ORIGINS may call it. Never logs emails, codes, refs or tokens.

define('BACKOFFICE_TIMEOUT', 15);
define('REQUEST_LIMIT', 1);
define('VERIFY_LIMIT', 5);
define('LIMIT_PERIOD', 60);

class OtpFailure extends Exception
{
    public $status;

    public function __construct($status, $message)
    {
        parent::__construct($message);
        $this->status = $status;
    }
}

/**
 * $ctx: config (array), http (callable), dir (string), now (seconds), nowMs (float), secret (string, signs
 * the proofs), account (callable: $email, $create -> the account id, or throws OtpFailure 404) and
 * signed_in (callable: $email, $accountId -> the verify reply). Firebase mode also has sa (array).
 */
function call_backoffice($ctx, $fields)
{
    try {
        $res = call_user_func($ctx['http'], 'POST', $ctx['config']['OTP_API_URL'],
            array('Content-Type' => 'application/x-www-form-urlencoded'), http_build_query($fields), BACKOFFICE_TIMEOUT);
    } catch (Exception $e) {
        log_line('backoffice unreachable');
        throw new OtpFailure(502, otp_message('unavailable'));
    }
    return $res['body'];
}

function check_limit($ctx, $bucket, $email, $limit)
{
    if (!within_limit($ctx['dir'], $bucket, $email, $limit, LIMIT_PERIOD, $ctx['now'])) {
        throw new OtpFailure(429, otp_message('tooMany'));
    }
}

/**
 * The account uid for this email, or a 404. Who may sign in: anyone with an enabled account, unless
 * the Employee Directory has them switched off. An active employee with no account yet gets one
 * when $create is set (asking for a code), so admins only add people to the directory.
 */
function active_account($ctx, $email, $create)
{
    $user = lookup_user($ctx['sa'], $email, $ctx['http'], $ctx['dir'], $ctx['now']);
    $employee = find_employee($ctx['sa'], $email, $ctx['http'], $ctx['dir'], $ctx['now']);
    if (($employee !== null && $employee['disabled']) || ($user !== null && $user['disabled'])) {
        throw new OtpFailure(404, otp_message('noAccount'));
    }
    if ($user !== null) return $user['uid'];
    if ($employee === null || !$create) throw new OtpFailure(404, otp_message('noAccount'));
    return create_user($ctx['sa'], $email, $ctx['http'], $ctx['dir'], $ctx['now']);
}

function otp_request($body, $ctx)
{
    $email = normalize_email(isset($body['email']) ? $body['email'] : null);
    if ($email === null) throw new OtpFailure(400, otp_message('badEmail'));
    check_limit($ctx, 'request', $email, REQUEST_LIMIT);
    call_user_func($ctx['account'], $email, true);
    $fields = array('Email' => $email);
    if (isset($body['resend']) && $body['resend'] === true) $fields['OtpAgain'] = 'Y';
    $result = parse_request_reply(call_backoffice($ctx, $fields));
    if (!$result['ok']) throw new OtpFailure(502, $result['message']);
    return array('ref' => $result['ref'], 'proof' => make_proof($ctx['secret'], $email, $result['ref'], $ctx['nowMs']));
}

function otp_verify($body, $ctx)
{
    $email = normalize_email(isset($body['email']) ? $body['email'] : null);
    if ($email === null) throw new OtpFailure(400, otp_message('badEmail'));
    check_limit($ctx, 'verify', $email, VERIFY_LIMIT);
    $otp = isset($body['otp']) ? $body['otp'] : null;
    $ref = isset($body['ref']) ? $body['ref'] : null;
    if (!is_otp($otp) || !is_string($ref) || $ref === '') throw new OtpFailure(400, otp_message('badOtp'));
    $proof = isset($body['proof']) ? $body['proof'] : null;
    if (!check_proof($ctx['secret'], $email, $ref, $proof, $ctx['nowMs'])) throw new OtpFailure(401, otp_message('wrongOtp'));
    $result = parse_verify_reply(call_backoffice($ctx, array('Email' => $email, 'otp' => $otp, 'ref' => $ref)));
    if (!$result['ok']) {
        throw new OtpFailure($result['message'] === otp_message('unavailable') ? 502 : 401, $result['message']);
    }
    // Checked again after the code: an account disabled while the code was on its way gets no token
    $uid = call_user_func($ctx['account'], $email, false);
    return call_user_func($ctx['signed_in'], $email, $uid);
}

/**
 * Handles one call. $config holds OTP_API_URL, ALLOWED_ORIGINS, DATA_DIR and the key file's text
 * as SERVICE_ACCOUNT_JSON. Returns a reply array.
 */
function otp_handle($path, $method, $origin, $rawBody, $config, $http, $nowMs)
{
    $cors = cors_headers($origin, $config['ALLOWED_ORIGINS']);
    if (empty($cors)) return text_reply(403, 'Forbidden');
    if ($method === 'OPTIONS') return array(204, $cors, '');
    // Once the new OTP is on, Backoffice's OTP is closed: every sign-in follows the company manual
    if (isset($config['OTP_FLOW']) && $config['OTP_FLOW'] === 'core') return reply(404, array('error' => 'Not found'), $cors);
    if ($method !== 'POST' || ($path !== '/otp/request' && $path !== '/otp/verify')) {
        return reply(404, array('error' => 'Not found'), $cors);
    }
    $body = json_body($rawBody);
    try {
        $saText = $config['SERVICE_ACCOUNT_JSON'];
        $ctx = array(
            'config' => $config,
            'http' => $http,
            'sa' => parse_service_account($saText),
            'secret' => $saText,
            'dir' => $config['DATA_DIR'],
            'now' => (int) floor($nowMs / 1000),
            'nowMs' => $nowMs,
        );
        // Stage 1: the account is the Firebase one, and a right code gets a Firebase custom token
        $ctx['account'] = function ($email, $create) use (&$ctx) {
            return active_account($ctx, $email, $create);
        };
        $ctx['signed_in'] = function ($email, $uid) use (&$ctx) {
            return array('token' => create_custom_token($ctx['sa'], $uid, $ctx['now']));
        };
        $result = $path === '/otp/request' ? otp_request($body, $ctx) : otp_verify($body, $ctx);
        return reply(200, $result, $cors);
    } catch (OtpFailure $e) {
        return reply($e->status, array('error' => $e->getMessage()), $cors);
    } catch (Exception $e) {
        // The class only: messages can quote input, such as part of the key
        log_line('otp failed: ' . get_class($e));
        return reply(502, array('error' => otp_message('unavailable')), $cors);
    }
}
