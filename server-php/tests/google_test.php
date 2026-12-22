<?php

function test_sa()
{
    return parse_service_account(file_get_contents(__DIR__ . '/fixtures/test-service-account.json'));
}

function jwt_part($jwt, $i)
{
    $parts = explode('.', $jwt);
    return json_decode(base64_decode(strtr($parts[$i], '-_', '+/')), true);
}

function google_routes($extra = array())
{
    return array_merge($extra, array(
        array('oauth2.googleapis.com/token', array(200, array('access_token' => 'AT', 'expires_in' => 3600))),
    ));
}

test('custom token matches the Worker byte for byte', function () {
    // createCustomToken(sa, 'uid-1', 1797300000) from otp-worker/src/google.ts with the same test key
    $expected = trim(file_get_contents(__DIR__ . '/fixtures/custom-token.txt'));
    eq(create_custom_token(test_sa(), 'uid-1', 1797300000), $expected);
});

test('custom token verifies with the public key and has the Firebase claims', function () {
    $jwt = create_custom_token(test_sa(), 'uid-1', 1797300000);
    $parts = explode('.', $jwt);
    $signature = base64_decode(strtr($parts[2], '-_', '+/'));
    $public = openssl_pkey_get_public(file_get_contents(__DIR__ . '/fixtures/test-public-key.pem'));
    eq(openssl_verify($parts[0] . '.' . $parts[1], $signature, $public, OPENSSL_ALGO_SHA256), 1);
    eq(jwt_part($jwt, 0), array('alg' => 'RS256', 'typ' => 'JWT'));
    $claims = jwt_part($jwt, 1);
    eq($claims['aud'], CUSTOM_TOKEN_AUD);
    eq($claims['uid'], 'uid-1');
    eq($claims['exp'] - $claims['iat'], 3600);
});

test('a broken key file throws without quoting it', function () {
    try {
        parse_service_account('{"private_key": "-----BEGIN SECRET');
        ok(false, 'should throw');
    } catch (Exception $e) {
        ok(strpos($e->getMessage(), 'SECRET') === false, 'message quotes the input');
    }
    try {
        parse_service_account('{"project_id":"p"}');
        ok(false, 'should throw');
    } catch (Exception $e) {
        eq($e->getMessage(), 'service account incomplete');
    }
});

test('access token is fetched once, then served from the cache', function () {
    $dir = temp_dir();
    $http = fake_http(google_routes(), $calls);
    eq(google_access_token(test_sa(), $http, $dir, 1000), 'AT');
    eq(google_access_token(test_sa(), $http, $dir, 1500), 'AT');
    eq(count($calls), 1);
    ok(strpos($calls[0]['body'], 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer') !== false, 'grant type');
    // Within a minute of expiry it asks again
    google_access_token(test_sa(), $http, $dir, 1000 + 3600 - 30);
    eq(count($calls), 2);
});

test('a corrupt token cache is ignored', function () {
    $dir = temp_dir();
    mkdir($dir . '/cache', 0700, true);
    file_put_contents(cache_path($dir, 'google-token-' . hash('sha256', test_sa()['client_email'])), 'not json');
    $http = fake_http(google_routes(), $calls);
    eq(google_access_token(test_sa(), $http, $dir, 1000), 'AT');
});

test('lookup_user reads uid and disabled, null when absent', function () {
    $http = fake_http(google_routes(array(
        array('accounts:lookup', function ($m, $u, $h, $body) {
            $asked = json_decode($body, true);
            return $asked['email'][0] === 'a@b.co'
                ? array(200, array('users' => array(array('localId' => 'U1', 'disabled' => true))))
                : array(200, array());
        }),
    )), $calls);
    eq(lookup_user(test_sa(), 'a@b.co', $http, temp_dir(), 1000), array('uid' => 'U1', 'disabled' => true));
    eq(lookup_user(test_sa(), 'none@b.co', $http, temp_dir(), 1000), null);
    eq($calls[1]['headers']['Authorization'], 'Bearer AT');
    ok(strpos($calls[1]['url'], '/projects/test-project/accounts:lookup') !== false, 'project in URL');
});

test('find_employee reads disabled from the first document', function () {
    $http = fake_http(google_routes(array(
        array('documents:runQuery', array(200, array(
            array('readTime' => 'x'),
            array('document' => array('name' => 'e/1', 'fields' => array('disabled' => array('booleanValue' => true)))),
        ))),
    )), $calls);
    eq(find_employee(test_sa(), 'a@b.co', $http, temp_dir(), 1000), array('disabled' => true, 'name' => ''));
    $query = json_decode($calls[1]['body'], true);
    eq($query['structuredQuery']['where']['fieldFilter']['value']['stringValue'], 'a@b.co');

    $none = fake_http(google_routes(array(array('documents:runQuery', array(200, array(array('readTime' => 'x')))))), $c2);
    eq(find_employee(test_sa(), 'a@b.co', $none, temp_dir(), 1000), null);
});

test('create_user returns the new uid', function () {
    $http = fake_http(google_routes(array(array('/accounts', array(200, array('localId' => 'NEW'))))), $calls);
    eq(create_user(test_sa(), 'a@b.co', $http, temp_dir(), 1000), 'NEW');
    eq(json_decode($calls[1]['body'], true), array('email' => 'a@b.co', 'emailVerified' => true));
});

test('a Google error throws', function () {
    $http = fake_http(google_routes(array(array('accounts:lookup', array(500, 'boom')))), $calls);
    try {
        lookup_user(test_sa(), 'a@b.co', $http, temp_dir(), 1000);
        ok(false, 'should throw');
    } catch (Exception $e) {
        eq($e->getMessage(), 'lookup 500');
    }
});

test('bot_id_token signs in with a custom token and caches the session', function () {
    $dir = temp_dir();
    $http = fake_http(google_routes(array(
        array('accounts:lookup', array(200, array('users' => array(array('localId' => 'BOT'))))),
        array('signInWithCustomToken', array(200, array('idToken' => 'ID1', 'expiresIn' => '3600'))),
    )), $calls);
    eq(bot_id_token(test_sa(), 'teams-bot@jmi.local', 'API', $http, $dir, 1000), 'ID1');
    eq(bot_id_token(test_sa(), 'teams-bot@jmi.local', 'API', $http, $dir, 2000), 'ID1');
    $signIns = 0;
    foreach ($calls as $call) if (strpos($call['url'], 'signInWithCustomToken?key=API') !== false) $signIns++;
    eq($signIns, 1);
});

test('find_employee reads the name for the OTP mail', function () {
    $http = fake_http(google_routes(array(
        array('documents:runQuery', array(200, array(
            array('document' => array('name' => 'e/1', 'fields' => array('name' => array('stringValue' => 'Suwannee Tongoaumyai')))),
        ))),
    )), $calls);
    eq(find_employee(test_sa(), 'a@b.co', $http, temp_dir(), 1000), array('disabled' => false, 'name' => 'Suwannee Tongoaumyai'));
});
