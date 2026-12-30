import { describe, expect, it } from 'vitest';
import type { ApprovalAuditEntry, VendorMasterData } from '../types';
import {
  VENDOR_SETUP_FIELDS,
  VENDOR_WORKFLOW,
  complianceLabel,
  vendorAnswers,
  vendorCodeVisible,
  vendorDetails,
  vendorDutyConflict,
  vendorSigners,
} from './vendorMaster';

const step = (task: ApprovalAuditEntry['task'], email: string, status: ApprovalAuditEntry['status'] = 'approved') =>
  ({ stepIndex: 0, stepTitle: '', approverName: email, approverRole: '', approverEmail: email, status, task }) as ApprovalAuditEntry;

describe('VENDOR_WORKFLOW', () => {
  it('runs requester, head, Compliance, accounting staff, head of accounting', () => {
    expect(VENDOR_WORKFLOW.steps.map(s => s.task)).toEqual([
      undefined,
      'vendor_head_check',
      'vendor_compliance',
      'vendor_review',
      'vendor_approve',
    ]);
    expect(VENDOR_WORKFLOW.steps.map(s => s.approverType)).toEqual([
      'requester',
      'reports_to',
      'department',
      'department',
      'employee',
    ]);
  });

  it('Compliance checks once, and a fixed request starts again at the head', () => {
    expect(VENDOR_WORKFLOW.steps[2].checkOnce).toBe(true);
    expect(VENDOR_WORKFLOW.steps[2].approverDepartmentId).toBe('compliance_legal');
    expect(VENDOR_WORKFLOW.steps[3].approverDepartmentId).toBe('accounting_tax');
    expect(VENDOR_WORKFLOW.resubmitFromFirstApprover).toBe(true);
  });

  it('the head of accounting is มนวรรธน์ จันทร์ชั่ง', () => {
    expect(VENDOR_WORKFLOW.steps[4].approverEmployeeId).toBe('emp-1797905214162');
  });
});

describe('vendorDutyConflict', () => {
  const steps = [step(undefined, 'req@x'), step(undefined, 'head@x'), step('vendor_compliance', 'comp@x'), step('vendor_review', 'staff@x'), step('vendor_approve', '', 'pending')];

  it('the staff who issued the code may not approve it', () => {
    expect(vendorDutyConflict('vendor_approve', steps, 'Staff@x')).not.toBe('');
  });

  it('someone else may approve', () => {
    expect(vendorDutyConflict('vendor_approve', steps, 'boss@x')).toBe('');
  });

  it('finds the Compliance signature', () => {
    expect(vendorSigners(steps).compliance?.approverEmail).toBe('comp@x');
  });
});

describe('vendorCodeVisible', () => {
  const request = { status: 'in_review' as const, requestorEmail: 'req@x' };

  it('is hidden from the requester until the request is approved', () => {
    expect(vendorCodeVisible(request, 'REQ@x')).toBe(false);
    expect(vendorCodeVisible({ ...request, status: 'approved' }, 'req@x')).toBe(true);
  });

  it('is shown to everyone else', () => {
    expect(vendorCodeVisible(request, 'boss@x')).toBe(true);
  });
});

describe('vendorAnswers and complianceLabel', () => {
  const data = {
    action: 'create',
    nameTh: 'บริษัท ก',
    paymentTerm: '30 วัน',
    review: { checks: {}, bankEvidence: '', remark: '', setup: { vendorCode: 'V0001' } },
  } as unknown as VendorMasterData;

  it('leaves the Vendor Code out when asked', () => {
    expect(vendorAnswers(data).some(a => a.label === 'Vendor Code')).toBe(true);
    expect(vendorAnswers(data, false).some(a => a.label === 'Vendor Code')).toBe(false);
    expect(vendorDetails(data)).toContain('V0001');
    expect(vendorDetails(data, false)).not.toContain('V0001');
  });

  it('says whether the vendor is related to the company', () => {
    expect(complianceLabel({ related: false, detail: '' })).toBe('ไม่เกี่ยวข้องกับบริษัท');
    expect(complianceLabel({ related: true, detail: 'ญาติกรรมการ' })).toBe('เกี่ยวข้องกับบริษัท: ญาติกรรมการ');
    expect(complianceLabel(undefined)).toBe('');
  });
});

describe('vendorDutyConflict for the accounting staff step', () => {
  const steps = [
    step(undefined, 'req@x'),
    step(undefined, 'head@x'),
    step('vendor_compliance', 'comp@x'),
    step('vendor_review', '', 'pending'),
    step('vendor_approve', 'boss@x', 'waiting'),
  ];

  it('the head of accounting may not do the staff step of a request they must approve', () => {
    expect(vendorDutyConflict('vendor_review', steps, 'Boss@x')).not.toBe('');
  });

  it('other accounting staff may', () => {
    expect(vendorDutyConflict('vendor_review', steps, 'staff@x')).toBe('');
  });
});

it('Accounting is asked for the Vendor Code only; an older GL code still has its label', () => {
  expect(VENDOR_SETUP_FIELDS.filter(f => !f.old).map(f => f.key)).toEqual(['vendorCode', 'status']);
  expect(VENDOR_SETUP_FIELDS.some(f => f.key === 'glCode')).toBe(true);
});
