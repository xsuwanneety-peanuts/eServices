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

/** "FW:", "Fwd:", "ส่งต่อ:" and the like at the start of a subject. */
const FORWARD_PREFIX = /^\s*(fwd?|ส่งต่อ)\s*:\s*/i;

/** A subject without its forward prefixes ("FW: FW: x" → "x"). */
export const withoutForwardPrefix = (subject: string) => {
  let s = subject;
  while (FORWARD_PREFIX.test(s)) s = s.replace(FORWARD_PREFIX, '');
  return s.trim();
};

/**
 * The original sender written in the body of an email forwarded by hand, from the header block
 * Outlook (English or Thai) or Gmail puts above the forwarded text:
 *   From: Broker A <broker@partner.com>      จาก: Broker A <broker@partner.com>
 *   From: Broker A [mailto:broker@partner.com]
 *   From: broker@partner.com
 * The first such line with an address wins (later ones belong to older messages in the thread).
 */
export const forwardedSender = (body: string): { name: string; address: string } | undefined => {
  for (const line of body.split(/\r?\n/)) {
    const m = line.match(/^\s*[*>\s]*(?:from|จาก|ผู้ส่ง)\s*[:：]\s*\**\s*(.+)$/i);
    if (!m) continue;
    const value = m[1].trim();
    const address = value.match(/[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0];
    if (!address) continue;
    const name = value
      .slice(0, value.indexOf(address))
      .replace(/[<[(]\s*(mailto:)?\s*$/i, '')
      .replace(/^["'\s]+|["'\s]+$/g, '')
      .trim();
    return { name, address: lower(address) };
  }
  return undefined;
};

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
  /** Set when an employee forwarded the email by hand: their sign-in email. */
  forwardedBy?: string;
}

/**
 * Works out who sent the email and who the ticket is for.
 *
 * Forwarded by hand (subject "FW:" / "Fwd:" / "ส่งต่อ:", visible sender an employee, and an
 * original "From:" line in the body): the requester is that original sender, and the ticket is
 * for the employee who forwarded it.
 *
 * Otherwise the requester is the visible sender, and the ticket is for, in order: an employee the
 * email was sent To, then Cc, then whoever redirected it (the envelope sender), then the visible
 * sender.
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
  const body = bodyText(email);
  const rawSubject = (email.subject ?? '').trim();

  const forwarder = FORWARD_PREFIX.test(rawSubject) ? byEmail.get(lower(from.address ?? '')) : undefined;
  const original = forwarder ? forwardedSender(body) : undefined;
  if (forwarder && original && original.address !== lower(forwarder.email)) {
    const subject = withoutForwardPrefix(rawSubject) || '(ไม่มีหัวเรื่อง)';
    return {
      ...common(email, fallbackMessageId, body),
      subject,
      category: categoryFromSubject(subject),
      fromEmail: original.address,
      fromName: original.name,
      to: to.map(m => lower(m.address)),
      assignee: forwarder,
      forwardedBy: lower(forwarder.email),
    };
  }

  const candidates = [...to.map(m => m.address), ...cc.map(m => m.address), envelopeFrom, from.address];
  const assignee = candidates.map(a => byEmail.get(lower(a ?? ''))).find(Boolean);
  const subject = rawSubject || '(ไม่มีหัวเรื่อง)';

  return {
    ...common(email, fallbackMessageId, body),
    subject,
    category: categoryFromSubject(subject),
    fromEmail: lower(from.address),
    fromName: from.name?.trim() ?? '',
    to: to.map(m => lower(m.address)),
    assignee,
  };
};

/** The parts of a plan that do not depend on who sent the email. */
const common = (email: Email, fallbackMessageId: string, body: string) => ({
  messageId: lower(email.messageId || fallbackMessageId),
  threadIds: [...new Set([...messageIdsIn(email.inReplyTo), ...messageIdsIn(email.references)])],
  body,
  attachments: email.attachments
    .filter(a => a.disposition !== 'inline' && a.filename)
    .map(a => ({ name: a.filename!, size: sizeText(byteLength(a.content)), type: a.mimeType })),
});

/** The Ticket Request form, whose numbers (TICKET-<year>-00001) and forwarding email tickets share. */
export const findTicketForm = (forms: MenuItemPermission[]) =>
  forms.find(f => !f.template && (f.docPrefix ?? '').toLowerCase() === 'ticket');

const UNASSIGNED = 'ยังไม่มีผู้รับผิดชอบ';

/** "ส่งต่อโดย: …" under the sender on a ticket, when an employee forwarded the email by hand. */
const forwardLine = (plan: EmailPlan) =>
  plan.forwardedBy ? `ส่งต่อโดย: ${plan.assignee?.name ?? plan.forwardedBy} <${plan.forwardedBy}>\n` : '';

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
  // A short random tail: two emails can arrive in the same millisecond
  const unique = `${now.getTime()}-${crypto.randomUUID().slice(0, 6)}`;
  const id = `req-${unique}`;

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
    details: `จาก: ${sender}\n${forwardLine(plan)}วันที่: ${stamp}\n\n${plan.body}`,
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
      ...(plan.forwardedBy ? { forwardedBy: plan.forwardedBy } : {}),
    },
  };

  const notification: ActionEmailNotification | undefined = a
    ? {
        id: `email-${unique}`,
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
    details: `${ticket.details}\n\n──── ข้อความใหม่ ────\nจาก: ${sender}\n${forwardLine(plan)}วันที่: ${stamp}\n\n${plan.body}`,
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
