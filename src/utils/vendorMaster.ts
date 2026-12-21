import {
  ApprovalAuditEntry,
  DepartmentId,
  MenuItemPermission,
  StepTask,
  VendorAction,
  VendorCheckResult,
  VendorMasterData,
  VendorSetup,
  VendorType,
  WorkflowDefinition,
} from '../types';
import { CORPORATE_DEPARTMENTS } from '../data/mockData';

// Vendor Master Request Form: Accounting's paper form for creating or changing a vendor,
// done in the system. Sections 01–04 are filled in by the requesting department, 05–07 by
// Accounting at its steps (checked, approved, keyed in by a maker, checked by a checker).
// Like the other built-in forms it is added to each project's data once.
export const VENDOR_FORM_ID = 'form-vendor-master';
export const VENDOR_WORKFLOW_ID = 'wf-vendor-master';
export const VENDOR_SEED_MARKER = 'seed-vendor-master-form';
export const VENDOR_FORM_NAME = 'Vendor Master Request Form (ขอสร้าง / เปลี่ยนแปลงข้อมูลผู้ขาย)';
export const VENDOR_DOC_PREFIX = 'VMR';
export const VENDOR_DEPARTMENT: DepartmentId = 'accounting_tax';

export const VENDOR_ACTIONS: { value: VendorAction; label: string }[] = [
  { value: 'create', label: 'สร้างใหม่' },
  { value: 'change', label: 'เปลี่ยนแปลง' },
  { value: 'suspend', label: 'ระงับ' },
  { value: 'reactivate', label: 'เปิดใช้งานอีกครั้ง' },
];
export const VENDOR_TYPES: { value: VendorType; label: string }[] = [
  { value: 'juristic', label: 'นิติบุคคล' },
  { value: 'individual', label: 'บุคคลธรรมดา' },
  { value: 'foreign', label: 'ต่างประเทศ' },
];
/** Section 04, in the order printed on the form ("อื่น ๆ" is a separate text box). */
export const VENDOR_DOCUMENTS = [
  'หนังสือรับรองนิติบุคคล',
  'ภ.พ.20 (ถ้าจด VAT)',
  'บัตรประชาชน (เมื่อจำเป็น)',
  'หลักฐานบัญชีธนาคาร',
  'ใบเสนอราคา / สัญญา',
];
/** Section 05: Accounting's checks, in the order printed on the form. */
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
/** Section 06, in the order printed on the form. */
export const VENDOR_SETUP_FIELDS: { key: keyof VendorSetup; label: string; type?: 'date' }[] = [
  { key: 'vendorCode', label: 'Vendor Code' },
  { key: 'vendorGroup', label: 'Vendor Group' },
  { key: 'glCode', label: 'Accounting Code / GL (ถ้ามี)' },
  { key: 'analysisCode', label: 'Analysis Code (ถ้ามี)' },
  { key: 'vatCode', label: 'VAT Code / Tax Status' },
  { key: 'whtCode', label: 'WHT Code / Tax Type' },
  { key: 'paymentTerm', label: 'Payment Term' },
  { key: 'status', label: 'สถานะ Vendor' },
  { key: 'effectiveDate', label: 'Effective Date', type: 'date' },
];
export const VENDOR_FOOTNOTE =
  'หมายเหตุ: ผู้บันทึกไม่ควรเป็นผู้อนุมัติหรือตรวจสอบรายการของตนเอง และให้จัดเก็บคำขอพร้อมหลักฐานในพื้นที่ที่จำกัดสิทธิการเข้าถึง';

export const actionLabel = (action: VendorAction) => VENDOR_ACTIONS.find(a => a.value === action)?.label ?? action;
export const vendorTypeLabel = (type: VendorType) => VENDOR_TYPES.find(t => t.value === type)?.label ?? type;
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
 * The paper form's sign-offs. The four Accounting steps are open to the whole department;
 * an admin may point any of them at one person in Flow อนุมัติ.
 */
