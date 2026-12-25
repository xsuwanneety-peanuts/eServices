import { describe, expect, it } from 'vitest';
import { type VendorMatch, duplicateError, exactCodes, otherMatches, reasonFor } from './vendorRegister';

const match = (code: string, level: VendorMatch['level'], source: VendorMatch['source'] = 'supplier'): VendorMatch => ({
  source,
  code,
  name: 'x',
  branch: '00000',
  status: '',
  level,
  by: level === 'exact' ? 'taxId' : 'name',
});

describe('duplicateError', () => {
  it('a new vendor that is already there needs a reason', () => {
    const exact = [match('C1', 'exact')];
    expect(duplicateError('create', exact, ' ')).toBe('ผู้ขายรายนี้มีอยู่แล้ว กรุณาใช้ "เปลี่ยนแปลง" หรือระบุเหตุผลที่ต้องสร้างใหม่');
    expect(duplicateError('create', exact, 'เปิดรหัส Supplier เพิ่ม')).toBe('');
  });

  it('a possible match only warns, and other actions are not asked', () => {
    expect(duplicateError('create', [match('C1', 'possible')], '')).toBe('');
    expect(duplicateError('change', [match('C1', 'exact')], '')).toBe('');
    expect(duplicateError('create', [], '')).toBe('');
  });
});

describe('otherMatches', () => {
  it('leaves out the vendor the request is about', () => {
    expect(otherMatches([match('C1', 'exact'), match('D1', 'exact')], ' c1 ').map(m => m.code)).toEqual(['D1']);
    expect(otherMatches([match('C1', 'exact')], '').map(m => m.code)).toEqual(['C1']);
  });
});

describe('reasonFor', () => {
  it('counts only for the vendors it was written for', () => {
    const a = [match('C1', 'exact'), match('C9', 'possible')];
    const written = { codes: ['C1'], reason: 'เปิดรหัสเพิ่ม' };
    expect(exactCodes(a)).toEqual(['C1']);
    expect(reasonFor(written, a)).toBe('เปิดรหัสเพิ่ม');
    expect(reasonFor(written, [match('C2', 'exact')])).toBe('');
    expect(reasonFor(undefined, a)).toBe('');
  });
});
