import { describe, expect, it } from 'vitest';
import type { VendorRequestFields } from './vendorMaster';
import { type VendorEntry, type VendorMatch, duplicateError, exactCodes, otherMatches, reasonFor, taxIdDigits, usable, withEntry } from './vendorRegister';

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

describe('taxIdDigits', () => {
  it('keeps digits only, 13 at most', () => {
    expect(taxIdDigits('0-1055-59999-99-1')).toBe('0105559999991');
    expect(taxIdDigits('01055599999912345')).toBe('0105559999991');
    expect(taxIdDigits('01055ก x')).toBe('01055');
    expect(taxIdDigits('๐๑๐๕๕๕๙๙๙๙๙๙๑')).toBe('0105559999991');
  });
});

describe('withEntry', () => {
  const typed = {
    action: 'create', vendorType: 'juristic', vendorSubtype: 'partner', purchaseCategory: 'goods', oldVendorCode: '',
    nameTh: 'typed', nameEn: 'Typed', taxId: '0105559999991', branch: '1', address: 'typed address', paymentTerm: '', bankName: 'typed bank',
  } as VendorRequestFields;
  const entry: VendorEntry = {
    code: 'C1', type: 'juristic', nameTh: 'บริษัท ก', nameEn: '', taxId: '0105559999991', branch: 'สำนักงานใหญ่', address: '', paymentTerm: '30 DAYS',
  };

  it('switches to a change of that code, filled in from the register', () => {
    expect(withEntry(typed, entry)).toMatchObject({
      action: 'change', oldVendorCode: 'C1', nameTh: 'บริษัท ก', branch: 'สำนักงานใหญ่', paymentTerm: '30 DAYS', vendorSubtype: 'partner',
    });
  });

  it('keeps what was typed where the register has nothing', () => {
    expect(withEntry(typed, entry)).toMatchObject({ nameEn: 'Typed', address: 'typed address', bankName: 'typed bank' });
  });

  it('a person listed as such changes the type, and the subtype is picked again', () => {
    const person = withEntry(typed, { ...entry, type: 'individual' });
    expect([person.vendorType, person.vendorSubtype]).toEqual(['individual', undefined]);
    expect(withEntry(typed, { ...entry, type: '' }).vendorType).toBe('juristic');
  });
});

describe('usable', () => {
  const s = match('C1', 'exact');
  const c = match('D1', 'exact', 'customer');

  it('a customer can be used when there is no supplier for the same number', () => {
    expect(usable(c, [c])).toBe(true);
    expect(usable(c, [c, match('C9', 'possible')])).toBe(true);
  });

  it('with both, only the supplier', () => {
    expect([usable(s, [s, c]), usable(c, [s, c])]).toEqual([true, false]);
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