export const VENDOR_WORKFLOW: WorkflowDefinition = (() => {
  const base = { sendEmailNotification: true, slaHours: 24 };
  const id = VENDOR_WORKFLOW_ID;
  const accounting = (suffix: string, stepIndex: number, title: string, roleName: string, task: StepTask) => ({
    ...base,
    id: `${id}-${suffix}`,
    stepIndex,
    title,
    roleName,
    approverType: 'department' as const,
    approverDepartmentId: VENDOR_DEPARTMENT,
    task,
  });
  return {
    id,
    formId: VENDOR_FORM_ID,
    formTitle: VENDOR_FORM_NAME,
    departmentId: VENDOR_DEPARTMENT,
    description:
      'ผู้ร้องขอ → หัวหน้าฝ่ายต้นเรื่อง → ผู้ตรวจสอบบัญชี → ผู้อนุมัติ → ผู้บันทึก (Maker) → ผู้ตรวจสอบหลังบันทึก (Checker)',
    itilCategory: 'service_request',
    steps: [
      { ...base, id: `${id}-requester`, stepIndex: 0, title: 'ผู้ร้องขอ', roleName: 'ผู้ร้องขอ', approverType: 'requester', slaHours: 0 },
      { ...base, id: `${id}-head`, stepIndex: 1, title: 'หัวหน้าฝ่ายต้นเรื่อง', roleName: 'ผู้อนุมัติ', approverType: 'reports_to' },
      accounting('review', 2, 'ผู้ตรวจสอบบัญชี / Checked by', 'ผู้ตรวจสอบ', 'vendor_review'),
      accounting('approve', 3, 'ผู้อนุมัติ / Approved by', 'ผู้อนุมัติ', 'vendor_approve'),
      accounting('maker', 4, 'ผู้บันทึก / Maker', 'ผู้บันทึก', 'vendor_maker'),
      accounting('checker', 5, 'ผู้ตรวจสอบหลังบันทึก / Checker', 'ผู้ตรวจสอบ', 'vendor_checker'),
    ],
  };
})();

/** The signatures of the form, found by task whatever order the flow is in. */
export const vendorSigners = (steps: ApprovalAuditEntry[]) => ({
  requester: steps[0],
  head: steps.find((step, idx) => idx > 0 && !step.task),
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

/** Short title for lists: what is asked, and the vendor's name. */
export const vendorTitle = (data: Pick<VendorMasterData, 'action' | 'nameTh' | 'nameEn'>): string =>
  `${actionLabel(data.action)}ผู้ขาย: ${data.nameTh || data.nameEn}`;

/** Everything recorded so far as the label/value list kept with the request (search, email). */
export const vendorAnswers = (data: VendorMasterData): { label: string; value: string }[] =>
  [
    { label: 'ประเภทคำขอ', value: actionLabel(data.action) },
    { label: 'ฝ่ายงาน', value: data.department },
    { label: 'Vendor Code เดิม', value: data.oldVendorCode },
    { label: 'วันที่ต้องการใช้งาน', value: data.neededBy },
    { label: 'วัตถุประสงค์ / เหตุผล', value: data.purpose },
    { label: 'ประเภทสินค้า / บริการ', value: data.goodsServices },
    { label: 'ข้อมูลเดิมและข้อมูลใหม่', value: data.changeDetail },
    { label: 'ประเภทผู้ขาย', value: vendorTypeLabel(data.vendorType) },
    { label: 'VAT', value: data.vatRegistered ? 'จดทะเบียน' : 'ไม่จดทะเบียน' },
    { label: 'ชื่อภาษาไทย', value: data.nameTh },
    { label: 'ชื่อภาษาอังกฤษ', value: data.nameEn },
    { label: 'เลขประจำตัวผู้เสียภาษี', value: data.taxId },
    { label: 'สำนักงานใหญ่ / สาขา', value: data.branch },
    { label: 'Payment Term', value: data.paymentTerm },
    { label: 'Vendor Code', value: vendorCodeOf(data) },
  ].filter(a => a.value);

/** The same content as plain text, for lists, search and email previews. */
export const vendorDetails = (data: VendorMasterData): string =>
  vendorAnswers(data)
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
