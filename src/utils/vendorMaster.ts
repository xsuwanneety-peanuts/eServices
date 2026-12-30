import {
  ApprovalAuditEntry,
  DepartmentId,
  DocumentRequest,
  MenuItemPermission,
  StepTask,
  VendorAction,
  VendorHeadResult,
  VendorCheckResult,
  VendorMasterData,
  VendorPurchaseCategory,
  VendorSetup,
  VendorSubtype,
  VendorType,
  WorkflowDefinition,
} from '../types';
import { CORPORATE_DEPARTMENTS } from '../data/mockData';

// Vendor Master Request Form: Accounting's paper form for creating or changing a vendor,
// done in the system. Sections 01–04 are filled in by the requesting department; Compliance
// records whether the vendor is related to the company; 05–07 by Accounting (staff key it into
// SunSystems and issue the Vendor Code, the head of accounting approves).
// Like the other built-in forms it is added to each project's data once.
export const VENDOR_FORM_ID = 'form-vendor-master';
export const VENDOR_WORKFLOW_ID = 'wf-vendor-master';
export const VENDOR_SEED_MARKER = 'seed-vendor-master-form';
/** Replaces the stored flow once with the one below (Compliance, two accounting steps; 2026-12-25). */
export const VENDOR_FLOW_V2_MARKER = 'seed-vendor-flow-compliance';
/** Replaces it once more when the head step got its own check (slide 11). */
export const VENDOR_FLOW_V3_MARKER = 'seed-vendor-flow-head-check';
export const VENDOR_COMPLIANCE_DEPARTMENT: DepartmentId = 'compliance_legal';
/** มนวรรธน์ จันทร์ชั่ง (ผู้ช่วยผู้อำนวยการ, บัญชีและภาษี), named by the user as head of accounting. */
export const VENDOR_ACCOUNTING_HEAD_ID = 'emp-1797905214162';
export const VENDOR_FORM_NAME = 'Vendor Master Request Form (ขอสร้าง / เปลี่ยนแปลงข้อมูลผู้ขาย)';
export const VENDOR_DOC_PREFIX = 'VMR';
export const VENDOR_DEPARTMENT: DepartmentId = 'accounting_tax';

export const VENDOR_ACTIONS: { value: VendorAction; label: string }[] = [
  { value: 'create', label: 'สร้างใหม่' },
  { value: 'change', label: 'เปลี่ยนแปลง' },
  { value: 'suspend', label: 'ระงับ' },
  { value: 'reactivate', label: 'เปิดใช้งานอีกครั้ง' },
];
/** The two types a requester picks from (2026-12-25); 'foreign' became a juristic subtype. */
export type VendorKindType = Exclude<VendorType, 'foreign'>;
export const VENDOR_TYPES: { value: VendorKindType; label: string }[] = [
  { value: 'individual', label: 'บุคคลธรรมดา' },
  { value: 'juristic', label: 'นิติบุคคล' },
];
export const VENDOR_SUBTYPES: { value: VendorSubtype; label: string; type: VendorKindType }[] = [
  { value: 'person', label: 'บุคคลทั่วไป', type: 'individual' },
  { value: 'agent', label: 'ตัวแทน (Agent)', type: 'individual' },
  { value: 'employee', label: 'พนักงานบริษัท', type: 'individual' },
  { value: 'broker', label: 'โบรกเกอร์', type: 'juristic' },
  { value: 'partner', label: 'คู่ค้าทั่วไป', type: 'juristic' },
  { value: 'foreign', label: 'ต่างประเทศ', type: 'juristic' },
];
/** Only these say why: a new vendor and a change (which has ข้อมูลเดิมและข้อมูลใหม่) are not asked. */
export const vendorNeedsPurpose = (action: VendorAction): boolean => action === 'suspend' || action === 'reactivate';
export type VendorKind = { type: VendorKindType; subtype?: VendorSubtype };
export const VENDOR_PURCHASE_CATEGORIES: { value: VendorPurchaseCategory; label: string }[] = [
  { value: 'goods', label: 'สินค้า / บริการ' },
  { value: 'promotion', label: 'ส่งเสริมการขาย' },
  { value: 'commission', label: 'ค่านายหน้า' },
];
export const purchaseCategoryLabel = (c?: VendorPurchaseCategory) =>
  VENDOR_PURCHASE_CATEGORIES.find(x => x.value === c)?.label ?? '';

