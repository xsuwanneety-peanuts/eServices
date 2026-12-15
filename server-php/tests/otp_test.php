<?php

test('normalize_email trims and lower-cases', function () {
    eq(normalize_email('  Suwannee.To@Example.CO.TH '), 'suwannee.to@example.co.th');
    eq(normalize_email('not an email'), null);
    eq(normalize_email(42), null);
    eq(normalize_email(null), null);
});

test('is_otp wants exactly six digits', function () {
    eq(is_otp('123456'), true);
    eq(is_otp('12345a'), false);
    eq(is_otp('1234567'), false);
    eq(is_otp(123456), false);
});

test('request reply needs status 200 and a ref', function () {
    eq(parse_request_reply('{"status":200,"data":{"ref":"AB12"}}'), array('ok' => true, 'ref' => 'AB12'));
    eq(parse_request_reply('{"status":"200","data":{"ref":"AB12"}}'), array('ok' => true, 'ref' => 'AB12'));
    eq(parse_request_reply('<html>down</html>'), array('ok' => false, 'message' => otp_message('unavailable')));
    eq(parse_request_reply('{"status":400,"message":"ไม่พบอีเมล"}'), array('ok' => false, 'message' => 'ไม่พบอีเมล'));
    eq(parse_request_reply('{"status":200,"data":{"ref":""}}'), array('ok' => false, 'message' => otp_message('unavailable')));
});

test('verify reply needs message success', function () {
    eq(parse_verify_reply('{"status":200,"message":"success"}'), array('ok' => true));
    eq(parse_verify_reply('{"status":400,"message":"OTP ผิด"}'), array('ok' => false, 'message' => 'OTP ผิด'));
    eq(parse_verify_reply('{"status":400}'), array('ok' => false, 'message' => otp_message('wrongOtp')));
    eq(parse_verify_reply('oops'), array('ok' => false, 'message' => otp_message('unavailable')));
});

test('proof round-trips for its own email and ref only', function () {
    $now = 1797300000000.0;
    $proof = make_proof('key-text', 'a@b.co', 'REF1', $now);
    eq(check_proof('key-text', 'a@b.co', 'REF1', $proof, $now + 1000), true);
    eq(check_proof('key-text', 'x@b.co', 'REF1', $proof, $now), false, 'other email');
    eq(check_proof('key-text', 'a@b.co', 'REF2', $proof, $now), false, 'other ref');
    eq(check_proof('other-key', 'a@b.co', 'REF1', $proof, $now), false, 'other key');
    eq(check_proof('key-text', 'a@b.co', 'REF1', $proof, $now + PROOF_TTL_MS + 1), false, 'expired');
    eq(check_proof('key-text', 'a@b.co', 'REF1', 'garbage', $now), false, 'garbage');
    eq(check_proof('key-text', 'a@b.co', 'REF1', null, $now), false, 'missing');
});

test('proof matches the Worker byte for byte', function () {
    // makeProof('key-text', 'a@b.co', 'REF1', 1797300000000) from otp-worker/src/proof.ts
    eq(make_proof('key-text', 'a@b.co', 'REF1', 1797300000000.0), '1797300600000.bvptn507I-nYyFb4DmlQ9YHrcdu1YnvOM_-NHGqQgW8');
});

test('proof keeps the millisecond expiry exact', function () {
    $proof = make_proof('k', 'a@b.co', 'R', 1797300000123.0);
    eq(substr($proof, 0, strpos($proof, '.')), '1797300600123');
});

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
