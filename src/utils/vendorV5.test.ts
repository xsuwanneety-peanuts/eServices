import { describe, expect, it } from 'vitest';
import type { VendorMasterData } from '../types';
import {
  VENDOR_WORKFLOW,
  type VendorRequestFields,
  vendorDocumentsFor,
  vendorHeadCheckError,
  vendorHeadCheckItems,
  vendorRequestError,
} from './vendorMaster';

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

describe('head of department check (item 3)', () => {
  const asData = (f: VendorRequestFields, documents: string[]) => ({ ...f, documents }) as unknown as VendorMasterData;
  const person = { ...company, vendorType: 'individual' as const, vendorSubtype: 'agent' as const, nameTh: 'สมชาย', taxId: '1101700230708' };

  it('lists a person\'s data and documents', () => {
    expect(vendorHeadCheckItems(asData(person, [])).map(i => i.label)).toEqual([
      'ข้อมูลคำขอ (ประเภท / เหตุผล)',
      'ชื่อ-นามสกุล',
      'เลขบัตรประจำตัวประชาชน',
      'ที่อยู่ตามบัตรประชาชน',
      'ชื่อผู้ติดต่อ / โทรศัพท์',
      'ข้อมูลบัญชีธนาคาร',
      'เอกสาร: บัตรประชาชน',
      'เอกสาร: ใบแจ้งหนี้ / ใบเสนอราคา',
      'เอกสาร: หน้าบัญชีธนาคาร',
    ]);
  });

  it('lists a company\'s 13 items; a document it does not need is ไม่เกี่ยวข้อง', () => {
    const items = vendorHeadCheckItems(asData(company, ['หนังสือรับรองบริษัท']));
    expect(items).toHaveLength(13);
    expect(items.find(i => i.label === 'เอกสาร: ภ.พ.20 (ถ้าจด VAT)')?.fixed).toBe('na');
    expect(items.find(i => i.label === 'เอกสาร: หนังสือรับรองบริษัท')?.fixed).toBeUndefined();
    expect(items.find(i => i.label === 'เอกสาร: ใบแจ้งหนี้ / ใบเสนอราคา')?.fixed).toBeUndefined();
  });

  it('a foreign company is also checked for SWIFT / IBAN', () => {
    const foreign = { ...company, vendorSubtype: 'foreign' as const };
    const labels = vendorHeadCheckItems(asData(foreign, [])).map(i => i.label);
    expect(labels).toContain('SWIFT / IBAN');
    expect(labels).not.toContain('เอกสาร: บอจ.5');
  });

  it('every item needs an answer, and ไม่ครบ blocks approval', () => {
    const items = vendorHeadCheckItems(asData(person, []));
    const all = Object.fromEntries(items.map(i => [i.key, 'complete' as const]));
    expect(vendorHeadCheckError(items, {})).toBe('กรุณาเลือก ครบ / ไม่ครบ ให้ทุกข้อ');
    expect(vendorHeadCheckError(items, all)).toBe('');
    expect(vendorHeadCheckError(items, { ...all, [items[1].key]: 'incomplete' })).toBe(
      'มีข้อที่ไม่ครบ กรุณาส่งกลับแก้ไขพร้อมหมายเหตุ'
    );
  });

  it('the head step has its own panel', () => {
    expect(VENDOR_WORKFLOW.steps[1].task).toBe('vendor_head_check');
    expect(VENDOR_WORKFLOW.steps[1].approverType).toBe('reports_to');
  });
});
