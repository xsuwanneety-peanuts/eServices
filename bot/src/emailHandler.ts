import PostalMime from 'postal-mime';
import type { DocumentRequest, MenuItemPermission, UserPersona, WorkflowDefinition } from '../../src/types';
import type { Env } from './env';
import { findByArrayValue, listDocs, setDocument, updateDocument } from './firestore';
import { appendToTicket, buildTicket, findTicketForm, isOpenTicket, planEmail } from './emailTicket';

/** What Cloudflare Email Routing hands the Worker (the parts used here). */
export interface IncomingEmail {
  /** Envelope sender: whoever passed the email on (the employee, when Outlook redirected it). */
  readonly from: string;
  readonly to: string;
  readonly headers: Headers;
  readonly raw: ReadableStream;
  readonly rawSize: number;
  setReject(reason: string): void;
}

/** Larger emails are refused: a ticket keeps text and file names, not the files. */
const MAX_EMAIL_BYTES = 20 * 1024 * 1024;

/** Out-of-office and other automatic replies would only add noise to a ticket. */
const isAutoReply = (headers: Headers) => {
  const auto = headers.get('auto-submitted');
  if (auto && auto.toLowerCase() !== 'no') return true;
  if (headers.get('x-autoreply')) return true;
  // Outlook's out-of-office subject, in English and Thai
  return /^\s*(automatic reply|auto reply|out of office|ตอบกลับอัตโนมัติ)\s*:/i.test(headers.get('subject') ?? '');
};

/**
 * Turns an email into a ticket, or into a new message on the open ticket of the same thread.
 * Returns what happened, for the log.
 */
export const handleIncomingEmail = async (message: IncomingEmail, env: Env, now = new Date()): Promise<string> => {
  if (message.rawSize > MAX_EMAIL_BYTES) {
    message.setReject('Message too large for the ticket system');
    return 'rejected: too large';
  }
  if (isAutoReply(message.headers)) return 'skipped: automatic reply';

  const email = await PostalMime.parse(await new Response(message.raw).arrayBuffer());
  const employees = await listDocs<UserPersona>(env, 'employees');
  const plan = planEmail(email, message.from, employees, `<${crypto.randomUUID()}@email-ticket>`);

  // The same email again (sent twice, or redirected by two people): nothing to do
  const seen = await findByArrayValue<DocumentRequest>(env, 'requests', 'email.messageIds', [plan.messageId]);
  if (seen.length) return `skipped: already on ${seen[0].code}`;

  // A reply in a thread that has an open ticket goes onto that ticket
  const thread = await findByArrayValue<DocumentRequest>(env, 'requests', 'email.messageIds', plan.threadIds);
  const open = thread.filter(isOpenTicket).sort((a, b) => b.id.localeCompare(a.id))[0];
  if (open) {
    await updateDocument(env, 'requests', open.id, appendToTicket(open, plan, now));
    return `appended to ${open.code}`;
  }

  const [forms, workflows, requests] = await Promise.all([
    listDocs<MenuItemPermission>(env, 'menuPermissions'),
    listDocs<WorkflowDefinition>(env, 'workflows'),
    listDocs<DocumentRequest>(env, 'requests'),
  ]);
  const form = findTicketForm(forms);
  const workflow = form && workflows.find(w => w.formId === form.id);
  const { request, notification } = buildTicket(plan, form, workflow, requests.map(r => r.code), now);
  // The app lists newest first by _order; a large negative number puts this one on top
  const order = -Math.floor(now.getTime() / 1000);
  await setDocument(env, 'requests', request.id, { ...request, _order: order });
  if (notification) await setDocument(env, 'notifications', notification.id, { ...notification, _order: order });
  return `created ${request.code} for ${plan.assignee?.email ?? 'nobody (admins assign it)'}`;
};