/** The type and subtype of a request; one made before 2026-12-25 as 'foreign' is นิติบุคคล · ต่างประเทศ. */
export const vendorKind = (data: Pick<VendorMasterData, 'vendorType' | 'vendorSubtype'>): VendorKind =>
  data.vendorType === 'foreign'
    ? { type: 'juristic', subtype: 'foreign' }
    : { type: data.vendorType, subtype: data.vendorSubtype };

/** "บุคคลธรรมดา · ตัวแทน (Agent)", or the type alone when there is no subtype. */
export const vendorKindLabel = (data: Pick<VendorMasterData, 'vendorType' | 'vendorSubtype'>): string => {
  const kind = vendorKind(data);
  const type = VENDOR_TYPES.find(t => t.value === kind.type)?.label ?? kind.type;
  const sub = VENDOR_SUBTYPES.find(s => s.value === kind.subtype)?.label;
  return sub ? `${type} · ${sub}` : type;
};

const DOC_ID_CARD = 'บัตรประชาชน';
const DOC_INVOICE = 'ใบแจ้งหนี้ / ใบเสนอราคา';
const DOC_BANK = 'หน้าบัญชีธนาคาร';
const DOC_COMPANY = 'หนังสือรับรองบริษัท';
const DOC_PP20 = 'ภ.พ.20 (ถ้าจด VAT)';
const DOC_BOJ5 = 'บอจ.5';
/** A document's name as shown. The names above are saved on requests and drafts, so they stay as they are. */
export const vendorDocLabel = (name: string): string => (name === DOC_PP20 ? 'ภ.พ.20 (กรณีจด VAT)' : name);

/**
 * Section 04 for a type: the documents to attach, and which are required for a new vendor. บอจ.5 goes
 * with VAT; `limitedCompany` is the tick that decided it on requests sent before 2026-12-29.
 */
export const vendorDocumentsFor = (
  kind: VendorKind,
  vatRegistered: boolean,
  limitedCompany?: boolean
): { name: string; required: boolean; hint?: string }[] =>
  kind.type === 'individual'
    ? [DOC_ID_CARD, DOC_INVOICE, DOC_BANK].map(name => ({ name, required: true }))
    : kind.subtype === 'foreign'
      ? [
          { name: DOC_COMPANY, required: false, hint: 'อายุไม่เกิน 6 เดือน' },
          { name: DOC_INVOICE, required: true },
          { name: DOC_BANK, required: true },
        ]
      : [
          { name: DOC_COMPANY, required: true, hint: 'อายุไม่เกิน 6 เดือน' },
          { name: DOC_PP20, required: vatRegistered },
          { name: DOC_BOJ5, required: limitedCompany ?? vatRegistered, hint: 'แบบบริษัทจำกัด' },
          { name: DOC_INVOICE, required: true },
          { name: DOC_BANK, required: true },
        ];

/** The tick boxes of section 04 on the printed form: the type's list, then names an older request has. */
export const vendorDocumentBoxes = (data: VendorMasterData): string[] => {
  const list = vendorDocumentsFor(vendorKind(data), data.vatRegistered, data.limitedCompany).map(d => d.name);
  return [...list, ...data.documents.filter(d => !list.includes(d))];
};

/** Who the vendor is, in three lines, for the panels of Compliance and Accounting. */
export const vendorSummaryLines = (data: VendorMasterData): { label: string; value: string }[] =>
  vendorKind(data).type === 'individual'
    ? [
        { label: 'ประเภทผู้ขาย', value: vendorKindLabel(data) },
        { label: 'ชื่อ-นามสกุล', value: data.nameTh || '—' },
        { label: 'เลขบัตรประชาชน', value: data.taxId || '—' },
      ]
    : [
        { label: 'ประเภทผู้ขาย', value: vendorKindLabel(data) },
        { label: 'ผู้ขาย', value: [data.nameTh, data.nameEn].filter(Boolean).join(' / ') || '—' },
        { label: 'เลขผู้เสียภาษี / สาขา', value: [data.taxId, data.branch].filter(Boolean).join(' / ') || '—' },
      ];

