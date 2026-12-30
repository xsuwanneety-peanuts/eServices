import { describe, expect, it } from 'vitest';
import type { VendorMasterData } from '../types';
import { splitLines, supplierRow, supplierWorkbook } from './vendorExcel';
import { SUPPLIER_COLUMNS } from './vendorExcel';

const vendor = {
  action: 'create',
  vendorType: 'juristic',
  nameTh: 'บริษัท ตัวอย่าง จำกัด',
  nameEn: 'Sample Co., Ltd.',
  taxId: '0105559999991',
  branch: 'สำนักงานใหญ่',
  address: '9/197 ชั้นที่ 4B อาคารตัวอย่าง ถนนรัชดาภิเษก แขวงจตุจักร เขตจตุจักร กรุงเทพมหานคร 10900',
  paymentTerm: '30 วัน',
  oldVendorCode: '',
  review: { remark: '', setup: { vendorCode: 'C01N0009', glCode: '', status: 'Active' } },
} as unknown as VendorMasterData;
const asObject = (v: Partial<VendorMasterData> = {}) => {
  const row = supplierRow({ ...vendor, ...v } as VendorMasterData);
  return Object.fromEntries(SUPPLIER_COLUMNS.map((c, i) => [c.name, row[i]]));
};

describe('the Supplier row', () => {
  it("fills Accounting's columns the way the workbook does", () => {
    expect(asObject()).toEqual({
      Code: 'C01N0009',
      'Name/Add1': 'บริษัท ตัวอย่าง จำกัด',
      'Name/Add2': '',
      'ADD/Add3': '9/197 ชั้นที่ 4B อาคารตัวอย่าง ถนนรัชดาภิเษก',
      'ADD/Add4': 'แขวงจตุจักร เขตจตุจักร กรุงเทพมหานคร 10900',
      'ADD/Add5': '',
      ShortHeading: 'C01N0009',
      Lookup: 'C01N0009',
      'Tax ID': '0105559999991',
      'Tax Branch/Area': '00000',
      'Payment Terms': '30 DAYS',
      'TB Grouping': 21070101,
      A1_FS: 'BS160301',
    });
  });

  it('writes branches and terms in the same form', () => {
    expect(['12', 'สาขาที่ 3', 'รัชดา'].map(branch => asObject({ branch })['Tax Branch/Area'])).toEqual(['00012', '00003', 'รัชดา']);
    expect(['30', '45 days', 'เงินสด', ''].map(paymentTerm => asObject({ paymentTerm })['Payment Terms'])).toEqual(['30 DAYS', '45 DAYS', 'เงินสด', '']);
    expect(asObject({ vendorType: 'individual', branch: '' })['Tax Branch/Area']).toBe('');
  });

  it('a vendor with only an English name uses it', () => {
    expect(asObject({ nameTh: '' })['Name/Add1']).toBe('Sample Co., Ltd.');
  });
});

describe('splitLines', () => {
  it('cuts at a space, 50 characters at most', () => {
    const lines = splitLines('ก'.repeat(30) + ' ' + 'ข'.repeat(30), 3);
    expect(lines).toEqual(['ก'.repeat(30), 'ข'.repeat(30), '']);
  });

  it('cuts a word that is too long, never between a letter and its vowel or tone mark', () => {
    const [first, second] = splitLines('ก'.repeat(49) + 'ที่อยู่', 2);
    expect([first, second]).toEqual(['ก'.repeat(49), 'ที่อยู่']);
  });

  it('loses nothing: what does not fit stays in the last field', () => {
    const text = Array.from({ length: 6 }, (_, i) => String(i).repeat(40)).join(' ');
    expect(splitLines(text, 3).join(' ')).toBe(text);
  });
});

describe('supplierWorkbook', () => {
  it('is a zip that holds the sheet, with special characters escaped', async () => {
    const bytes = supplierWorkbook([supplierRow({ ...vendor, nameTh: 'A & B <1>' } as VendorMasterData)]);
    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith('PK\u0003\u0004')).toBe(true);
    expect(text).toContain('A &amp; B &lt;1&gt;');
    expect(text).toContain('<sheet name="Supplier"');
    expect(text).toContain('<v>21070101</v>');
  });
});
