import type { ApprovalAuditEntry } from '../types';

// How a request moves through its steps is the server's (server-php/lib/request_flow.php).

/** A step where the approver records something (a panel of its own) cannot be approved from an email. */
export const oneClickAllowed = (step: ApprovalAuditEntry | undefined): boolean => !!step && !step.task;