/**
 * What the requester's head ticked (slide 11) on requests decided before 2026-12-29, by type: the data,
 * then each document of the type.
 * A document the request does not need (not required, or not a new vendor, and no file) is fixed ไม่เกี่ยวข้อง.
 */
export const vendorHeadCheckItems = (data: VendorMasterData): { key: string; label: string; fixed?: 'na' }[] => {
  const kind = vendorKind(data);
  const fields =
    kind.type === 'individual'
      ? ['ชื่อ-นามสกุล', 'เลขบัตรประจำตัวประชาชน', 'ที่อยู่ตามบัตรประชาชน', 'ชื่อผู้ติดต่อ / โทรศัพท์', 'ข้อมูลบัญชีธนาคาร']
      : [
          'ชื่อภาษาไทย / อังกฤษ',
          'เลขประจำตัวผู้เสียภาษี',
          'สำนักงานใหญ่ / สาขา',
          'ที่อยู่ตามเอกสาร',
          'ผู้ติดต่อ / โทรศัพท์ / Email',
          'เงื่อนไขการชำระเงิน',
          'ข้อมูลบัญชีธนาคาร',
          ...(kind.subtype === 'foreign' ? ['SWIFT / IBAN'] : []),
        ];
  const docs = vendorDocumentsFor(kind, data.vatRegistered, data.limitedCompany).map(d => ({
    key: `doc:${d.name}`,
    label: `เอกสาร: ${vendorDocLabel(d.name)}`,
    ...((!d.required || data.action !== 'create') && !data.documents.includes(d.name) ? { fixed: 'na' as const } : {}),
  }));
  // Change / suspend / reactivate may leave data out: what the requester left blank is not checked
  const valueOf: Record<string, string> = {
    'ชื่อภาษาไทย / อังกฤษ': data.nameTh + data.nameEn,
    'เลขประจำตัวผู้เสียภาษี': data.taxId,
    'สำนักงานใหญ่ / สาขา': data.branch,
    'ที่อยู่ตามเอกสาร': data.address,
    'ที่อยู่ตามบัตรประชาชน': data.address,
    'ผู้ติดต่อ / โทรศัพท์ / Email': data.contact,
    'ชื่อผู้ติดต่อ / โทรศัพท์': data.contact,
    'เงื่อนไขการชำระเงิน': data.paymentTerm,
    'ข้อมูลบัญชีธนาคาร': data.bankName + data.bankAccountName + data.bankAccountNo,
    'SWIFT / IBAN': (data.swiftCode ?? '') + (data.iban ?? ''),
  };
  const blank = (label: string) => data.action !== 'create' && label in valueOf && !valueOf[label].trim();
  return [
    { key: 'request', label: vendorNeedsPurpose(data.action) ? 'ข้อมูลคำขอ (ประเภท / เหตุผล)' : 'ข้อมูลคำขอ (ประเภท)' },
    ...fields.map(label => ({ key: label, label, ...(blank(label) ? { fixed: 'na' as const } : {}) })),
    ...docs,
  ];
};

export const headResultLabel = (r?: VendorHeadResult) =>
  r === 'complete' ? 'ครบ' : r === 'incomplete' ? 'ไม่ครบ' : r === 'na' ? 'ไม่เกี่ยวข้อง' : '';

