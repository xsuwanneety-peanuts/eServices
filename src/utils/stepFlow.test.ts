import { expect, it } from 'vitest';
import type { ApprovalAuditEntry } from '../types';
import { oneClickAllowed } from './stepFlow';

const step: ApprovalAuditEntry = {
  stepIndex: 1,
  stepTitle: 'หัวหน้าแผนก',
  approverName: 'ทีม',
  approverRole: 'r',
  approverEmail: '',
  status: 'pending',
};

it('a step where the approver records something cannot be approved from the email', () => {
  expect(oneClickAllowed({ ...step, task: 'vendor_approve' })).toBe(false);
  expect(oneClickAllowed(step)).toBe(true);
  expect(oneClickAllowed(undefined)).toBe(false);
});
