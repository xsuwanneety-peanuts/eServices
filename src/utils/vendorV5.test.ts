import { describe, expect, it } from 'vitest';
import { type VendorRequestFields, vendorDocumentsFor, vendorRequestError } from './vendorMaster';

const company: VendorRequestFields = {
  action: 'create',
  purchaseCategory: 'goods',
  oldVendorCode: '',
  neededBy: '',
  purpose: 'ใช้ทดสอบ',
  goodsServices: '',
  changeDetail: '',
  vendorType: 'juristic',
  vendorSubtype: 'partner',
  limitedCompany: false,
  vatRegistered: false,
  nameTh: 'บริษัท ก',
  nameEn: '',
  taxId: '0105555555555',
  branch: 'สำนักงานใหญ่',
  address: '',
  contact: '',
  paymentTerm: '',
  quotationRef: '',
  bankName: 'ธนาคาร',
  bankAccountName: 'บริษัท ก',
  bankAccountNo: '1234567890',
  currency: 'THB',
  swiftCode: '',
  iban: '',
  documents: [],
  otherDocument: '',
};
const companyDocs = ['หนังสือรับรองบริษัท', 'ใบแจ้งหนี้ / ใบเสนอราคา', 'หน้าบัญชีธนาคาร'];

describe('purchase category (item 2)', () => {
  it('is required for a new vendor', () => {
    expect(vendorRequestError({ ...company, purchaseCategory: undefined }, companyDocs)).toBe('กรุณาเลือกประเภทของคำขอ');
    expect(vendorRequestError(company, companyDocs)).toBe('');
  });

  it('is not asked for a change', () => {
    const change = { ...company, action: 'change' as const, purchaseCategory: undefined, oldVendorCode: 'V1', changeDetail: 'บัญชีใหม่' };
    expect(vendorRequestError(change, [])).toBe('');
  });
});

describe('limited company and document notes (item 7)', () => {
  const kind = { type: 'juristic' as const, subtype: 'partner' as const };

  it('บอจ.5 is required only for a limited company', () => {
    expect(vendorDocumentsFor(kind, false, false).find(d => d.name === 'บอจ.5')?.required).toBe(false);
    expect(vendorDocumentsFor(kind, false, true).find(d => d.name === 'บอจ.5')?.required).toBe(true);
    expect(vendorRequestError({ ...company, limitedCompany: true }, companyDocs)).toBe('กรุณาแนบ "บอจ.5"');
  });

  it('notes the age of the certificate and the kind of บอจ.', () => {
    const docs = vendorDocumentsFor(kind, false, false);
    expect(docs.find(d => d.name === 'หนังสือรับรองบริษัท')?.hint).toBe('อายุไม่เกิน 6 เดือน');
    expect(docs.find(d => d.name === 'บอจ.5')?.hint).toBe('แบบบริษัทจำกัด');
  });
});
