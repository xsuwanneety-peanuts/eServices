import { DepartmentId, DocumentRequest, MenuItemPermission, WorkflowDefinition } from '../types';
import { CORPORATE_DEPARTMENTS } from '../data/mockData';

// IT Incident Report: IT records an outage or fault (system down, slow, data not coming in).
// A built-in form filled in with the ordinary form screen; its PDF has its own layout
// (IncidentDocument) with the company logo. Numbers read INC-<year>-<5 digits>, e.g. INC-2026-00001.
export const INCIDENT_FORM_ID = 'form-it-incident';
export const INCIDENT_WORKFLOW_ID = 'wf-it-incident';
export const INCIDENT_SEED_MARKER = 'seed-incident-form';
export const INCIDENT_FORM_NAME = 'IT Incident Report';
export const INCIDENT_DOC_PREFIX = 'INC';

/** Field labels, also used to read the answers back for the printed report. */
export const INCIDENT_RECORDER_TITLE = 'ผู้บันทึกเหตุการณ์';

export const INCIDENT_FIELDS = {
  system: 'ระบบที่มีปัญหา',
  kind: 'ประเภทปัญหา',
  impactLevel: 'ระดับผลกระทบ',
  date: 'วันที่เกิดเหตุ',
  time: 'เวลาเกิดเหตุ',
  description: 'รายละเอียดเหตุการณ์',
  impact: 'ผลกระทบ',
  cause: 'สาเหตุ',
  fix: 'วิธีแก้ไข / สถานะ',
  files: 'ไฟล์แนบ (ภาพหน้าจอ, log)',
} as const;

/** Kinds of problem, ticked as many as apply (no commas: the answer keeps them comma-separated). */
export const INCIDENT_KINDS = [
  'ระบบล่ม / ใช้งานไม่ได้',
  'ระบบช้า / ค้าง',
  'ข้อมูลไม่เข้า / ไม่ครบ',
  'ข้อมูลผิด / ไม่ตรงกัน',
  'เข้าสู่ระบบไม่ได้ / สิทธิ์ใช้งาน',
  'เชื่อมต่อระบบภายนอกไม่ได้ (API / Interface)',
  'งานอัตโนมัติไม่ทำงาน (Batch / Job)',
  'เครือข่าย / อินเทอร์เน็ตขัดข้อง',
  'อีเมลรับ-ส่งไม่ได้',
  'พิมพ์เอกสาร / ออกรายงานไม่ได้',
  'อุปกรณ์ / ฮาร์ดแวร์เสีย',
  'ความปลอดภัย (ไวรัส / ฟิชชิ่ง / เข้าถึงโดยไม่ได้รับอนุญาต)',
  'อื่นๆ (ระบุในรายละเอียด)',
];
export const INCIDENT_LEVELS = ['สูง (กระทบทั้งบริษัท)', 'กลาง (กระทบบางหน่วยงาน)', 'ต่ำ (กระทบบางคน)'];

export const INCIDENT_FORM: MenuItemPermission = {
  id: INCIDENT_FORM_ID,
  menuCode: 'IT-INC',
  menuName: INCIDENT_FORM_NAME,
  category: 'แบบฟอร์มหน่วยงาน',
  ownerDepartmentId: 'it',
  description: 'บันทึกเหตุขัดข้องของระบบ เช่น ระบบล่ม ใช้งานไม่ได้ ข้อมูลไม่เข้า ผ่านผู้แก้ไข ผู้ตรวจสอบ และผู้อนุมัติที่ผู้บันทึกเลือก ดาวน์โหลดรายงานเป็น PDF ได้',
  workflowId: INCIDENT_WORKFLOW_ID,
  docPrefix: INCIDENT_DOC_PREFIX,
  fields: [
    { id: 'inc-system', label: INCIDENT_FIELDS.system, type: 'text', required: true },
    { id: 'inc-kind', label: INCIDENT_FIELDS.kind, type: 'checkbox', required: true, options: INCIDENT_KINDS },
    { id: 'inc-level', label: INCIDENT_FIELDS.impactLevel, type: 'select', required: true, options: INCIDENT_LEVELS },
    { id: 'inc-date', label: INCIDENT_FIELDS.date, type: 'date', required: true },
    { id: 'inc-time', label: INCIDENT_FIELDS.time, type: 'text', required: false },
    { id: 'inc-description', label: INCIDENT_FIELDS.description, type: 'textarea', required: true },
    { id: 'inc-impact', label: INCIDENT_FIELDS.impact, type: 'textarea', required: false },
    { id: 'inc-cause', label: INCIDENT_FIELDS.cause, type: 'textarea', required: false },
    { id: 'inc-fix', label: INCIDENT_FIELDS.fix, type: 'textarea', required: false },
    { id: 'inc-files', label: INCIDENT_FIELDS.files, type: 'file', required: false },
  ],
  // IT only
  allowedDepartments: Object.fromEntries(CORPORATE_DEPARTMENTS.map(d => [d.id, d.id === 'it'])) as Record<
    DepartmentId,
    boolean
  >,
};

export const INCIDENT_WORKFLOW: WorkflowDefinition = {
  id: INCIDENT_WORKFLOW_ID,
  formId: INCIDENT_FORM_ID,
  formTitle: INCIDENT_FORM_NAME,
  departmentId: 'it',
  description: 'Incident ไอที: ผู้บันทึกเหตุการณ์ → ผู้แก้ไข → ผู้ตรวจสอบ → ผู้อนุมัติ (ผู้บันทึกเลือกคนในแต่ละขั้นตอนกรอก)',
  itilCategory: 'incident',
  steps: [
    {
      id: `${INCIDENT_WORKFLOW_ID}-requester`,
      stepIndex: 0,
      title: INCIDENT_RECORDER_TITLE,
      roleName: INCIDENT_RECORDER_TITLE,
      approverType: 'requester',
      sendEmailNotification: true,
      slaHours: 0,
    },
    // Four fixed steps; the recorder picks the person for each when filling in the form
    {
      id: `${INCIDENT_WORKFLOW_ID}-fix`,
      stepIndex: 1,
      title: 'ผู้แก้ไข',
      roleName: 'ผู้แก้ไข',
      approverType: 'requester_picks',
      sendEmailNotification: true,
      slaHours: 24,
    },
    {
      id: `${INCIDENT_WORKFLOW_ID}-review`,
      stepIndex: 2,
      title: 'ผู้ตรวจสอบ',
      roleName: 'ผู้ตรวจสอบ',
      approverType: 'requester_picks',
      sendEmailNotification: true,
      slaHours: 24,
    },
    {
      id: `${INCIDENT_WORKFLOW_ID}-approve`,
      stepIndex: 3,
      title: 'ผู้อนุมัติ',
      roleName: 'ผู้อนุมัติ',
      approverType: 'requester_picks',
      sendEmailNotification: true,
      slaHours: 24,
    },
  ],
};

export const isIncidentRequest = (r: Pick<DocumentRequest, 'formId'>) => r.formId === INCIDENT_FORM_ID;

/** One answer of an incident request by its field label ('' when not filled in). */
export const incidentAnswer = (r: Pick<DocumentRequest, 'answers'>, label: string): string =>
  r.answers?.find(a => a.label === label)?.value ?? '';