/** A Thai ID card number: 13 digits (dashes and spaces allowed) whose last digit checks the others. */
export const validThaiId = (id: string): boolean => {
  const d = id.replace(/[-\s]/g, '');
  if (!/^\d{13}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(d[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(d[12]);
};

/** What the requester types: everything of sections 01–04 except who they are, the date and later sections. */
export type VendorRequestFields = Omit<
  VendorMasterData,
  'docNo' | 'date' | 'department' | 'requestedBy' | 'headCheck' | 'review' | 'maker' | 'checker' | 'compliance'
>;

/** Section 04's last slot, for any document not in the type's list. */
export const VENDOR_OTHER_SLOT = 'อื่น ๆ';

/** A returned request as the form shows it again: what the requester typed, not what others recorded. */
export const vendorFieldsForEdit = (data: VendorMasterData): VendorRequestFields => {
  const { docNo, date, department, requestedBy, headCheck, review, maker, checker, compliance, ...typed } = data;
  const kind = vendorKind(data);
  return { ...typed, vendorType: kind.type, vendorSubtype: kind.subtype };
};

/** Section 04 to read: each document with its files, then a file whose document is not in the list. */
export const vendorDocumentRows = <F extends { label?: string }>(
  { documents, otherDocument }: Pick<VendorMasterData, 'documents' | 'otherDocument'>,
  files: F[]
): { name: string; files: F[] }[] => {
  const names = [...documents, ...(otherDocument ? [`${VENDOR_OTHER_SLOT} (${otherDocument})`] : [])];
  const nameOf = (f: F) => f.label || VENDOR_OTHER_SLOT;
  return [...new Set([...names, ...files.map(nameOf)])].map(name => ({
    name: vendorDocLabel(name),
    files: files.filter(f => nameOf(f) === name),
  }));
};

/** Its files, each back in its slot of section 04; one whose slot no longer exists goes to อื่น ๆ. */
export const vendorFilesForEdit = <F extends { label?: string }>(files: F[], slots: string[]): F[] =>
  files.map(f => ({ ...f, label: f.label && slots.includes(f.label) ? f.label : VENDOR_OTHER_SLOT }));

/**
 * The request after the requester fixed it. The number, the date and Compliance's answer (checked once)
 * stay. The head's and Accounting's ticks, evidence and Vendor Code go: they were for the old data, and
 * must not pass e.g. a changed bank account with one click.
 */
export const vendorResubmitted = (before: VendorMasterData, fields: VendorRequestFields): VendorMasterData => {
  const { headCheck: _ticks, review: _review, ...kept } = before;
  return { ...kept, ...fields };
};

/**
 * Why the request cannot be sent yet ('' when it can). `attached`: the section 04 slots that have a
 * file. Documents are required only for a new vendor.
 */
export const vendorRequestError = (fields: VendorRequestFields, attached: string[]): string => {
  const t = (value?: string) => (value ?? '').trim();
  const kind = vendorKind(fields);
  const isChange = fields.action === 'change';
  if (fields.action !== 'create' && !t(fields.oldVendorCode)) return 'กรุณากรอก "Vendor Code เดิม"';
  if (isChange && !t(fields.changeDetail)) return 'กรุณาระบุข้อมูลเดิมและข้อมูลใหม่ที่ต้องการเปลี่ยน';
  if (fields.action === 'create' && !fields.purchaseCategory) return 'กรุณาเลือกประเภทของคำขอ';
  if (vendorNeedsPurpose(fields.action) && !t(fields.purpose)) return 'กรุณากรอก "วัตถุประสงค์ / เหตุผลที่ขอ"';
  if (!kind.subtype || !VENDOR_SUBTYPES.some(s => s.value === kind.subtype && s.type === kind.type))
    return 'กรุณาเลือกประเภทผู้ขาย';
  if (kind.type === 'individual') {
    if (!t(fields.nameTh)) return 'กรุณากรอกชื่อ-นามสกุล';
    if (!validThaiId(fields.taxId)) return 'เลขบัตรประชาชนไม่ถูกต้อง';
  } else {
    if (!t(fields.nameTh) && !t(fields.nameEn)) return 'กรุณากรอกชื่อผู้ขาย (ภาษาไทยหรือภาษาอังกฤษ)';
    if (englishOnly(fields.nameEn) !== fields.nameEn) return 'ชื่อภาษาอังกฤษต้องเป็นตัวอักษรภาษาอังกฤษเท่านั้น';
    if (kind.subtype !== 'foreign' && !/^\d{13}$/.test(fields.taxId.replace(/[-\s]/g, '')))
      return 'เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก';
  }
  if (fields.action === 'create' && (!t(fields.bankName) || !t(fields.bankAccountName) || !t(fields.bankAccountNo)))
    return 'ผู้ขายรายใหม่ต้องกรอกข้อมูลบัญชีธนาคารให้ครบ';
  if (kind.subtype === 'foreign') {
    const swift = t(fields.swiftCode).replace(/\s/g, '').toUpperCase();
    if (fields.action === 'create' && !swift) return 'ผู้ขายต่างประเทศต้องกรอก SWIFT / BIC Code';
    if (swift && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(swift))
      return 'SWIFT / BIC Code ต้องเป็นตัวอักษรและตัวเลข 8 หรือ 11 ตัว';
  }
  if (fields.action === 'create') {
    const missing = vendorDocumentsFor(kind, fields.vatRegistered, fields.limitedCompany).find(
      d => d.required && !attached.includes(d.name)
    );
    if (missing) return `กรุณาแนบ "${vendorDocLabel(missing.name)}"`;
  }
  return '';
};
/** Section 05: what Accounting ticked until 2026-12-30, in the order printed on the form. */
export const VENDOR_CHECKS: { key: string; label: string }[] = [
  { key: 'duplicate', label: 'ตรวจสอบ Vendor ซ้ำ (ชื่อ / Tax ID / สาขา / บัญชีธนาคาร)' },
  { key: 'documents', label: 'ตรวจสอบความครบถ้วนของเอกสารและข้อมูลภาษี' },
  { key: 'bankName', label: 'ตรวจสอบชื่อบัญชีธนาคารกับหลักฐาน' },
  { key: 'bankConfirm', label: 'ยืนยันบัญชีธนาคารผ่านช่องทางที่เชื่อถือได้ (โดยเฉพาะกรณีเปลี่ยนแปลง)' },
  { key: 'authority', label: 'ตรวจสอบสิทธิและการอนุมัติคำขอ' },
];
export const VENDOR_CHECK_RESULTS: { value: VendorCheckResult; label: string }[] = [
  { value: 'pass', label: 'ผ่าน' },
  { value: 'fail', label: 'ไม่ผ่าน' },
  { value: 'na', label: 'ไม่เกี่ยวข้อง' },
];
/** The vendor's status once the request is approved; '' for a change, which leaves it as it is. */
export const vendorStatusAfter = (action: VendorAction): string =>
  action === 'suspend' ? 'Suspended' : action === 'change' ? '' : 'Active';
/** Section 06, in the order printed on the form. `old`: no longer asked, shown where a request has it. */
export const VENDOR_SETUP_FIELDS: { key: keyof VendorSetup; label: string; type?: 'date'; old?: true }[] = [
  { key: 'vendorCode', label: 'Vendor Code' },
  { key: 'vendorGroup', label: 'Vendor Group', old: true },
  { key: 'glCode', label: 'Accounting Code / GL (ถ้ามี)', old: true },
  { key: 'analysisCode', label: 'Analysis Code (ถ้ามี)', old: true },
  { key: 'vatCode', label: 'VAT Code / Tax Status', old: true },
  { key: 'whtCode', label: 'WHT Code / Tax Type', old: true },
  { key: 'paymentTerm', label: 'Payment Term', old: true },
  { key: 'status', label: 'สถานะ Vendor' },
  { key: 'effectiveDate', label: 'Effective Date', type: 'date', old: true },
];
export const VENDOR_FOOTNOTE =
  'หมายเหตุ: ผู้บันทึกไม่ควรเป็นผู้อนุมัติหรือตรวจสอบรายการของตนเอง และให้จัดเก็บคำขอพร้อมหลักฐานในพื้นที่ที่จำกัดสิทธิการเข้าถึง';

export const actionLabel = (action: VendorAction) => VENDOR_ACTIONS.find(a => a.value === action)?.label ?? action;
export const checkResultLabel = (result?: VendorCheckResult) =>
  VENDOR_CHECK_RESULTS.find(r => r.value === result)?.label ?? '';

export const VENDOR_FORM: MenuItemPermission = {
  id: VENDOR_FORM_ID,
  menuCode: 'ACC-VENDOR',
  menuName: VENDOR_FORM_NAME,
  category: 'Accounting & Tax',
  ownerDepartmentId: VENDOR_DEPARTMENT,
  description:
    'ขอสร้างใหม่ เปลี่ยนแปลง ระงับ หรือเปิดใช้งานผู้ขายอีกครั้ง: ฝ่ายต้นเรื่องกรอกข้อมูล ฝ่ายบัญชีตรวจสอบ อนุมัติ และบันทึกใน SunSystems',
  template: 'vendor_master',
  docPrefix: VENDOR_DOC_PREFIX,
  workflowId: VENDOR_WORKFLOW_ID,
  allowedDepartments: Object.fromEntries(CORPORATE_DEPARTMENTS.map(d => [d.id, true])) as Record<
    DepartmentId,
    boolean
  >,
};

/**
 * The agreed flow (2026-12-25): requester → head (Report to) → Compliance (checks each vendor once)
 * → accounting staff (SunSystems, Vendor Code) → head of accounting. After any send-back the fixed
 * request starts again at the head and skips a Compliance that already passed (stepFlow.ts).
 */
export const VENDOR_WORKFLOW: WorkflowDefinition = (() => {
  const base = { sendEmailNotification: true, slaHours: 24 };
  const id = VENDOR_WORKFLOW_ID;
  return {
    id,
    formId: VENDOR_FORM_ID,
    formTitle: VENDOR_FORM_NAME,
    departmentId: VENDOR_DEPARTMENT,
    description: 'ผู้ขอ → หัวหน้าแผนก → Compliance → เจ้าหน้าที่บัญชี → หัวหน้าบัญชี',
    itilCategory: 'service_request',
    resubmitFromFirstApprover: true,
    steps: [
      { ...base, id: `${id}-requester`, stepIndex: 0, title: 'ผู้ขอ', roleName: 'ผู้ขอ', approverType: 'requester', slaHours: 0 },
      {
        ...base,
        id: `${id}-head`,
        stepIndex: 1,
        title: 'หัวหน้าแผนก',
        roleName: 'หัวหน้าแผนก',
        approverType: 'reports_to',
        task: 'vendor_head_check',
      },
      {
        ...base,
        id: `${id}-compliance`,
        stepIndex: 2,
        title: 'Compliance / ตรวจความเกี่ยวข้อง',
        roleName: 'Compliance',
        approverType: 'department',
        approverDepartmentId: VENDOR_COMPLIANCE_DEPARTMENT,
        task: 'vendor_compliance',
        checkOnce: true,
      },
      {
        ...base,
        id: `${id}-review`,
        stepIndex: 3,
        title: 'เจ้าหน้าที่บัญชี / Checked by & Maker',
        roleName: 'เจ้าหน้าที่บัญชี',
        approverType: 'department',
        approverDepartmentId: VENDOR_DEPARTMENT,
        task: 'vendor_review',
      },
      {
        ...base,
        id: `${id}-approve`,
        stepIndex: 4,
        title: 'หัวหน้าบัญชี / Approved by',
        roleName: 'หัวหน้าบัญชี',
        approverType: 'employee',
        approverEmployeeId: VENDOR_ACCOUNTING_HEAD_ID,
        task: 'vendor_approve',
      },
    ],
  };
})();

/** The signatures of the form, found by task whatever order the flow is in. */
export const vendorSigners = (steps: ApprovalAuditEntry[]) => ({
  requester: steps[0],
  // Requests made before the head check have an untasked head step
  head: steps.find(step => step.task === 'vendor_head_check') ?? steps.find((step, idx) => idx > 0 && !step.task),
  compliance: steps.find(step => step.task === 'vendor_compliance'),
  checkedBy: steps.find(step => step.task === 'vendor_review'),
  approvedBy: steps.find(step => step.task === 'vendor_approve'),
  maker: steps.find(step => step.task === 'vendor_maker'),
  checker: steps.find(step => step.task === 'vendor_checker'),
});

/**
 * Segregation of duties (the form's footnote): who may not act on a step because they already
 * signed another one. Returns the name of the conflicting role, or '' when the person may act.
 */
export const vendorDutyConflict = (task: StepTask | undefined, steps: ApprovalAuditEntry[], email: string): string => {
  const signers = vendorSigners(steps);
  const me = email.trim().toLowerCase();
  const signedBy = (step?: ApprovalAuditEntry) => step?.status === 'approved' && step.approverEmail.toLowerCase() === me;
  // The head of accounting is named on step 4, so they may not also key in what they will approve
  if (task === 'vendor_review' && signers.approvedBy?.status !== 'approved' && signers.approvedBy?.approverEmail.toLowerCase() === me)
    return 'หัวหน้าบัญชี (Approved by)';
  if (task === 'vendor_approve' && signedBy(signers.checkedBy)) return 'ผู้ตรวจสอบบัญชี (Checked by)';
  if (task === 'vendor_maker') {
    if (signedBy(signers.checkedBy)) return 'ผู้ตรวจสอบบัญชี (Checked by)';
    if (signedBy(signers.approvedBy)) return 'ผู้อนุมัติ (Approved by)';
  }
  if (task === 'vendor_checker' && signedBy(signers.maker)) return 'ผู้บันทึก (Maker)';
  return '';
};

/** The Vendor Code to show: the Maker's, else the one Accounting set in section 06. */
export const vendorCodeOf = (data: VendorMasterData) => data.maker?.vendorCode || data.review?.setup.vendorCode || '';

/** Slide 16: on a Vendor request the requester may not decide any later step (an admin sign-in included). */
export const vendorSelfApproval = (
  request: Pick<DocumentRequest, 'vendorMaster' | 'requestorEmail' | 'currentStepIndex'>,
  email: string
): boolean =>
  !!request.vendorMaster &&
  request.currentStepIndex > 0 &&
  email.trim().toLowerCase() === request.requestorEmail.trim().toLowerCase();

/** The requester sees the Vendor Code only once the head of accounting has approved; others always. */
export const vendorCodeVisible = (
  request: Pick<DocumentRequest, 'status' | 'requestorEmail'>,
  viewerEmail: string
): boolean => request.status === 'approved' || viewerEmail.trim().toLowerCase() !== request.requestorEmail.trim().toLowerCase();

/** Slide 12: how a vendor may be related to the company (any number; the last needs text). */
export const VENDOR_COMPLIANCE_NATURES = [
  'มีผู้ถือหุ้นร่วมกัน',
  'ผู้ถือหุ้น',
  'บริษัทใหญ่ลำดับสูงสุด',
  'บริษัทใหญ่',
  'มีบริษัทใหญ่ร่วมกัน',
  'การร่วมค้าของบริษัทในกลุ่มเดียวกัน',
  'การร่วมค้าของบริษัทใหญ่',
  'มีบริษัทใหญ่ลำดับสูงสุดร่วมกัน',
  'บริษัทร่วมของบริษัทใหญ่ลำดับสูงสุด',
  'การร่วมค้าของบริษัทใหญ่ลำดับสูงสุด',
  'บริษัทในเครือของบริษัทใหญ่ลำดับสูงสุด',
  'อื่น ๆ',
];
const OTHER_NATURE = 'อื่น ๆ';

/** Why Compliance may not pass the request yet ('' when it may). */
export const vendorComplianceError = (c?: VendorMasterData['compliance']): string => {
  if (!c) return 'กรุณาเลือกว่าเกี่ยวข้องกับบริษัทหรือไม่';
  if (!c.related) return '';
  if (!c.natures?.length) return 'กรุณาเลือกลักษณะความเกี่ยวข้องอย่างน้อย 1 ข้อ';
  if (c.natures.includes(OTHER_NATURE) && !(c.otherNature ?? '').trim()) return 'กรุณาระบุลักษณะ "อื่น ๆ"';
  if (!(c.persons ?? '').trim()) return 'กรุณาระบุชื่อ-นามสกุลบุคคลที่เกี่ยวข้อง';
  return '';
};

/** Compliance's answer as one line. */
export const complianceLabel = (c?: VendorMasterData['compliance']): string => {
  if (!c) return '';
  if (!c.related) return 'ไม่เกี่ยวข้องกับบริษัท';
  const natures = (c.natures ?? []).map(n => (n === OTHER_NATURE && c.otherNature ? `${n}: ${c.otherNature}` : n));
  const how = natures.length ? natures.join(', ') : c.detail;
  return `เกี่ยวข้องกับบริษัท: ${how}${c.persons ? ` · บุคคลที่เกี่ยวข้อง: ${c.persons}` : ''}`;
};

/** Short title for lists: what is asked, and the vendor's name. */
/** What may stand in the English name: Latin letters, digits and symbols. Thai and other scripts are dropped. */
export const englishOnly = (value: string): string => value.replace(/\p{Script=Thai}|(?!\p{Script=Latin})\p{L}/gu, '');
export const vendorTitle = (data: Pick<VendorMasterData, 'action' | 'nameTh' | 'nameEn'>): string =>
  `${actionLabel(data.action)}ผู้ขาย: ${data.nameTh || data.nameEn}`;

/**
 * Everything recorded so far as the label/value list kept with the request (search, email).
 * `withCode` false leaves out the Vendor Code (the requester must not see it before approval).
 */
export const vendorAnswers = (data: VendorMasterData, withCode = true): { label: string; value: string }[] =>
  [
    { label: 'ประเภทคำขอ', value: actionLabel(data.action) },
    { label: 'ประเภท', value: purchaseCategoryLabel(data.purchaseCategory) },
    { label: 'ฝ่ายงาน', value: data.department },
    { label: 'Vendor Code เดิม', value: data.oldVendorCode },
    { label: 'วันที่ต้องการใช้งาน', value: data.neededBy },
    { label: 'วัตถุประสงค์ / เหตุผล', value: data.purpose },
    { label: 'ประเภทสินค้า / บริการ', value: data.goodsServices },
    { label: 'ข้อมูลเดิมและข้อมูลใหม่', value: data.changeDetail },
    { label: 'ประเภทผู้ขาย', value: vendorKindLabel(data) },
    { label: 'VAT', value: vendorKind(data).type === 'individual' ? '' : data.vatRegistered ? 'จดทะเบียน' : 'ไม่จดทะเบียน' },
    { label: 'ชื่อภาษาไทย', value: data.nameTh },
    { label: 'ชื่อภาษาอังกฤษ', value: data.nameEn },
    { label: 'เลขประจำตัวผู้เสียภาษี', value: data.taxId },
    { label: 'สำนักงานใหญ่ / สาขา', value: data.branch },
    { label: 'Payment Term', value: data.paymentTerm },
    { label: 'Compliance', value: complianceLabel(data.compliance) },
    { label: 'Vendor Code', value: withCode ? vendorCodeOf(data) : '' },
  ].filter(a => a.value);

/** The same content as plain text, for lists, search and email previews. */
export const vendorDetails = (data: VendorMasterData, withCode = true): string =>
  vendorAnswers(data, withCode)
    .map(a => `${a.label}: ${a.value}`)
    .join('\n');

/** "2026-12-21" as "21/12/2569"; anything else is returned as it is. */
export const thaiIsoDate = (value?: string): string => {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${Number(match[1]) + 543}` : (value ?? '');
};

/** Last 4 digits only, for places that should not show a whole bank account number. */
export const maskAccount = (account: string): string => {
  const digits = account.replace(/\D/g, '');
  return digits.length > 4 ? `xxx-x-x${digits.slice(-4)}` : account;
};
