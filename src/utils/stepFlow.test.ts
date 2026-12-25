import { describe, expect, it, vi } from 'vitest';
import type { ApprovalAuditEntry, ApprovalStepConfig } from '../types';
import {
  nextStepIndex,
  oneClickAllowed,
  resubmitStartIndex,
  stepsForResubmit,
  stepsForReturnToStep,
  stepsMatchFlow,
} from './stepFlow';

// A Vendor-like flow: 0 requester, 1 head, 2 Compliance (check once), 3 accounting staff, 4 head of accounting
const config: ApprovalStepConfig[] = [
  { id: 's0', stepIndex: 0, title: 'ผู้ขอ', roleName: 'ผู้ขอ', approverType: 'requester', sendEmailNotification: true },
  { id: 's1', stepIndex: 1, title: 'หัวหน้าแผนก', roleName: 'หัวหน้า', approverType: 'reports_to', sendEmailNotification: true },
  {
    id: 's2',
    stepIndex: 2,
    title: 'Compliance',
    roleName: 'Compliance',
    approverType: 'department',
    approverDepartmentId: 'compliance_legal',
    checkOnce: true,
    sendEmailNotification: true,
  },
  {
    id: 's3',
    stepIndex: 3,
    title: 'เจ้าหน้าที่บัญชี',
    roleName: 'เจ้าหน้าที่บัญชี',
    approverType: 'department',
    approverDepartmentId: 'accounting_tax',
    sendEmailNotification: true,
  },
  { id: 's4', stepIndex: 4, title: 'หัวหน้าบัญชี', roleName: 'หัวหน้าบัญชี', approverType: 'employee', sendEmailNotification: true },
];

const signed = (idx: number, email: string): ApprovalAuditEntry => ({
  stepIndex: idx,
  stepTitle: config[idx].title,
  approverName: email,
  approverRole: 'r',
  approverEmail: email,
  status: 'approved',
  timestamp: '25.12.2026 10:00',
  comment: 'ok',
  digitalSignatureHash: `HASH-${idx}`,
});

const waiting = (idx: number): ApprovalAuditEntry => ({
  stepIndex: idx,
  stepTitle: config[idx].title,
  approverName: 'ทีม',
  approverRole: 'r',
  approverEmail: '',
  status: 'waiting',
});

describe('nextStepIndex', () => {
  it('skips a check-once step that already has an approved signature', () => {
    const steps = [signed(0, 'req'), signed(1, 'head'), signed(2, 'comp'), waiting(3), waiting(4)];
    expect(nextStepIndex(steps, config, 1)).toBe(3);
  });

  it('does not skip a check-once step that was sent back', () => {
    const steps = [signed(0, 'req'), signed(1, 'head'), { ...waiting(2), status: 'rejected' as const }, waiting(3), waiting(4)];
    expect(nextStepIndex(steps, config, 1)).toBe(2);
  });

  it('returns the step count after the last step (the request is done)', () => {
    const steps = [signed(0, 'req'), signed(1, 'head'), signed(2, 'comp'), signed(3, 'staff'), waiting(4)];
    expect(nextStepIndex(steps, config, 4)).toBe(5);
  });

  it('goes to the next step when there is no workflow config', () => {
    const steps = [signed(0, 'req'), signed(1, 'head'), signed(2, 'comp'), waiting(3), waiting(4)];
    expect(nextStepIndex(steps, undefined, 1)).toBe(2);
  });
});

describe('resubmitStartIndex', () => {
  it('starts at the first approver when the workflow asks for it', () => {
    expect(resubmitStartIndex({ resubmitFromFirstApprover: true }, 4)).toBe(1);
  });

  it('starts at the step that sent it back otherwise', () => {
    expect(resubmitStartIndex(undefined, 3)).toBe(3);
    expect(resubmitStartIndex({}, 2)).toBe(2);
  });
});

