import type { Email, Address } from 'postal-mime';
import type {
  ActionEmailNotification,
  DocumentRequest,
  MenuItemPermission,
  UserPersona,
  WorkflowDefinition,
} from '../../src/types';
import { nextRequestCodeFor } from '../../src/utils/forms';
import { categoryFromSubject, categoryLabel } from '../../src/utils/emailTickets';

// Email-to-ticket: an email that reaches the ticket address (employees redirect work email there
// with an Outlook rule) becomes a ticket in the E-Service, or a new message on the ticket of the
// same thread. The pieces here do no I/O, so they can be checked on their own.

/** How much of one email's text is kept on the ticket. */
const MAX_BODY_CHARS = 6000;
const HOUR = 3_600_000;

/** Now in Thailand (UTC+7) as a Date whose UTC fields read as Bangkok time. */
export const bangkokNow = (now = new Date()) => new Date(now.getTime() + 7 * HOUR);

/** dd.mm.yyyy hh:mm, the way the app stamps requests, in Bangkok time. */
export const stampOf = (bkk: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(bkk.getUTCDate())}.${p(bkk.getUTCMonth() + 1)}.${bkk.getUTCFullYear()} ${p(bkk.getUTCHours())}:${p(bkk.getUTCMinutes())}`;
};

const mailboxes = (list: Address[] | Address | undefined): { name: string; address: string }[] =>
  (Array.isArray(list) ? list : list ? [list] : []).flatMap(a =>
    a.group ? a.group : a.address ? [{ name: a.name, address: a.address }] : []
  );

const lower = (s: string) => s.trim().toLowerCase();

/** "<abc@x>" ids from a References / In-Reply-To header. */
export const messageIdsIn = (header: string | undefined): string[] =>
  (header ?? '').match(/<[^<>\s]+>/g)?.map(lower) ?? [];

/** Plain text of the email: its text part, else its HTML without tags; cut to MAX_BODY_CHARS. */
export const bodyText = (email: Pick<Email, 'text' | 'html'>): string => {
  const text =
    email.text?.trim() ||
    (email.html ?? '')
      .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  return text.length > MAX_BODY_CHARS ? `${text.slice(0, MAX_BODY_CHARS)}\n… (ตัดเหลือ ${MAX_BODY_CHARS} ตัวอักษร)` : text;
};

const sizeText = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const byteLength = (content: ArrayBuffer | Uint8Array | string) =>
  typeof content === 'string' ? content.length : content.byteLength;

export interface EmailPlan {
  messageId: string;
  /** Ids this email answers (In-Reply-To and References), to find the ticket of its thread. */
  threadIds: string[];
  subject: string;
  category: string;
  fromEmail: string;
  fromName: string;
  to: string[];
  /** The employee the ticket is for; undefined when no employee could be found (admins assign it). */
  assignee?: Pick<UserPersona, 'id' | 'name' | 'email' | 'position' | 'departmentId' | 'departmentName'>;
  body: string;
  attachments: { name: string; size: string; type: string }[];
}

/**
 * Works out who the ticket is for. In order: an employee the email was sent To, then Cc, then
 * whoever redirected it (the envelope sender), then the visible sender when an employee
 * forwarded it by hand.
 */
export const planEmail = (
  email: Email,
  envelopeFrom: string,
  employees: Pick<UserPersona, 'id' | 'name' | 'email' | 'position' | 'departmentId' | 'departmentName' | 'disabled'>[],
  fallbackMessageId: string
): EmailPlan => {
  const active = employees.filter(e => e.email && !e.disabled);
  const byEmail = new Map(active.map(e => [lower(e.email), e]));
  const from = mailboxes(email.from)[0] ?? { name: '', address: envelopeFrom };
  const to = mailboxes(email.to);
  const cc = mailboxes(email.cc);
  const candidates = [...to.map(m => m.address), ...cc.map(m => m.address), envelopeFrom, from.address];
  const assignee = candidates.map(a => byEmail.get(lower(a ?? ''))).find(Boolean);
  const subject = (email.subject ?? '').trim() || '(ไม่มีหัวเรื่อง)';

  return {
    messageId: lower(email.messageId || fallbackMessageId),
    threadIds: [...new Set([...messageIdsIn(email.inReplyTo), ...messageIdsIn(email.references)])],
    subject,
    category: categoryFromSubject(subject),
    fromEmail: lower(from.address),
    fromName: from.name?.trim() ?? '',
    to: to.map(m => lower(m.address)),
    assignee,
    body: bodyText(email),
    attachments: email.attachments
      .filter(a => a.disposition !== 'inline' && a.filename)
      .map(a => ({ name: a.filename!, size: sizeText(byteLength(a.content)), type: a.mimeType })),
  };
};

/** The Ticket Request form, whose numbers (TICKET-<year>-00001) and forwarding email tickets share. */
export const findTicketForm = (forms: MenuItemPermission[]) =>
  forms.find(f => !f.template && (f.docPrefix ?? '').toLowerCase() === 'ticket');

const UNASSIGNED = 'ยังไม่มีผู้รับผิดชอบ';

/** A new ticket for the email, and the in-app notification for the person it is assigned to. */
export const buildTicket = (
  plan: EmailPlan,
  form: MenuItemPermission | undefined,
  workflow: WorkflowDefinition | undefined,
  existingCodes: string[],
  now = new Date()
): { request: DocumentRequest; notification?: ActionEmailNotification } => {
  const bkk = bangkokNow(now);
  const stamp = stampOf(bkk);
  const code = nextRequestCodeFor(form ?? { docPrefix: 'TICKET' }, existingCodes, bkk);
  const sender = plan.fromName ? `${plan.fromName} <${plan.fromEmail}>` : plan.fromEmail;
  const a = plan.assignee;
  const id = `req-${now.getTime()}`;

  const request: DocumentRequest = {
    id,
    code,
    title: plan.subject,
    category: `อีเมล · ${categoryLabel(plan.category)}`,
    departmentId: a?.departmentId ?? 'it',
    itilCategory: 'service_request',
    requestorId: `email:${plan.fromEmail}`,
    requestorName: plan.fromName || plan.fromEmail,
    requestorEmail: plan.fromEmail,
    requestorDepartment: 'อีเมล',
    createdAt: stamp,
    updatedAt: stamp,
    status: 'in_review',
    urgency: plan.category === 'claim' ? 'high' : 'medium',
    details: `จาก: ${sender}\nวันที่: ${stamp}\n\n${plan.body}`,
    attachments: plan.attachments,
    workflowId: workflow?.id ?? '',
    formId: form?.id,
    currentStepIndex: 1,
    steps: [
      {
        stepIndex: 0,
        stepTitle: 'รับอีเมล',
        approverName: plan.fromName || plan.fromEmail,
        approverRole: 'ผู้ส่งอีเมล',
        approverEmail: plan.fromEmail,
        status: 'approved',
        timestamp: stamp,
        comment: 'เปิด Ticket จากอีเมลอัตโนมัติ',
      },
      {
        stepIndex: 1,
        stepTitle: 'ผู้รับผิดชอบ',
        approverName: a?.name ?? UNASSIGNED,
        approverRole: a?.position ?? '',
        approverEmail: a?.email ?? '',
        status: 'pending',
      },
    ],
    email: {
      messageId: plan.messageId,
      fromEmail: plan.fromEmail,
      fromName: plan.fromName || undefined,
      to: plan.to,
      subject: plan.subject,
      receivedAt: stamp,
      category: plan.category,
      messageCount: 1,
      messageIds: [plan.messageId],
    },
  };

  const notification: ActionEmailNotification | undefined = a
    ? {
        id: `email-${now.getTime()}`,
        requestId: id,
        requestCode: code,
        requestTitle: plan.subject,
        recipientEmail: a.email,
        recipientName: a.name,
        senderName: `${plan.fromName || plan.fromEmail} (อีเมล)`,
        stepTitle: 'ผู้รับผิดชอบ',
        createdAt: stamp,
        read: false,
      }
    : undefined;

  return { request, notification };
};

/** What changes on an open ticket when another email of its thread arrives. */
export const appendToTicket = (
  ticket: DocumentRequest,
  plan: EmailPlan,
  now = new Date()
): Pick<DocumentRequest, 'details' | 'updatedAt' | 'attachments' | 'email'> => {
  const stamp = stampOf(bangkokNow(now));
  const sender = plan.fromName ? `${plan.fromName} <${plan.fromEmail}>` : plan.fromEmail;
  const email = ticket.email!;
  return {
    details: `${ticket.details}\n\n──── ข้อความใหม่ ────\nจาก: ${sender}\nวันที่: ${stamp}\n\n${plan.body}`,
    updatedAt: stamp,
    attachments: [...(ticket.attachments ?? []), ...plan.attachments],
    email: {
      ...email,
      messageCount: (email.messageCount ?? 1) + 1,
      messageIds: [...new Set([...(email.messageIds ?? [email.messageId]), plan.messageId])],
    },
  };
};

export const isOpenTicket = (r: DocumentRequest) => r.status === 'pending' || r.status === 'in_review';
