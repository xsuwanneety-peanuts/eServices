import type { ApprovalAuditEntry, ApprovalStepConfig, WorkflowDefinition } from '../types';

// How a request moves through its steps. Pure functions, so the rules can be tested apart from
// the screens. Two optional workflow settings change the plain "one step after another":
// - a step with checkOnce is skipped once it already has an approved signature (Compliance)
// - a workflow with resubmitFromFirstApprover starts a fixed request again at step 1

/** The step after `from` that still needs someone; `steps.length` when none is left (done). */
export const nextStepIndex = (
  steps: ApprovalAuditEntry[],
  config: ApprovalStepConfig[] | undefined,
  from: number
): number => {
  let next = from + 1;
  while (next < steps.length && config?.[next]?.checkOnce && steps[next].status === 'approved') next++;
  return next;
};

/** Where a request sent back at `returnedAt` starts again once the requester has fixed it. */
export const resubmitStartIndex = (
  workflow: Pick<WorkflowDefinition, 'resubmitFromFirstApprover'> | undefined,
  returnedAt: number
): number => (workflow?.resubmitFromFirstApprover ? Math.min(1, returnedAt) : returnedAt);

const previousReason = (step: ApprovalAuditEntry) =>
  `ตีกลับครั้งก่อน: ${(step.comment ?? '').replace(/^ตีกลับ: /, '')}`;

/** A step to be decided again: no signature, the approver as `fresh` gives it. */
const reopened = (
  step: ApprovalAuditEntry,
  status: ApprovalAuditEntry['status'],
  fields: Partial<ApprovalAuditEntry>
): ApprovalAuditEntry => ({
  ...step,
  ...fields,
  status,
  timestamp: undefined,
  digitalSignatureHash: undefined,
  comment: undefined,
});

/**
 * The steps of a request sent back at `returnedAt`, starting again at `start`. Step 0 and the steps
 * after `returnedAt` stay as they are. `fresh(idx)` gives the approver fields of step `idx` as at
 * submission (a department step goes back to the whole team, not to whoever signed it last).
 */
export const stepsForResubmit = (
  steps: ApprovalAuditEntry[],
  config: ApprovalStepConfig[] | undefined,
  start: number,
  returnedAt: number,
  fresh: (idx: number) => Partial<ApprovalAuditEntry>
): ApprovalAuditEntry[] =>
  steps.map((step, idx) => {
    if (idx < start || idx > returnedAt) return step;
    if (start === returnedAt) {
      // Back to the same approver, keeping the earlier reason visible
      return { ...step, status: 'pending', timestamp: undefined, digitalSignatureHash: undefined, comment: previousReason(step) };
    }
    if (idx === start) return reopened(step, 'pending', fresh(idx));
    if (idx === returnedAt) return { ...reopened(step, 'waiting', fresh(idx)), comment: previousReason(step) };
    if (config?.[idx]?.checkOnce && step.status === 'approved') return step;
    return reopened(step, 'waiting', fresh(idx));
  });

/**
 * True when a request has the same steps as its flow now (count and tasks). A request made on an
 * older version of the flow keeps the plain rules, so the two never get mixed up by index.
 */
export const stepsMatchFlow = (steps: ApprovalAuditEntry[], config: ApprovalStepConfig[] | undefined): boolean =>
  !!config && config.length === steps.length && steps.every((s, i) => i === 0 || s.task === config[i].task);

/** A step where the approver records something (a panel of its own) cannot be approved from an email. */
export const oneClickAllowed = (step: ApprovalAuditEntry | undefined): boolean => !!step && !step.task;

/**
 * Sent back from step `from` to an earlier step `to` (the head of accounting to the maker, slide 14):
 * `to` waits again on the same person, its signature cleared and the reason on it; the steps after it
 * up to `from` wait again.
 */
export const stepsForReturnToStep = (
  steps: ApprovalAuditEntry[],
  from: number,
  to: number,
  reason: string
): ApprovalAuditEntry[] =>
  steps.map((step, idx) => {
    if (idx === to) {
      // Back to the person who signed it, not to the whole team the step was open to
      const { approverDepartmentId: _team, ...same } = step;
      return { ...same, status: 'pending', timestamp: undefined, digitalSignatureHash: undefined, comment: `ส่งกลับผู้บันทึก: ${reason}` };
    }
    if (idx > to && idx <= from) return { ...step, status: 'waiting', timestamp: undefined, digitalSignatureHash: undefined };
    return step;
  });
