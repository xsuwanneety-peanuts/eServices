import { describe, expect, it } from 'vitest';
import type { VendorMasterData } from '../types';
import {
  type VendorRequestFields,
  englishOnly,
  validThaiId,
  vendorAnswers,
  vendorDocumentBoxes,
  vendorDocumentsFor,
  vendorKind,
  vendorKindLabel,
  vendorRequestError,
  vendorSummaryLines,
} from './vendorMaster';

const base: VendorRequestFields = {
  action: 'create',
  purchaseCategory: 'commission',
  oldVendorCode: '',
  neededBy: '',
  purpose: 'ใช้ทดสอบ',
  goodsServices: '',
  changeDetail: '',
  vendorType: 'individual',
  vendorSubtype: 'agent',
  vatRegistered: false,
  nameTh: 'สมชาย ใจดี',
  nameEn: '',
  taxId: '1-1017-00230-70-8',
  branch: '',
  address: '',
  contact: '',
  paymentTerm: '',
  quotationRef: '',
  bankName: 'ธนาคารทดสอบ',
  bankAccountName: 'สมชาย ใจดี',
  bankAccountNo: '1234567890',
  currency: 'THB',
  swiftCode: '',
  iban: '',
  documents: [],
  otherDocument: '',
};
const allIndividualDocs = ['บัตรประชาชน', 'ใบแจ้งหนี้ / ใบเสนอราคา', 'หน้าบัญชีธนาคาร'];

describe('vendorKind and vendorKindLabel', () => {
  it('reads an old foreign vendor as a juristic one of subtype ต่างประเทศ', () => {
    expect(vendorKind({ vendorType: 'foreign' })).toEqual({ type: 'juristic', subtype: 'foreign' });
    expect(vendorKindLabel({ vendorType: 'foreign' })).toBe('นิติบุคคล · ต่างประเทศ');
  });

  it('names the type and the subtype', () => {
    expect(vendorKindLabel({ vendorType: 'individual', vendorSubtype: 'agent' })).toBe('บุคคลธรรมดา · ตัวแทน (Agent)');
    expect(vendorKindLabel({ vendorType: 'juristic' })).toBe('นิติบุคคล');
  });
});

describe('vendorDocumentsFor', () => {
  const names = (list: { name: string; required: boolean }[]) => list.map(d => `${d.name}${d.required ? '*' : ''}`);

  it('a person needs ID card, invoice and bank book page', () => {
    expect(names(vendorDocumentsFor({ type: 'individual', subtype: 'employee' }, false))).toEqual([
      'บัตรประชาชน*',
      'ใบแจ้งหนี้ / ใบเสนอราคา*',
      'หน้าบัญชีธนาคาร*',
    ]);
  });

  it('a company needs ภ.พ.20 only when VAT registered', () => {
    const kind = { type: 'juristic' as const, subtype: 'partner' as const };
    expect(names(vendorDocumentsFor(kind, false, true))).toEqual([
      'หนังสือรับรองบริษัท*',
      'ภ.พ.20 (ถ้าจด VAT)',
      'บอจ.5*',
      'ใบแจ้งหนี้ / ใบเสนอราคา*',
      'หน้าบัญชีธนาคาร*',
    ]);
    expect(names(vendorDocumentsFor(kind, true))).toContain('ภ.พ.20 (ถ้าจด VAT)*');
  });

  it('a foreign company has no Thai company papers', () => {
    expect(names(vendorDocumentsFor({ type: 'juristic', subtype: 'foreign' }, false))).toEqual([
      'หนังสือรับรองบริษัท',
      'ใบแจ้งหนี้ / ใบเสนอราคา*',
      'หน้าบัญชีธนาคาร*',
    ]);
  });
});

describe('vendorDocumentBoxes', () => {
  it('keeps a document name of an old request', () => {
    const old = { vendorType: 'juristic', documents: ['หนังสือรับรองนิติบุคคล'], vatRegistered: true } as unknown as VendorMasterData;
    expect(vendorDocumentBoxes(old)).toContain('หนังสือรับรองนิติบุคคล');
    expect(vendorDocumentBoxes(old)).toContain('บอจ.5');
  });
});

describe('validThaiId', () => {
  it('checks the last digit', () => {
    expect(validThaiId('1-1017-00230-70-8')).toBe(true);
    expect(validThaiId('1101700230709')).toBe(false);
    expect(validThaiId('110170023070')).toBe(false);
  });
});

