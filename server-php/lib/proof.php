<?php
// A proof handed out with each code: HMAC over email|ref|expiry, keyed from the service-account key
// (same formula as otp-worker/src/proof.ts). Verify accepts only the email and ref it was issued
// for, within 10 minutes, so the server does not rely on Backoffice tying a ref to its email.
//
// Milliseconds since 1970 do not fit in a PHP 5 integer on Windows (32-bit there even on x64),
// so they are kept as floats and written as digit strings.

define('PROOF_TTL_MS', 600000);

function b64url($bytes)
{
    return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
}

/** Milliseconds since 1970, as a float. */
function now_ms()
{
    return floor(microtime(true) * 1000);
}

function ms_string($ms)
{
    return sprintf('%.0f', $ms);
}

function proof_signature($secret, $email, $ref, $expiresAt)
{
    $key = hash('sha256', 'otp-proof|' . $secret, true);
    return b64url(hash_hmac('sha256', $email . '|' . $ref . '|' . $expiresAt, $key, true));
}

function make_proof($secret, $email, $ref, $nowMs)
{
    $expiresAt = ms_string($nowMs + PROOF_TTL_MS);
    return $expiresAt . '.' . proof_signature($secret, $email, $ref, $expiresAt);
}

function check_proof($secret, $email, $ref, $proof, $nowMs)
{
    if (!is_string($proof)) return false;
    $parts = explode('.', $proof);
    if (count($parts) !== 2 || $parts[1] === '' || !ctype_digit($parts[0])) return false;
    if ((float) $parts[0] < $nowMs) return false;
    return hash_equals(proof_signature($secret, $email, $ref, $parts[0]), $parts[1]);
}
