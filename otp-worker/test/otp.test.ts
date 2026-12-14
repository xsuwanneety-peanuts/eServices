import { describe, expect, it } from 'vitest';
import { MESSAGES, corsHeaders, isOtp, normalizeEmail, parseRequestReply, parseVerifyReply } from '../src/otp';

describe('normalizeEmail', () => {
  it('trims and lower-cases', () => expect(normalizeEmail(' Name@Jaymart.co.th ')).toBe('name@jaymart.co.th'));
  it('rejects text that is not an email', () => expect(normalizeEmail('not-an-email')).toBeNull());
  it('rejects non-strings', () => expect(normalizeEmail(42)).toBeNull());
});

describe('isOtp', () => {
  it('accepts six digits', () => expect(isOtp('123456')).toBe(true));
  it.each(['12345', '12 456', 'abcdef', 123456])('rejects %s', v => expect(isOtp(v)).toBe(false));
});

describe('parseRequestReply', () => {
  it('reads the ref', () =>
    expect(parseRequestReply('{"status":200,"data":{"ref":"AB12CD"}}')).toEqual({ ok: true, ref: 'AB12CD' }));
  it('fails without a ref', () => expect(parseRequestReply('{"status":200,"data":{}}').ok).toBe(false));
  it('fails on HTML with the outage message', () =>
    expect(parseRequestReply('<html>')).toEqual({ ok: false, message: MESSAGES.unavailable }));
});

describe('parseVerifyReply', () => {
  it('accepts success', () => expect(parseVerifyReply('{"status":200,"message":"success"}')).toEqual({ ok: true }));
  it("passes on Backoffice's own message", () =>
    expect(parseVerifyReply('{"status":400,"message":"OTP หมดอายุ"}')).toEqual({ ok: false, message: 'OTP หมดอายุ' }));
  it('falls back to the wrong-code message', () =>
    expect(parseVerifyReply('{"status":400}')).toEqual({ ok: false, message: MESSAGES.wrongOtp }));
  it('treats garbage as an outage', () =>
    expect(parseVerifyReply('garbage')).toEqual({ ok: false, message: MESSAGES.unavailable }));
});

describe('corsHeaders', () => {
  it('echoes an allowed origin', () =>
    expect(corsHeaders('http://localhost:3000', 'http://localhost:3000')['Access-Control-Allow-Origin']).toBe(
      'http://localhost:3000'
    ));
  it('gives nothing to other origins', () =>
    expect(corsHeaders('https://evil.example', 'http://localhost:3000')).toEqual({}));
});
