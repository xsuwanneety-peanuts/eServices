<?php

test('within_limit allows the limit, then refuses until the period passes', function () {
    $dir = temp_dir();
    eq(within_limit($dir, 'request', 'a@b.co', 1, 60, 1000), true);
    eq(within_limit($dir, 'request', 'a@b.co', 1, 60, 1030), false);
    eq(within_limit($dir, 'request', 'other@b.co', 1, 60, 1030), true, 'other email');
    eq(within_limit($dir, 'verify', 'a@b.co', 1, 60, 1030), true, 'other bucket');
    eq(within_limit($dir, 'request', 'a@b.co', 1, 60, 1061), true, 'after the period');
});

test('within_limit ignores a corrupt file', function () {
    $dir = temp_dir();
    mkdir($dir . '/limits', 0700, true);
    file_put_contents($dir . '/limits/request-' . hash('sha256', 'a@b.co') . '.json', '{"times":');
    eq(within_limit($dir, 'request', 'a@b.co', 1, 60, 1000), true);
});

test('no email appears in limit file names', function () {
    $dir = temp_dir();
    within_limit($dir, 'request', 'secret.person@b.co', 1, 60, 1000);
    foreach (glob($dir . '/limits/*') as $file) ok(strpos($file, 'secret') === false, 'email in file name');
});

test('CORS only for a listed origin', function () {
    $h = cors_headers('http://localhost:3000', 'http://localhost:3000, https://x.github.io');
    eq($h['Access-Control-Allow-Origin'], 'http://localhost:3000');
    eq(count($h), 5);
    eq(cors_headers('https://evil.example', 'http://localhost:3000'), array());
    eq(cors_headers(null, 'http://localhost:3000'), array());
});

test('json_body treats anything but an object as empty', function () {
    eq(json_body('{"email":"a@b.co"}'), array('email' => 'a@b.co'));
    eq(json_body('"x"'), array());
    eq(json_body('[1,2]'), array());
    eq(json_body('{'), array());
    eq(json_body(''), array());
});
