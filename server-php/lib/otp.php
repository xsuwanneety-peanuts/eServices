<?php
// Sign-in messages, the sign-in error type and CORS for /assist. No network.

/** Thai messages shown on the login page as they are. */
function otp_messages()
{
    return array(
        'badEmail' => 'กรุณาระบุอีเมลให้ถูกต้อง',
        'noAccount' => 'ไม่พบอีเมลนี้ในระบบ กรุณาติดต่อผู้ดูแลระบบ',
        'badOtp' => 'กรุณาระบุรหัส OTP 6 หลัก',
        'wrongOtp' => 'รหัส OTP ไม่ถูกต้องหรือหมดอายุ',
        'unavailable' => 'ระบบส่งรหัส OTP ขัดข้อง กรุณาลองใหม่อีกครั้ง',
        'tooMany' => 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่',
    );
}

function otp_message($key)
{
    $all = otp_messages();
    return $all[$key];
}

/** A refused sign-in step: the HTTP status and the Thai message shown as it is. */
class OtpFailure extends Exception
{
    public $status;

    public function __construct($status, $message)
    {
        parent::__construct($message);
        $this->status = $status;
    }
}

/** CORS headers for a listed origin; nothing for any other. */
function cors_headers($origin, $allowed, $allowHeaders = 'content-type')
{
    $list = array_values(array_filter(array_map('trim', explode(',', (string) $allowed)), 'strlen'));
    if (!is_string($origin) || $origin === '' || !in_array($origin, $list, true)) return array();
    return array(
        'Access-Control-Allow-Origin' => $origin,
        'Access-Control-Allow-Methods' => 'POST, OPTIONS',
        'Access-Control-Allow-Headers' => $allowHeaders,
        'Access-Control-Max-Age' => '86400',
        'Vary' => 'Origin',
    );
}
