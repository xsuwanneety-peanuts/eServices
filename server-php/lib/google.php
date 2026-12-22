<?php
// Google calls made with the Firebase service-account key: OAuth access tokens, account lookup,
// Firebase custom tokens, and the bot's own sign-in (same as otp-worker/src/google.ts).

define('CUSTOM_TOKEN_AUD', 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit');
define('GOOGLE_SCOPES', 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/cloud-platform');
define('GOOGLE_TIMEOUT', 15);

/** The key file (JSON) as saved from the Firebase console; throws when a field is missing. */
function parse_service_account($json)
{
    $data = json_decode((string) $json, true);
    // Never quote the input in the message: it is the private key
    if (!is_array($data)) throw new Exception('service account is not valid JSON');
    foreach (array('project_id', 'client_email', 'private_key') as $field) {
        if (empty($data[$field]) || !is_string($data[$field])) throw new Exception('service account incomplete');
    }
    return array(
        'project_id' => $data['project_id'],
        'client_email' => $data['client_email'],
        'private_key' => $data['private_key'],
    );
}

function b64url_json($value)
{
    return b64url(json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
}

/** A JWT signed with RS256. */
function sign_jwt($claims, $pem)
{
    $input = b64url_json(array('alg' => 'RS256', 'typ' => 'JWT')) . '.' . b64url_json($claims);
    $key = openssl_pkey_get_private($pem);
    if ($key === false) throw new Exception('service account key unreadable');
    $signature = '';
    if (!openssl_sign($input, $signature, $key, OPENSSL_ALGO_SHA256)) throw new Exception('signing failed');
    return $input . '.' . b64url($signature);
}

/** Firebase custom token for an existing account; the web app passes it to signInWithCustomToken. */
function create_custom_token($sa, $uid, $now)
{
    return sign_jwt(array(
        'iss' => $sa['client_email'],
        'sub' => $sa['client_email'],
        'aud' => CUSTOM_TOKEN_AUD,
        'iat' => $now,
        'exp' => $now + 3600,
        'uid' => $uid,
    ), $sa['private_key']);
}

function cache_path($cacheDir, $name)
{
    return rtrim($cacheDir, '/\\') . '/cache/' . $name . '.json';
}

/** Calls Google and returns the decoded JSON; throws with a short label on any failure. */
function google_call($http, $method, $url, $headers, $body, $label)
{
    $res = call_user_func($http, $method, $url, $headers, $body, GOOGLE_TIMEOUT);
    if ($res['status'] < 200 || $res['status'] >= 300) throw new Exception($label . ' ' . $res['status']);
    $data = json_decode($res['body'], true);
    if (!is_array($data)) throw new Exception($label . ' bad reply');
    return $data;
}

/** OAuth access token for Google admin APIs, reused until a minute before it expires. */
function google_access_token($sa, $http, $cacheDir, $now)
{
    $path = cache_path($cacheDir, 'google-token-' . hash('sha256', $sa['client_email']));
    $cached = read_json_file($path);
    if ($cached !== null && isset($cached['token'], $cached['expiresAt']) && $cached['expiresAt'] > $now + 60) {
        return $cached['token'];
    }
    $assertion = sign_jwt(array(
        'iss' => $sa['client_email'],
        'scope' => GOOGLE_SCOPES,
        'aud' => 'https://oauth2.googleapis.com/token',
        'iat' => $now,
        'exp' => $now + 3600,
    ), $sa['private_key']);
    $data = google_call($http, 'POST', 'https://oauth2.googleapis.com/token',
        array('Content-Type' => 'application/x-www-form-urlencoded'),
        http_build_query(array('grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'assertion' => $assertion)),
        'token');
    if (empty($data['access_token'])) throw new Exception('token missing');
    $expiresIn = isset($data['expires_in']) ? (int) $data['expires_in'] : 3600;
    write_json_file($path, array('token' => $data['access_token'], 'expiresAt' => $now + $expiresIn));
    return $data['access_token'];
}

function bearer_json($token)
{
    return array('Authorization' => 'Bearer ' . $token, 'Content-Type' => 'application/json');
}

/** The Firebase account with this email, or null when there is none. */
function lookup_user($sa, $email, $http, $cacheDir, $now)
{
    $token = google_access_token($sa, $http, $cacheDir, $now);
    $data = google_call($http, 'POST',
        'https://identitytoolkit.googleapis.com/v1/projects/' . $sa['project_id'] . '/accounts:lookup',
        bearer_json($token), json_encode(array('email' => array($email))), 'lookup');
    if (empty($data['users'][0]['localId'])) return null;
    $user = $data['users'][0];
    return array('uid' => $user['localId'], 'disabled' => isset($user['disabled']) && $user['disabled'] === true);
}

/** The Employee Directory entry (Firestore `employees`) with this email, or null. */
function find_employee($sa, $email, $http, $cacheDir, $now)
{
    $token = google_access_token($sa, $http, $cacheDir, $now);
    $query = array('structuredQuery' => array(
        'from' => array(array('collectionId' => 'employees')),
        'where' => array('fieldFilter' => array(
            'field' => array('fieldPath' => 'email'),
            'op' => 'EQUAL',
            'value' => array('stringValue' => $email),
        )),
        'limit' => 1,
    ));
    $rows = google_call($http, 'POST',
        'https://firestore.googleapis.com/v1/projects/' . $sa['project_id'] . '/databases/(default)/documents:runQuery',
        bearer_json($token), json_encode($query), 'employees');
    foreach ($rows as $row) {
        if (!isset($row['document'])) continue;
        $fields = isset($row['document']['fields']) ? $row['document']['fields'] : array();
        $disabled = isset($fields['disabled']['booleanValue']) && $fields['disabled']['booleanValue'] === true;
        $name = isset($fields['name']['stringValue']) ? (string) $fields['name']['stringValue'] : '';
        return array('disabled' => $disabled, 'name' => $name);
    }
    return null;
}

/** Creates a sign-in account with no password (its email is proven by the OTP); returns its uid. */
function create_user($sa, $email, $http, $cacheDir, $now)
{
    $token = google_access_token($sa, $http, $cacheDir, $now);
    $data = google_call($http, 'POST',
        'https://identitytoolkit.googleapis.com/v1/projects/' . $sa['project_id'] . '/accounts',
        bearer_json($token), json_encode(array('email' => $email, 'emailVerified' => true)), 'create');
    if (empty($data['localId'])) throw new Exception('create bad reply');
    return $data['localId'];
}

/**
 * Signs the bot's own account in with a custom token and returns its ID token, reused until a
 * minute before it expires. Firestore rules apply to it as to a person.
 */
function bot_id_token($sa, $email, $apiKey, $http, $cacheDir, $now)
{
    $path = cache_path($cacheDir, 'bot-session');
    $cached = read_json_file($path);
    if ($cached !== null && isset($cached['idToken'], $cached['expiresAt']) && $cached['expiresAt'] > $now + 60) {
        return $cached['idToken'];
    }
    $user = lookup_user($sa, $email, $http, $cacheDir, $now);
    if ($user === null || $user['disabled']) throw new Exception('bot account missing or disabled');
    $data = google_call($http, 'POST',
        'https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=' . rawurlencode($apiKey),
        array('Content-Type' => 'application/json'),
        json_encode(array('token' => create_custom_token($sa, $user['uid'], $now), 'returnSecureToken' => true)),
        'bot sign-in');
    if (empty($data['idToken'])) throw new Exception('bot sign-in bad reply');
    $expiresIn = isset($data['expiresIn']) ? (int) $data['expiresIn'] : 3600;
    write_json_file($path, array('idToken' => $data['idToken'], 'expiresAt' => $now + $expiresIn));
    return $data['idToken'];
}
