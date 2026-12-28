import type { DepartmentId, DocumentRequest, TeamTask, UserPersona, WorkStatus } from '../types';
import { EMAIL_TICKET_CATEGORIES, categoryFromSubject } from './emailTickets';

// The work board on each department's page (หน่วยงาน): every request that people in the department
// have to handle or approve, in four columns. The column is a label the team moves by hand
// (request.workStatus); it does not approve anything. Requests that are finished (approved,
// rejected or sent back) always sit in เสร็จสิ้น.

export const WORK_COLUMNS: { key: WorkStatus; label: string }[] = [
  { key: 'todo', label: 'เตรียมดำเนินการ' },
  { key: 'doing', label: 'กำลังดำเนินการ' },
  { key: 'waiting', label: 'รอตรวจ/รอตอบกลับ' },
  { key: 'done', label: 'เสร็จสิ้น' },
];

/** The colour of each column's dot (board headings, task names). */
export const WORK_TONE: Record<WorkStatus, string> = {
  todo: 'bg-slate-400',
  doing: 'bg-sky-500',
  waiting: 'bg-amber-500',
  done: 'bg-emerald-500',
};

export const workLabel = (status: WorkStatus) => WORK_COLUMNS.find(c => c.key === status)?.label ?? status;

export const isOpenRequest = (r: Pick<DocumentRequest, 'status'>) => r.status === 'pending' || r.status === 'in_review';

/** The board column of a request. */
export const workColumn = (r: DocumentRequest): WorkStatus => (isOpenRequest(r) ? r.workStatus ?? 'todo' : 'done');

/** Sign-in email (lower case) → department, for the people in the Employee Directory. */
export const departmentsByEmail = (employees: UserPersona[]) =>
  new Map(employees.filter(e => e.email).map(e => [e.email.toLowerCase(), e.departmentId]));

/**
 * Whether people in `dept` handle this request: while it is open, its current step is theirs
 * (a member is named on it, or it is open to the whole department); once finished, one of its
 * steps after the request itself was theirs.
 */
export const handledBy = (r: DocumentRequest, dept: DepartmentId, deptOf: Map<string, DepartmentId>) => {
  const ours = (s: DocumentRequest['steps'][number]) =>
    s.approverDepartmentId === dept || deptOf.get((s.approverEmail ?? '').toLowerCase()) === dept;
  if (isOpenRequest(r)) {
    const step = r.steps[r.currentStepIndex];
    return !!step && ours(step);
  }
  return r.steps.slice(1).some(ours);
};

/** The people on a team task (older tasks have one, in assigneeEmail/assigneeName). */
export const taskAssigneeEmails = (t: TeamTask): string[] => t.assigneeEmails ?? (t.assigneeEmail ? [t.assigneeEmail] : []);
export const taskAssigneeNames = (t: TeamTask): string[] => t.assigneeNames ?? (t.assigneeName ? [t.assigneeName] : []);

/** Who holds the request now: the current step's person, or '' when nobody is named yet. */
export const holderOf = (r: DocumentRequest) => {
  if (!isOpenRequest(r)) return '';
  const step = r.steps[r.currentStepIndex];
  return step?.approverEmail ? step.approverName : '';
};

/** dd.mm.yyyy hh:mm (as the app stamps requests) → Date. */
export const parseStamp = (stamp?: string): Date | null => {
  const m = stamp?.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] ?? 0), +(m[5] ?? 0));
};

type Timed = Pick<DocumentRequest, 'createdAt' | 'status' | 'title' | 'ticketCategory' | 'email'>;

/** Time limit in hours, from the title's category (เคลม 8, ต่ออายุ 24, …). */
export const slaHoursFor = (r: Timed) => {
  const key = r.ticketCategory ?? r.email?.category ?? categoryFromSubject(r.title);
  return EMAIL_TICKET_CATEGORIES.find(c => c.key === key)?.slaHours ?? 48;
};

/** The category of a ticket: picked on the form, from its email, or worked out from the title. */
export const ticketCategoryOf = (r: DocumentRequest) => r.ticketCategory ?? r.email?.category ?? categoryFromSubject(r.title);

/** Hours since the request was made, and whether that is past its time limit (open requests only). */
export const ageOf = (r: Timed, now = new Date()) => {
  const made = parseStamp(r.createdAt);
  const hours = made ? (now.getTime() - made.getTime()) / 3_600_000 : 0;
  return { hours, overdue: isOpenRequest(r) && hours > slaHoursFor(r) };
};

/** Work this new (hours since it came in) gets the red bell instead of its age. */
export const FRESH_HOURS = 2;

export const ageText = (hours: number) =>
  hours < 1 ? 'เพิ่งเข้ามา' : hours < 24 ? `${Math.round(hours)} ชม.` : `${Math.floor(hours / 24)} วัน`;

/** Approval steps done out of those after the request itself (all done once it is approved). */
export const stepProgress = (r: DocumentRequest) => {
  const total = Math.max(1, r.steps.length - 1);
  const done = r.status === 'approved' ? total : r.steps.slice(1).filter(s => s.status === 'approved').length;
  return { done, total, percent: Math.round((done / total) * 100) };
};

/** "เมื่อสักครู่", "15 นาทีที่แล้ว", "2 ชม.ที่แล้ว", "เมื่อวาน 16:20", "28 พ.ย. 10:05". */
export const timeAgo = (stamp?: string, now = new Date()) => {
  const d = parseStamp(stamp);
  if (!d) return stamp ?? '';
  const minutes = (now.getTime() - d.getTime()) / 60_000;
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (minutes < 1) return 'เมื่อสักครู่';
  if (minutes < 60) return `${Math.floor(minutes)} นาทีที่แล้ว`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (minutes < 24 * 60 && d.getDate() === now.getDate()) return `${Math.floor(minutes / 60)} ชม.ที่แล้ว`;
  if (d >= yesterday && d.getDate() === yesterday.getDate()) return `เมื่อวาน ${hhmm}`;
  return `${d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })} ${hhmm}`;
};