describe('vendorRequestError', () => {
  it('is empty for a complete person', () => {
    expect(vendorRequestError(base, allIndividualDocs)).toBe('');
  });

  it('asks for the subtype (a draft from before the change has none)', () => {
    expect(vendorRequestError({ ...base, vendorSubtype: undefined }, allIndividualDocs)).toBe('กรุณาเลือกประเภทผู้ขาย');
  });

  it('refuses a wrong ID card number', () => {
    expect(vendorRequestError({ ...base, taxId: '1101700230709' }, allIndividualDocs)).toBe('เลขบัตรประชาชนไม่ถูกต้อง');
  });

  it('asks for a missing required document on a new vendor', () => {
    expect(vendorRequestError(base, ['บัตรประชาชน', 'หน้าบัญชีธนาคาร'])).toBe('กรุณาแนบ "ใบแจ้งหนี้ / ใบเสนอราคา"');
  });

  it('needs no document for a change', () => {
    expect(vendorRequestError({ ...base, action: 'change', oldVendorCode: 'V1', changeDetail: 'เปลี่ยนบัญชี' }, [])).toBe('');
  });

  it('a foreign company needs SWIFT on create but no Thai tax id', () => {
    const foreign = { ...base, vendorType: 'juristic' as const, vendorSubtype: 'foreign' as const, nameTh: '', nameEn: 'ACME Ltd', taxId: '' };
    const docs = ['ใบแจ้งหนี้ / ใบเสนอราคา', 'หน้าบัญชีธนาคาร'];
    expect(vendorRequestError(foreign, docs)).toBe('ผู้ขายต่างประเทศต้องกรอก SWIFT / BIC Code');
    expect(vendorRequestError({ ...foreign, swiftCode: 'BKKBTHBK' }, docs)).toBe('');
  });
});

describe('the English name', () => {
  it('keeps English, digits and symbols, and drops other letters', () => {
    expect(englishOnly('ACME (Thailand) Co., Ltd. 24/7 & Sons #1 @ 50% ฿')).toBe('ACME (Thailand) Co., Ltd. 24/7 & Sons #1 @ 50% ฿');
    expect(englishOnly('Café Müller')).toBe('Café Müller');
    expect(englishOnly('บริษัท ACME จำกัด ที่ ๑')).toBe(' ACME   ');
    expect(englishOnly('中文 ABC')).toBe(' ABC');
  });

  it('refuses Thai kept in an older draft', () => {
    const company = { ...base, vendorType: 'juristic' as const, vendorSubtype: 'partner' as const, nameEn: 'ทดสอบ Co', taxId: '0105555555555' };
    expect(vendorRequestError(company, [])).toBe('ชื่อภาษาอังกฤษต้องเป็นตัวอักษรภาษาอังกฤษเท่านั้น');
  });
});

describe('vendorAnswers by type', () => {
  it('a person shows type and subtype and no VAT', () => {
    const answers = vendorAnswers(base as unknown as VendorMasterData);
    expect(answers.find(a => a.label === 'ประเภทผู้ขาย')?.value).toBe('บุคคลธรรมดา · ตัวแทน (Agent)');
    expect(answers.some(a => a.label === 'VAT')).toBe(false);
  });
});

describe('vendorSummaryLines', () => {
  it('a person shows the type, the name and the ID card number', () => {
    const lines = vendorSummaryLines({ ...base, vendorSubtype: 'employee' } as unknown as VendorMasterData);
    expect(lines).toEqual([
      { label: 'ประเภทผู้ขาย', value: 'บุคคลธรรมดา · พนักงานบริษัท' },
      { label: 'ชื่อ-นามสกุล', value: 'สมชาย ใจดี' },
      { label: 'เลขบัตรประชาชน', value: '1-1017-00230-70-8' },
    ]);
  });

  it('a company shows tax id and branch', () => {
    const company = { ...base, vendorType: 'juristic', vendorSubtype: 'partner', nameEn: 'A Co', taxId: '0105555555555', branch: 'สำนักงานใหญ่' };
    expect(vendorSummaryLines(company as unknown as VendorMasterData)[2]).toEqual({
      label: 'เลขผู้เสียภาษี / สาขา',
      value: '0105555555555 / สำนักงานใหญ่',
    });
  });
});
