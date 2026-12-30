import { describe, expect, it } from 'vitest';
import type { VendorMasterData } from '../types';
import {
  VENDOR_COMPLIANCE_NATURES,
  VENDOR_WORKFLOW,
  complianceLabel,
  vendorComplianceError,
  type VendorRequestFields,
  vendorDocumentRows,
  vendorDocumentsFor,
  vendorHeadCheckItems,
  vendorFieldsForEdit,
  vendorFilesForEdit,
  vendorResubmitted,
  vendorRequestError,
  vendorSelfApproval,
  vendorStatusAfter,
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

describe('section 04 as read', () => {
  const file = (name: string, label?: string) => ({ name, label });
  const rows = (documents: string[], otherDocument: string, files: { name: string; label?: string }[]) =>
    vendorDocumentRows({ documents, otherDocument }, files).map(r => [r.name, r.files.map(f => f.name)]);

  it('puts each file beside its document, the named other one included', () => {
    expect(rows(['บอจ.5', 'หน้าบัญชีธนาคาร'], 'สัญญา', [file('b', 'หน้าบัญชีธนาคาร'), file('c', 'อื่น ๆ (สัญญา)'), file('a', 'บอจ.5'), file('a2', 'บอจ.5')])).toEqual([
      ['บอจ.5', ['a', 'a2']],
      ['หน้าบัญชีธนาคาร', ['b']],
      ['อื่น ๆ (สัญญา)', ['c']],
    ]);
  });

  it('loses neither a document without a file nor a file without a document', () => {
    expect(rows(['บอจ.5'], 'สัญญา', [file('x'), file('y', 'บัตรประชาชน')])).toEqual([
      ['บอจ.5', []],
      ['อื่น ๆ (สัญญา)', []],
      ['อื่น ๆ', ['x']],
      ['บัตรประชาชน', ['y']],
    ]);
  });
});

describe('status in the register', () => {
  it('follows from what was asked; a change leaves it as it is', () => {
    expect((['create', 'reactivate', 'suspend', 'change'] as const).map(vendorStatusAfter)).toEqual(['Active', 'Active', 'Suspended', '']);
  });
});

describe('purchase category (item 2)', () => {
  it('is required for a new vendor', () => {
    expect(vendorRequestError({ ...company, purchaseCategory: undefined }, companyDocs)).toBe('กรุณาเลือกประเภทของคำขอ');
    expect(vendorRequestError(company, companyDocs)).toBe('');
  });

  it('only suspending or reopening a vendor needs a purpose', () => {
    expect(vendorRequestError({ ...company, purpose: '' }, companyDocs)).toBe('');
    const old = { ...company, purpose: '', oldVendorCode: 'V1', changeDetail: 'บัญชีใหม่' };
    expect(vendorRequestError({ ...old, action: 'change' }, [])).toBe('');
    for (const action of ['suspend', 'reactivate'] as const) {
      expect(vendorRequestError({ ...old, action }, [])).toBe('กรุณากรอก "วัตถุประสงค์ / เหตุผลที่ขอ"');
    }
  });

  it('is not asked for a change', () => {
    const change = { ...company, action: 'change' as const, purchaseCategory: undefined, oldVendorCode: 'V1', changeDetail: 'บัญชีใหม่' };
    expect(vendorRequestError(change, [])).toBe('');
  });
});

describe('บอจ.5 and document notes (item 7)', () => {
  const kind = { type: 'juristic' as const, subtype: 'partner' as const };

  const boj5 = (vat: boolean, limited?: boolean) => vendorDocumentsFor(kind, vat, limited).find(d => d.name === 'บอจ.5')?.required;

  it('บอจ.5 is required when registered for VAT, and only then', () => {
    expect([boj5(true), boj5(false)]).toEqual([true, false]);
    const vat = { ...company, vatRegistered: true };
    expect(vendorRequestError(vat, [...companyDocs, 'ภ.พ.20 (ถ้าจด VAT)'])).toBe('กรุณาแนบ "บอจ.5"');
    expect(vendorRequestError(vat, [...companyDocs, 'ภ.พ.20 (ถ้าจด VAT)', 'บอจ.5'])).toBe('');
    expect(vendorRequestError(company, companyDocs)).toBe('');
  });

  it('a request sent with the old บริษัทจำกัด tick keeps what it was asked for', () => {
    expect([boj5(true, false), boj5(false, true)]).toEqual([false, true]);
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
      'ข้อมูลคำขอ (ประเภท)',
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

  it('shows a file saved under the old name of ภ.พ.20 with the new wording', () => {
    const file = { label: 'ภ.พ.20 (ถ้าจด VAT)' };
    expect(vendorDocumentRows({ documents: [file.label], otherDocument: '' }, [file])).toEqual([
      { name: 'ภ.พ.20 (กรณีจด VAT)', files: [file] },
    ]);
  });

  it('lists a company\'s 13 items; a document it does not need is ไม่เกี่ยวข้อง', () => {
    const items = vendorHeadCheckItems(asData(company, ['หนังสือรับรองบริษัท']));
    expect(items).toHaveLength(13);
    expect(items.find(i => i.label === 'เอกสาร: ภ.พ.20 (กรณีจด VAT)')?.fixed).toBe('na');
    expect(items.find(i => i.label === 'เอกสาร: หนังสือรับรองบริษัท')?.fixed).toBeUndefined();
    expect(items.find(i => i.label === 'เอกสาร: ใบแจ้งหนี้ / ใบเสนอราคา')?.fixed).toBeUndefined();
  });

  it('a foreign company is also checked for SWIFT / IBAN', () => {
    const foreign = { ...company, vendorSubtype: 'foreign' as const };
    const labels = vendorHeadCheckItems(asData(foreign, [])).map(i => i.label);
    expect(labels).toContain('SWIFT / IBAN');
    expect(labels).not.toContain('เอกสาร: บอจ.5');
  });

  it('the head step goes to who the requester reports to', () => {
    expect(VENDOR_WORKFLOW.steps[1].task).toBe('vendor_head_check');
    expect(VENDOR_WORKFLOW.steps[1].approverType).toBe('reports_to');
  });
});

describe('Compliance detail (item 4)', () => {
  it('asks for related or not', () => {
    expect(vendorComplianceError(undefined)).toBe('กรุณาเลือกว่าเกี่ยวข้องกับบริษัทหรือไม่');
    expect(vendorComplianceError({ related: false, detail: '' })).toBe('');
  });

  it('related needs a nature, the other text and the person', () => {
    expect(vendorComplianceError({ related: true, natures: [], persons: 'ก', detail: '' })).toBe(
      'กรุณาเลือกลักษณะความเกี่ยวข้องอย่างน้อย 1 ข้อ'
    );
    expect(vendorComplianceError({ related: true, natures: ['อื่น ๆ'], otherNature: ' ', persons: 'ก', detail: '' })).toBe(
      'กรุณาระบุลักษณะ "อื่น ๆ"'
    );
    expect(vendorComplianceError({ related: true, natures: ['ผู้ถือหุ้น'], persons: '', detail: '' })).toBe(
      'กรุณาระบุชื่อ-นามสกุลบุคคลที่เกี่ยวข้อง'
    );
    expect(vendorComplianceError({ related: true, natures: ['ผู้ถือหุ้น'], persons: 'นาย ก', detail: '' })).toBe('');
  });

  it('lists the 12 natures of the slide', () => {
    expect(VENDOR_COMPLIANCE_NATURES).toHaveLength(12);
    expect(VENDOR_COMPLIANCE_NATURES.at(-1)).toBe('อื่น ๆ');
  });

  it('says how it is related and who', () => {
    expect(
      complianceLabel({ related: true, natures: ['ผู้ถือหุ้น', 'อื่น ๆ'], otherNature: 'ญาติ', persons: 'นาย ก', detail: '' })
    ).toBe('เกี่ยวข้องกับบริษัท: ผู้ถือหุ้น, อื่น ๆ: ญาติ · บุคคลที่เกี่ยวข้อง: นาย ก');
  });
});

describe('no self-approval (item 9)', () => {
  const req = { vendorMaster: {}, requestorEmail: 'req@x', currentStepIndex: 3 } as unknown as Parameters<typeof vendorSelfApproval>[0];

  it('the requester may not decide a later step of their own Vendor request', () => {
    expect(vendorSelfApproval(req, 'REQ@x')).toBe(true);
    expect(vendorSelfApproval(req, 'staff@x')).toBe(false);
  });

  it('applies only to Vendor requests', () => {
    expect(vendorSelfApproval({ ...req, vendorMaster: undefined }, 'req@x')).toBe(false);
  });
});

describe('head check send-back and empty data (review fixes)', () => {
  const asData = (f: VendorRequestFields, documents: string[]) => ({ ...f, documents }) as unknown as VendorMasterData;

  it('on a suspend request, data the requester left blank is ไม่เกี่ยวข้อง', () => {
    const suspend = { ...company, action: 'suspend' as const, bankName: '', bankAccountName: '', bankAccountNo: '', paymentTerm: '' };
    const items = vendorHeadCheckItems(asData(suspend, []));
    expect(items.find(i => i.label === 'ข้อมูลบัญชีธนาคาร')?.fixed).toBe('na');
    expect(items.find(i => i.label === 'เงื่อนไขการชำระเงิน')?.fixed).toBe('na');
    expect(items.find(i => i.label === 'ชื่อภาษาไทย / อังกฤษ')?.fixed).toBeUndefined();
  });

  it('on a new vendor nothing is fixed but documents', () => {
    const blank = { ...company, paymentTerm: '' };
    expect(vendorHeadCheckItems(asData(blank, [])).find(i => i.label === 'เงื่อนไขการชำระเงิน')?.fixed).toBeUndefined();
  });
});

describe('fixing a returned request with the whole form', () => {
  const sent = {
    ...company,
    documents: ['หนังสือรับรองบริษัท'],
    docNo: 'VMR-2026-00009',
    date: '25/12/2569',
    department: 'IT',
    requestedBy: 'เพชรรัตน์',
    headCheck: { results: { request: 'complete' }, remark: 'ขาด บอจ.5' },
    compliance: { related: false, detail: '' },
    review: { checks: {}, bankEvidence: 'โทรยืนยัน', remark: '', setup: { vendorCode: 'V1' } },
  } as unknown as VendorMasterData;

  it('opens with what the requester typed, not with what others recorded', () => {
    const fields = vendorFieldsForEdit(sent);
    expect(fields.nameTh).toBe('บริษัท ก');
    expect(fields.purchaseCategory).toBe('goods');
    for (const key of ['docNo', 'date', 'department', 'requestedBy', 'headCheck', 'compliance', 'review'])
      expect(fields).not.toHaveProperty(key);
  });

  it('an old foreign vendor opens as นิติบุคคล · ต่างประเทศ', () => {
    const fields = vendorFieldsForEdit({ ...sent, vendorType: 'foreign', vendorSubtype: undefined });
    expect([fields.vendorType, fields.vendorSubtype]).toEqual(['juristic', 'foreign']);
  });

  it('puts each file back in its slot, and a slot that no longer exists in อื่น ๆ', () => {
    const file = (id: string, label?: string) => ({ id, name: id, size: '1 KB', type: 'pdf', chunks: 1, label });
    const out = vendorFilesForEdit(
      [file('a', 'หนังสือรับรองบริษัท'), file('b', 'อื่น ๆ (แผนที่)'), file('c', 'หลักฐานบัญชีธนาคาร'), file('d')],
      ['หนังสือรับรองบริษัท', 'หน้าบัญชีธนาคาร']
    );
    expect(out.map(f => [f.id, f.label])).toEqual([
      ['a', 'หนังสือรับรองบริษัท'],
      ['b', 'อื่น ๆ'],
      ['c', 'อื่น ๆ'],
      ['d', 'อื่น ๆ'],
    ]);
  });

  it('takes the new data, keeps the number and Compliance, and drops the checks made on the old data', () => {
    const out = vendorResubmitted(sent, { ...vendorFieldsForEdit(sent), bankAccountNo: '999', documents: ['บอจ.5'] });
    expect(out.bankAccountNo).toBe('999');
    expect(out.documents).toEqual(['บอจ.5']);
    expect([out.docNo, out.date, out.department, out.requestedBy]).toEqual(['VMR-2026-00009', '25/12/2569', 'IT', 'เพชรรัตน์']);
    expect(out.compliance).toEqual(sent.compliance);
    // Accounting's old ticks and Vendor Code must not pass a changed bank account
    expect(out.review).toBeUndefined();
    expect(out.headCheck).toBeUndefined();
  });
});