describe('stepsForResubmit', () => {
  const fresh = (idx: number): Partial<ApprovalAuditEntry> => ({
    approverName: `fresh-${idx}`,
    approverEmail: idx === 1 ? 'head@x' : '',
  });

  it('sent back by the head of accounting: head again, Compliance kept, accounting re-opened', () => {
    const steps = [
      signed(0, 'req'),
      signed(1, 'head'),
      signed(2, 'comp'),
      signed(3, 'staff'),
      { ...signed(4, 'boss'), status: 'rejected' as const, comment: 'ตีกลับ: เลขบัญชีผิด' },
    ];
    const out = stepsForResubmit(steps, config, 1, 4, fresh);
    expect(out[0]).toEqual(steps[0]);
    expect(out[1].status).toBe('pending');
    expect(out[1].approverEmail).toBe('head@x');
    expect(out[1].timestamp).toBeUndefined();
    expect(out[1].digitalSignatureHash).toBeUndefined();
    expect(out[2]).toEqual(steps[2]);
    expect(out[3].status).toBe('waiting');
    expect(out[3].approverName).toBe('fresh-3');
    expect(out[3].approverEmail).toBe('');
    expect(out[3].timestamp).toBeUndefined();
    expect(out[3].comment).toBeUndefined();
    expect(out[4].status).toBe('waiting');
    expect(out[4].approverName).toBe('fresh-4');
    expect(out[4].comment).toBe('ตีกลับครั้งก่อน: เลขบัญชีผิด');
  });

  it('sent back by Compliance: Compliance is asked again', () => {
    const steps = [
      signed(0, 'req'),
      signed(1, 'head'),
      { ...signed(2, 'comp'), status: 'rejected' as const, comment: 'ตีกลับ: ไม่มีหนังสือรับรอง' },
      waiting(3),
      waiting(4),
    ];
    const out = stepsForResubmit(steps, config, 1, 2, fresh);
    expect(out[1].status).toBe('pending');
    expect(out[2].status).toBe('waiting');
    expect(out[2].comment).toBe('ตีกลับครั้งก่อน: ไม่มีหนังสือรับรอง');
    expect(out[3]).toEqual(steps[3]);
    expect(out[4]).toEqual(steps[4]);
  });

  it('a flow without the option goes back to the step that sent it, keeping its approver', () => {
    const fn = vi.fn(fresh);
    const steps = [
      signed(0, 'req'),
      signed(1, 'head'),
      signed(2, 'comp'),
      { ...signed(3, 'staff@x'), status: 'rejected' as const, comment: 'ตีกลับ: แก้ชื่อ' },
      waiting(4),
    ];
    const out = stepsForResubmit(steps, config, 3, 3, fn);
    expect(fn).not.toHaveBeenCalled();
    expect(out[3].status).toBe('pending');
    expect(out[3].approverEmail).toBe('staff@x');
    expect(out[3].timestamp).toBeUndefined();
    expect(out[3].digitalSignatureHash).toBeUndefined();
    expect(out[3].comment).toBe('ตีกลับครั้งก่อน: แก้ชื่อ');
    expect(out.slice(0, 3)).toEqual(steps.slice(0, 3));
  });
});

describe('stepsMatchFlow', () => {
  const steps = [signed(0, 'req'), signed(1, 'head'), { ...waiting(2), task: undefined }, waiting(3), waiting(4)];

  it('is true when the request has the same steps as the flow', () => {
    const tasked = config.map(c => ({ ...c, task: undefined }));
    expect(stepsMatchFlow(steps, tasked)).toBe(true);
  });

  it('is false for a request made on an older version of the flow', () => {
    const older = [...steps, waiting(4)];
    expect(stepsMatchFlow(older, config)).toBe(false);
    const otherTask = steps.map((s, i) => (i === 3 ? { ...s, task: 'vendor_maker' as const } : s));
    expect(stepsMatchFlow(otherTask, config)).toBe(false);
    expect(stepsMatchFlow(steps, undefined)).toBe(false);
  });
});

describe('oneClickAllowed', () => {
  it('a step where the approver records something cannot be approved from the email', () => {
    expect(oneClickAllowed({ ...waiting(4), task: 'vendor_approve' })).toBe(false);
    expect(oneClickAllowed(waiting(1))).toBe(true);
    expect(oneClickAllowed(undefined)).toBe(false);
  });
});

describe('stepsForReturnToStep', () => {
  it('the head of accounting sends it back to the maker who signed step 3', () => {
    const steps = [signed(0, 'req'), signed(1, 'head'), signed(2, 'comp'), { ...signed(3, 'staff@x'), approverDepartmentId: 'accounting_tax' as const }, { ...waiting(4), status: 'pending' as const, approverEmail: 'boss@x' }];
    const out = stepsForReturnToStep(steps, 4, 3, 'Vendor Code ผิด');
    expect(out.slice(0, 3)).toEqual(steps.slice(0, 3));
    expect(out[3].status).toBe('pending');
    expect(out[3].approverEmail).toBe('staff@x');
    expect(out[3].timestamp).toBeUndefined();
    expect(out[3].digitalSignatureHash).toBeUndefined();
    expect(out[3].comment).toBe('ส่งกลับผู้บันทึก: Vendor Code ผิด');
    // only that person now, not the whole team
    expect(out[3].approverDepartmentId).toBeUndefined();
    expect(out[4].status).toBe('waiting');
    expect(out[4].approverEmail).toBe('boss@x');
  });
});
