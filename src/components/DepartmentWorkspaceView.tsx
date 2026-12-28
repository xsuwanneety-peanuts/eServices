import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { DocumentRequest, TeamTask, UserPersona, WorkStatus } from '../types';
import { ROLE_LABELS } from '../utils/approvers';
import { DeptIcon } from './DeptIcon';
import {
  FRESH_HOURS,
  WORK_TONE,
  WORK_COLUMNS,
  ageOf,
  ageText,
  departmentsByEmail,
  handledBy,
  holderOf,
  isOpenRequest,
  parseStamp,
  stepProgress,
  taskAssigneeEmails,
  taskAssigneeNames,
  ticketCategoryOf,
  timeAgo,
  workColumn,
  workLabel,
} from '../utils/workBoard';
import { TeamTaskModal } from './TeamTaskModal';
import { categoryLabel } from '../utils/emailTickets';
import { playChime } from '../utils/chime';
import {
  AlertTriangle,
  BellRing,
  CalendarDays,
  ChevronDown,
  FileText,
  FolderKanban,
  KanbanSquare,
  ListTodo,
  Mail,
  Plus,
  Settings,
  Table2,
  Volume2,
  VolumeX,
} from 'lucide-react';

// หน่วยงาน › one department, in three tabs (after the user's TeamFlow design), opening on the board:
// บอร์ดติดตามงาน (columns the team moves cards between; รับงาน on what nobody has started), ตารางงานทั้งหมด,
// and ตั้งค่าหน่วยงาน (the team list, and Microsoft 365 once IT allows it). The board and the
// table hold requests and tasks the team adds by hand (teamTasks): work that is not a document.

type DeptTab = 'board' | 'table' | 'settings';
type Channel = 'all' | 'form' | 'email' | 'task';

const card = 'bg-white rounded-2xl border border-slate-200/90 shadow-xs';

// Each project in Team Tasks gets its own colour, so the sections are told apart at a glance
// Far-apart hues in this order, so projects next to each other never look alike
const PROJECT_TONES = [
  { head: 'bg-sky-50', edge: 'border-sky-500', row: 'border-sky-200', text: 'text-sky-900', icon: 'text-sky-600', fill: 'bg-sky-500', btn: 'text-sky-700 border-sky-200 hover:bg-sky-100' },
  { head: 'bg-amber-50', edge: 'border-amber-500', row: 'border-amber-200', text: 'text-amber-900', icon: 'text-amber-600', fill: 'bg-amber-500', btn: 'text-amber-700 border-amber-200 hover:bg-amber-100' },
  { head: 'bg-violet-50', edge: 'border-violet-500', row: 'border-violet-200', text: 'text-violet-900', icon: 'text-violet-600', fill: 'bg-violet-500', btn: 'text-violet-700 border-violet-200 hover:bg-violet-100' },
  { head: 'bg-emerald-50', edge: 'border-emerald-500', row: 'border-emerald-200', text: 'text-emerald-900', icon: 'text-emerald-600', fill: 'bg-emerald-500', btn: 'text-emerald-700 border-emerald-200 hover:bg-emerald-100' },
  { head: 'bg-pink-50', edge: 'border-pink-500', row: 'border-pink-200', text: 'text-pink-900', icon: 'text-pink-600', fill: 'bg-pink-500', btn: 'text-pink-700 border-pink-200 hover:bg-pink-100' },
  { head: 'bg-orange-50', edge: 'border-orange-500', row: 'border-orange-200', text: 'text-orange-900', icon: 'text-orange-600', fill: 'bg-orange-500', btn: 'text-orange-700 border-orange-200 hover:bg-orange-100' },
];
const NO_PROJECT_TONE = { head: 'bg-slate-50', edge: 'border-slate-400', row: 'border-slate-200', text: 'text-slate-700', icon: 'text-slate-400', fill: 'bg-slate-500', btn: 'text-slate-600 border-slate-200 hover:bg-slate-100' };
/** A project's colour: by its place among all the department's projects (A–Z), so no two share one until there are more projects than colours. */
const projectTone = (name: string, allNames: string[]) => {
  if (!name) return NO_PROJECT_TONE;
  return PROJECT_TONES[Math.max(0, allNames.indexOf(name)) % PROJECT_TONES.length];
};

const CHANNELS: [Channel, string][] = [
  ['all', 'ทั้งหมด'],
  ['form', 'แบบฟอร์ม'],
  ['email', 'อีเมล'],
  ['task', 'โปรเจกต์'],
];

/** People with nobody above them in the department come first, then down the chain. */
const teamOrder = (members: UserPersona[]) => {
  const inDept = new Set(members.map(m => m.id));
  const depth = (person: UserPersona, seen = new Set<string>()): number => {
    const boss = person.reportsToId;
    if (!boss || !inDept.has(boss) || seen.has(boss)) return 0;
    seen.add(boss);
    return 1 + depth(members.find(m => m.id === boss)!, seen);
  };
  return [...members].sort((a, b) => depth(a) - depth(b) || a.name.localeCompare(b.name, 'th'));
};

const channelOf = (r: DocumentRequest): Channel => (r.email ? 'email' : 'form');

// One colour per kind of work, the same on the filter buttons, board cards and table rows
const CHANNEL_TONE: Record<Channel, { dot: string; pill: string; on: string }> = {
  all: { dot: 'bg-slate-400', pill: 'bg-slate-50 text-slate-700 border-slate-200', on: 'bg-slate-700 border-slate-700 text-white' },
  form: { dot: 'bg-red-500', pill: 'bg-red-50 text-red-700 border-red-200', on: 'bg-red-600 border-red-600 text-white' },
  email: { dot: 'bg-violet-500', pill: 'bg-violet-50 text-violet-700 border-violet-200', on: 'bg-violet-600 border-violet-600 text-white' },
  task: { dot: 'bg-sky-500', pill: 'bg-sky-50 text-sky-700 border-sky-200', on: 'bg-sky-600 border-sky-600 text-white' },
};
const pillBase = 'inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-full border text-[11px] font-bold';

/** The coloured label of a request: its code, with a form or mail icon. */
const RequestPill: React.FC<{ r: DocumentRequest }> = ({ r }) => {
  const Icon = r.email ? Mail : FileText;
  return (
    <span className={`${pillBase} ${CHANNEL_TONE[channelOf(r)].pill}`}>
      <Icon className="w-3 h-3 shrink-0" />
      <span className="truncate">{r.code}</span>
    </span>
  );
};

const TaskPill: React.FC = () => (
  <span className={`${pillBase} ${CHANNEL_TONE.task.pill}`}>
    <ListTodo className="w-3 h-3 shrink-0" />
    Team Task
  </span>
);

// ---- Tasks added by hand ----
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const taskOverdue = (t: TeamTask) => !!t.dueDate && t.workStatus !== 'done' && t.dueDate < todayKey();
const dueText = (due: string) => {
  const [y, m, d] = due.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
};
const SOUND_KEY = 'jmi.boardSound';
const readSoundOn = () => {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
};

const taskAgeHours = (t: TeamTask) => {
  const made = parseStamp(t.createdAt);
  return made ? (Date.now() - made.getTime()) / 3_600_000 : 0;
};

/** One row of the table: a request or a task, with what sorting needs. */
type Row = { key: string; status: WorkStatus; overdue: boolean; hours: number; updated: number } & (
  | { kind: 'request'; r: DocumentRequest }
  | { kind: 'task'; t: TeamTask }
);

export const DepartmentWorkspaceView: React.FC = () => {
  const {
    activeDeptFilter,
    departments,
    requests,
    employees,
    setActiveRequestId,
    canMoveWork,
    setWorkStatus,
    teamTasks,
    canAddTeamTask,
    canEditTeamTask,
    saveTeamTask,
    currentUser,
    isAdminLogin,
  } = useApp();
  const [tab, setTab] = useState<DeptTab>('board');
  const [channel, setChannel] = useState<Channel>('all');
  const [holder, setHolder] = useState('all');
  const [sort, setSort] = useState<'newest' | 'age' | 'updated' | 'overdue'>('newest');
  const [statusFilter, setStatusFilter] = useState<'open' | 'all' | WorkStatus>('open');
  /** What is being dragged: 'r:<request id>' or 't:<task id>'. */
  const [dragging, setDragging] = useState<string | null>(null);
  const [taskModal, setTaskModal] = useState<{ task?: TeamTask; status?: WorkStatus; project?: string } | null>(null);
  // Team Tasks grouped by project: the projects folded shut
  const [foldedProjects, setFoldedProjects] = useState<Set<string>>(new Set());
  // A ding when new work comes in while the page is open (each person can turn it off)
  const [soundOn, setSoundOn] = useState(readSoundOn);
  /** What was already on this department's page; null until the first look. */
  const seen = useRef<Set<string> | null>(null);
  // Re-draw every minute so the red bell goes once work is past FRESH_HOURS
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick(n => n + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const dept = departments.find(d => d.id === activeDeptFilter) ?? departments[0];
  // Each department opens on its board, with no filters left over
  useEffect(() => {
    seen.current = null;
    setTab('board');
    setHolder('all');
    setChannel('all');
  }, [dept?.id]);

  const deptOf = useMemo(() => departmentsByEmail(employees), [employees]);
  const work = useMemo(
    () => (dept ? requests.filter(r => handledBy(r, dept.id, deptOf)) : []),
    [requests, dept?.id, deptOf]
  );
  const tasks = useMemo(() => teamTasks.filter(t => t.departmentId === dept?.id), [teamTasks, dept?.id]);
  const members = useMemo(() => teamOrder(employees.filter(e => e.departmentId === dept?.id)), [employees, dept?.id]);

  // New work: a request that reaches the department (mine included), or a task added just now
  useEffect(() => {
    const ids = [...work.map(r => `r:${r.id}`), ...tasks.map(t => `t:${t.id}`)];
    if (seen.current === null) {
      if (requests.length > 0) seen.current = new Set(ids);
      return;
    }
    const known = seen.current;
    const arrived =
      work.some(r => !known.has(`r:${r.id}`) && isOpenRequest(r)) ||
      tasks.some(t => !known.has(`t:${t.id}`) && taskAgeHours(t) < 0.25);
    ids.forEach(id => known.add(id));
    if (arrived && soundOn) playChime();
  }, [work, tasks]);

  if (!dept) return null;
  const open = work.filter(isOpenRequest);
  const filteredWork = work.filter(
    r =>
      channel !== 'task' &&
      (channel === 'all' || channelOf(r) === channel) &&
      (holder === 'all' || holderOf(r) === holder)
  );
  const filteredTasks = tasks.filter(
    t => (channel === 'all' || channel === 'task') && (holder === 'all' || taskAssigneeNames(t).includes(holder))
  );
  const holders = [
    ...new Set([...open.map(holderOf), ...tasks.filter(t => t.workStatus !== 'done').flatMap(taskAssigneeNames)].filter(Boolean)),
  ];
  const canAdd = canAddTeamTask(dept.id);

  // ---- Shared pieces ----
  const freshBell = (hours: number) =>
    hours < FRESH_HOURS ? (
      <span title={`งานใหม่ · ${hours < 1 ? `${Math.max(1, Math.round(hours * 60))} นาที` : `${Math.round(hours)} ชม.`}ที่แล้ว`} className="text-red-600 shrink-0">
        <BellRing className="w-4 h-4 inline" aria-label="งานใหม่" />
      </span>
    ) : null;
  const ageBadge = (r: DocumentRequest) => {
    const { hours, overdue } = ageOf(r);
    const bell = freshBell(hours);
    if (bell) return bell;
    if (!isOpenRequest(r)) return null;
    return (
      <span className={`text-[11px] font-bold whitespace-nowrap ${overdue ? 'text-red-700' : 'text-slate-500'}`}>
        {overdue && <AlertTriangle className="w-3 h-3 inline -mt-0.5 mr-0.5" />}
        {ageText(hours)}
      </span>
    );
  };
  /** A task's due date (red with a warning once past); none = nothing. */
  const dueDateBadge = (t: TeamTask) =>
    t.dueDate ? (
      <span className={`text-[11px] font-bold whitespace-nowrap ${taskOverdue(t) ? 'text-red-700' : 'text-slate-500'}`}>
        {taskOverdue(t) ? <AlertTriangle className="w-3 h-3 inline -mt-0.5 mr-0.5" /> : <CalendarDays className="w-3 h-3 inline -mt-0.5 mr-0.5" />}
        {dueText(t.dueDate)}
      </span>
    ) : null;
  /** Board card corner: the red bell while new, else its due date. */
  const dueBadge = (t: TeamTask) => freshBell(taskAgeHours(t)) ?? dueDateBadge(t);
  /** How long a task has been on the board: the red bell while new, else its age. */
  const taskAgeBadge = (t: TeamTask) =>
    freshBell(taskAgeHours(t)) ?? <span className="text-[11px] font-bold whitespace-nowrap text-slate-500">{ageText(taskAgeHours(t))}</span>;

  const columnSelect = (value: WorkStatus, label: string, onChange: (s: WorkStatus) => void) => (
    <select
      value={value}
      onClick={e => e.stopPropagation()}
      onChange={e => onChange(e.target.value as WorkStatus)}
      aria-label={label}
      className="text-[11px] border border-slate-200 rounded-lg px-1.5 py-1 bg-white text-slate-600 cursor-pointer"
    >
      {WORK_COLUMNS.map(c => (
        <option key={c.key} value={c.key}>
          {c.label}
        </option>
      ))}
    </select>
  );
  const moveRequest = (r: DocumentRequest) =>
    canMoveWork(r) ? columnSelect(workColumn(r), `ย้าย ${r.code}`, s => setWorkStatus(r.id, s)) : null;
  const moveTask = (t: TeamTask) =>
    canEditTeamTask(t)
      ? columnSelect(t.workStatus, `ย้ายงาน ${t.title}`, s => saveTeamTask({ ...t, workStatus: s }, t.id))
      : null;

  const requestCard = (r: DocumentRequest) => {
    const who = holderOf(r);
    return (
      <div
        key={r.id}
        draggable={canMoveWork(r)}
        onDragStart={() => setDragging(`r:${r.id}`)}
        onDragEnd={() => setDragging(null)}
        onClick={() => setActiveRequestId(r.id)}
        className={`bg-white rounded-xl border border-slate-200 p-3 space-y-1.5 cursor-pointer hover:border-red-200 ${
          dragging === `r:${r.id}` ? 'opacity-50' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0">
            <RequestPill r={r} />
          </span>
          {ageBadge(r)}
        </div>
        <p className="text-sm font-semibold text-slate-800 leading-snug line-clamp-2">{r.title}</p>
        {(r.ticketCategory || r.email || /^ticket-/i.test(r.code)) && (
          <span className="inline-block text-[11px] font-bold px-1.5 py-0.5 rounded border bg-slate-50 text-slate-600 border-slate-200">
            {categoryLabel(ticketCategoryOf(r))}
          </span>
        )}
        <p className="text-[11px] text-slate-500 truncate">
          {r.requestorName}
          {isOpenRequest(r) && (
            <>
              {' · '}
              {who ? who : <span className="text-amber-700 font-bold">ยังไม่มีผู้รับผิดชอบ</span>}
            </>
          )}
        </p>
        {isOpenRequest(r) && workColumn(r) === 'done' && <p className="text-[11px] text-amber-700">ทำเสร็จแล้ว รอปิดคำร้อง</p>}
        <div className="flex items-center gap-2">
          {moveRequest(r)}
          {canMoveWork(r) && workColumn(r) === 'todo' && (
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              setWorkStatus(r.id, 'doing');
            }}
            className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer"
          >
            รับงาน
          </button>
          )}
        </div>
      </div>
    );
  };

  const taskCard = (t: TeamTask) => (
    <div
      key={t.id}
      draggable={canEditTeamTask(t)}
      onDragStart={() => setDragging(`t:${t.id}`)}
      onDragEnd={() => setDragging(null)}
      onClick={() => setTaskModal({ task: t })}
      className={`bg-white rounded-xl border border-sky-200 p-3 space-y-1.5 cursor-pointer hover:border-sky-300 ${
        dragging === `t:${t.id}` ? 'opacity-50' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <TaskPill />
        {dueBadge(t)}
      </div>
      {t.project && <p className="text-xs font-bold text-sky-800 truncate">{t.project}</p>}
      <p className="text-sm font-semibold text-slate-800 leading-snug line-clamp-2">{t.title}</p>
      {t.note && <p className="text-[11px] text-slate-500 line-clamp-2">{t.note}</p>}
      <p className="text-[11px] text-slate-500 truncate">
        {taskAssigneeNames(t).join(', ') || <span className="text-amber-700 font-bold">ยังไม่มีผู้รับผิดชอบ</span>}
      </p>
      <div className="flex items-center gap-2">
        {moveTask(t)}
        {canEditTeamTask(t) && t.workStatus === 'todo' && (
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              saveTeamTask(
                {
                  ...t,
                  workStatus: 'doing',
                  // Nobody on it yet: it is the taker's
                  assigneeEmails: taskAssigneeEmails(t).length ? taskAssigneeEmails(t) : [currentUser.email],
                },
                t.id
              );
            }}
            className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer"
          >
            รับงาน
          </button>
        )}
      </div>
    </div>
  );

  const addTaskButton = (status: WorkStatus = 'todo', small = false) =>
    canAdd ? (
      <button
        type="button"
        onClick={() => setTaskModal({ status })}
        className={
          small
            ? 'w-full py-1.5 rounded-lg text-[11px] font-semibold text-slate-500 hover:text-red-700 hover:bg-white border border-dashed border-slate-300 cursor-pointer'
            : 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer'
        }
      >
        {small ? '+ เพิ่ม Task' : (
          <>
            <Plus className="w-3.5 h-3.5" />
            เพิ่ม Task
          </>
        )}
      </button>
    ) : null;

  const filters = (
    <div className="flex flex-wrap items-center gap-2">
      {CHANNELS.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => setChannel(key)}
          aria-pressed={channel === key}
          className={`inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full border cursor-pointer font-semibold ${
            channel === key ? CHANNEL_TONE[key].on : `${CHANNEL_TONE[key].pill} hover:brightness-95`
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${channel === key ? 'bg-white' : CHANNEL_TONE[key].dot}`} />
          {label}
        </button>
      ))}
      <select
        value={holder}
        onChange={e => setHolder(e.target.value)}
        aria-label="ผู้รับผิดชอบ"
        className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white text-slate-600"
      >
        <option value="all">ผู้รับผิดชอบ: ทุกคน</option>
        {holders.map(h => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => {
          const next = !soundOn;
          setSoundOn(next);
          try {
            localStorage.setItem(SOUND_KEY, next ? 'on' : 'off');
          } catch {
            // Remembered for this visit only
          }
          if (next) playChime();
        }}
        aria-pressed={soundOn}
        title={soundOn ? 'ปิดเสียงเมื่อมีงานใหม่' : 'เปิดเสียงเมื่อมีงานใหม่'}
        className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
      >
        {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
        {soundOn ? 'เสียง: เปิด' : 'เสียง: ปิด'}
      </button>
      {(tab === 'board' || tab === 'table') && <span className="ml-auto">{addTaskButton()}</span>}
    </div>
  );

  const TABS: { key: DeptTab; label: string; icon: React.ElementType; count?: number }[] = [
    { key: 'board', label: 'บอร์ดติดตามงาน', icon: KanbanSquare, count: open.length + tasks.filter(t => t.workStatus !== 'done').length },
    { key: 'table', label: 'ตารางงานทั้งหมด', icon: Table2, count: work.length + tasks.length },
    { key: 'settings', label: 'ตั้งค่าหน่วยงาน', icon: Settings },
  ];

  // ---- ตารางงานทั้งหมด: requests and tasks together ----
  const rows: Row[] = [
    ...filteredWork.map(r => ({
      kind: 'request' as const,
      r,
      key: `r:${r.id}`,
      status: workColumn(r),
      overdue: ageOf(r).overdue,
      hours: ageOf(r).hours,
      updated: parseStamp(r.updatedAt)?.getTime() ?? 0,
    })),
    ...filteredTasks.map(t => ({
      kind: 'task' as const,
      t,
      key: `t:${t.id}`,
      status: t.workStatus,
      overdue: taskOverdue(t),
      hours: taskAgeHours(t),
      updated: parseStamp(t.updatedAt)?.getTime() ?? 0,
    })),
  ]
    .filter(row =>
      // Under Team Tasks a finished task stays in its project ("ยังไม่เสร็จ" hides finished requests only)
      statusFilter === 'all' || (statusFilter === 'open' && channel === 'task')
        ? true
        : statusFilter === 'open'
          ? row.status !== 'done'
          : row.status === statusFilter
    )
    .sort((a, b) =>
      sort === 'newest'
        ? a.hours - b.hours
        : sort === 'updated'
        ? b.updated - a.updated
        : sort === 'overdue'
          ? Number(b.overdue) - Number(a.overdue) || b.hours - a.hours
          : b.hours - a.hours
    );

  /** Team Tasks: one header per project (name, tasks done, average progress), its tasks under it. */
  const renderRows = (draw: (row: Row, edge?: string) => React.ReactNode) => {
    if (channel !== 'task') return rows.map(row => draw(row));
    const groups = new Map<string, Row[]>();
    rows.forEach(row => {
      const name = (row.kind === 'task' && row.t.project) || '';
      groups.set(name, [...(groups.get(name) ?? []), row]);
    });
    // Projects by name, tasks without one last
    // Every project of the department, not only those shown, so a filter does not change colours
    const projectNames = [...new Set(tasks.map(t => t.project ?? '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    const names = [...groups.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, 'th')));
    return names.map((name, i) => {
      const tone = projectTone(name, projectNames);
      // Finished tasks last in their project
      const list = [...groups.get(name)!].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done'));
      const all = tasks.filter(t => (t.project ?? '') === name);
      const done = all.filter(t => t.workStatus === 'done').length;
      const percent = all.length
        ? Math.round(all.reduce((sum, t) => sum + (t.workStatus === 'done' ? 100 : t.progress ?? 0), 0) / all.length)
        : 0;
      const shut = foldedProjects.has(name);
      const toggle = () =>
        setFoldedProjects(prev => {
          const next = new Set(prev);
          if (next.has(name)) next.delete(name);
          else next.add(name);
          return next;
        });
      return (
        <React.Fragment key={`project:${name}`}>
          {/* A gap above every project but the first, so each reads as its own section */}
          {i > 0 && (
            <tr aria-hidden>
              <td colSpan={7} className="h-5 p-0" />
            </tr>
          )}
          <tr onClick={toggle} aria-expanded={!shut} className={`${tone.head} cursor-pointer hover:brightness-[0.98]`}>
            <td colSpan={7} className={`px-3 py-2.5 border-l-4 ${tone.edge}`}>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className={`inline-flex items-center gap-1.5 text-sm font-bold ${tone.text}`}>
                  <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${shut ? '-rotate-90' : ''}`} />
                  <FolderKanban className={`w-4 h-4 ${tone.icon}`} />
                  {name || 'ไม่มีโปรเจกต์'}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/80 text-[11px] font-semibold text-slate-600">
                  {all.length} Task · เสร็จ {done}
                </span>
                {canAdd && name && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      setTaskModal({ project: name });
                    }}
                    className={`sm:order-last sm:ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white border cursor-pointer ${tone.btn}`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    เพิ่ม Task
                  </button>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <span className="block w-28 h-1.5 rounded-full bg-white overflow-hidden">
                    <span className={`block h-full rounded-full ${percent >= 100 ? 'bg-emerald-500' : tone.fill}`} style={{ width: `${percent}%` }} />
                  </span>
                  <span className="text-[11px] font-bold text-slate-600">{percent}%</span>
                </span>
              </span>
            </td>
          </tr>
          {!shut && list.map(row => draw(row, tone.row))}
        </React.Fragment>
      );
    });
  };

  const dropOn = (col: WorkStatus) => {
    if (dragging?.startsWith('r:')) {
      const r = work.find(x => x.id === dragging.slice(2));
      if (r && canMoveWork(r) && workColumn(r) !== col) setWorkStatus(r.id, col);
    } else if (dragging?.startsWith('t:')) {
      const t = tasks.find(x => x.id === dragging.slice(2));
      if (t && canEditTeamTask(t) && t.workStatus !== col) saveTeamTask({ ...t, workStatus: col }, t.id);
    }
    setDragging(null);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className={`${card} p-4 sm:p-5 space-y-3`}>
        <div className="flex items-center gap-3">
          <DeptIcon id={dept.id} className="w-14 h-14" />
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 leading-tight">{dept.nameEn}</h1>
            <p className="text-xs sm:text-sm text-slate-500">
              {dept.nameTh} · สมาชิก {members.filter(m => !m.disabled).length} คน
            </p>
            {!isAdminLogin && currentUser.departmentId !== dept.id && (
              <p className="mt-0.5 text-xs text-slate-500">แสดงเฉพาะคำร้องที่คุณเกี่ยวข้อง</p>
            )}
          </div>
        </div>
        <div className="flex gap-1 border-b border-slate-200 overflow-x-auto overflow-y-hidden -mx-1 px-1">
          {TABS.map(t => {
            const TabIcon = t.icon;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm border-b-2 -mb-px whitespace-nowrap cursor-pointer ${
                  active ? 'border-red-600 text-red-700 font-bold' : 'border-transparent text-slate-600 hover:text-red-700'
                }`}
              >
                <TabIcon className="w-4 h-4" />
                {t.label}
                {t.count !== undefined && (
                  <span className={`text-[11px] px-1.5 rounded-full ${active ? 'bg-red-100' : 'bg-slate-100'}`}>{t.count}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {tab !== 'settings' && filters}

      {tab === 'board' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {WORK_COLUMNS.map(col => {
            const colWork = filteredWork.filter(r => workColumn(r) === col.key);
            const colTasks = filteredTasks.filter(t => t.workStatus === col.key);
            // Newest on top, tasks and requests together
            const items = [
              ...colWork.map(r => ({ hours: ageOf(r).hours, keep: isOpenRequest(r), el: () => requestCard(r) })),
              ...colTasks.map(t => ({ hours: taskAgeHours(t), keep: false, el: () => taskCard(t) })),
            ].sort((a, b) => a.hours - b.hours);
            // Finished work piles up: the column shows the latest 15 (and requests still waiting to be closed)
            const shown = col.key === 'done' ? items.filter(i => i.keep).concat(items.filter(i => !i.keep).slice(0, 15)) : items;
            return (
              <div
                key={col.key}
                onDragOver={e => e.preventDefault()}
                onDrop={() => dropOn(col.key)}
                className="bg-slate-100/70 rounded-2xl p-2.5 space-y-2 min-h-32"
              >
                <div className="flex items-center justify-between px-1">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <span className={`w-2 h-2 rounded-full ${WORK_TONE[col.key]}`} />
                    {col.label}
                  </span>
                  <span className="text-[11px] text-slate-500">{colWork.length + colTasks.length} งาน</span>
                </div>
                {shown.map(i => i.el())}
                {colWork.length + colTasks.length === 0 && <p className="px-1 py-2 text-center text-[11px] text-slate-400">ว่าง</p>}
                {col.key !== 'done' && addTaskButton(col.key, true)}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'table' && (
        <div className={`${card} p-2 sm:p-3 space-y-2`}>
          <div className="flex flex-wrap gap-2 px-1">
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
              aria-label="สถานะ"
              className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white text-slate-600"
            >
              <option value="open">ยังไม่เสร็จ</option>
              <option value="all">ทั้งหมด</option>
              {WORK_COLUMNS.map(c => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              value={sort}
              onChange={e => setSort(e.target.value as typeof sort)}
              aria-label="เรียง"
              className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white text-slate-600"
            >
              <option value="newest">เรียง: ล่าสุดก่อน</option>
              <option value="overdue">เรียง: เกินกำหนดก่อน</option>
              <option value="age">เรียง: รอนานสุด</option>
              <option value="updated">เรียง: อัปเดตล่าสุด</option>
            </select>
          </div>
          {rows.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-400">ไม่มีงาน</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs min-w-[960px]">
                <thead>
                  <tr className="text-left text-slate-400">
                    <th className="font-medium px-2 py-1.5 w-[24%]">งาน</th>
                    <th className="font-medium px-2 py-1.5">ผู้รับผิดชอบ</th>
                    <th className="font-medium px-2 py-1.5 w-32">ความคืบหน้า</th>
                    <th className="font-medium px-2 py-1.5 w-[26%]">อัปเดตล่าสุด</th>
                    <th className="font-medium px-2 py-1.5">สถานะงาน</th>
                    <th className="font-medium px-2 py-1.5 text-right whitespace-nowrap">อายุงาน</th>
                    <th className="font-medium px-2 py-1.5 text-right whitespace-nowrap">ครบกำหนด</th>
                  </tr>
                </thead>
                <tbody>
                  {renderRows((row, edge) => {
                    const updates = (row.kind === 'request' ? row.r.progressUpdates : row.t.updates) ?? [];
                    const latest = [...updates].reverse().find(u => !u.system) ?? updates[updates.length - 1];
                    const progress =
                      row.kind === 'request'
                        ? { label: `ขั้น ${stepProgress(row.r).done}/${stepProgress(row.r).total}`, percent: stepProgress(row.r).percent }
                        : { label: `${row.t.workStatus === 'done' ? 100 : row.t.progress ?? 0}%`, percent: row.t.workStatus === 'done' ? 100 : row.t.progress ?? 0 };
                    // A row opens its pop-up: the request's details, or the task with its updates
                    const open = () => (row.kind === 'request' ? setActiveRequestId(row.r.id) : setTaskModal({ task: row.t }));
                    return (
                      <React.Fragment key={row.key}>
                        <tr
                          onClick={open}
                          title="กดเพื่อเปิด"
                          className={`border-t border-slate-100 cursor-pointer ${row.kind === 'task' ? 'hover:bg-sky-50/50' : 'hover:bg-red-50/40'}`}
                        >
                          <td className={`px-2 py-2 align-top ${edge ? `pl-3 border-l-4 ${edge}` : ''}`}>
                            {channel === 'task' ? null : row.kind === 'request' ? (
                              <span className="block mb-1"><RequestPill r={row.r} /></span>
                            ) : (
                              <span className="block mb-1"><TaskPill /></span>
                            )}
                            <span className="flex items-start gap-1.5 text-slate-800 font-semibold">
                              <span title={workLabel(row.status)} aria-label={workLabel(row.status)} className={`mt-1 w-2 h-2 rounded-full shrink-0 ${WORK_TONE[row.status]}`} />
                              <span className="line-clamp-2">{row.kind === 'request' ? row.r.title : row.t.title}</span>
                            </span>
                            {row.kind === 'task' && row.t.project && channel !== 'task' && (
                              <span className="block ml-[18px] text-[11px] text-sky-700">{row.t.project}</span>
                            )}
                          </td>
                          <td className="px-2 py-2 align-top text-slate-600 whitespace-nowrap">
                            {row.kind === 'request' ? holderOf(row.r) || (isOpenRequest(row.r) ? '—' : '') : taskAssigneeNames(row.t).join(', ') || '—'}
                          </td>
                          <td className="px-2 py-2 align-top">
                            <span className="text-slate-700 font-semibold">{progress.label}</span>
                            <span className="block h-1.5 mt-1 rounded-full bg-slate-100 overflow-hidden">
                              <span
                                className={`block h-full rounded-full ${progress.percent >= 100 ? 'bg-emerald-500' : 'bg-sky-500'}`}
                                style={{ width: `${progress.percent}%` }}
                              />
                            </span>
                          </td>
                          <td className="px-2 py-2 align-top">
                            {latest ? (
                              <>
                                <span className={`block line-clamp-2 ${latest.system ? 'text-slate-500' : 'text-slate-700'}`}>
                                  {latest.system ? latest.text : `"${latest.text}"`}
                                </span>
                                <span className="block text-[11px] text-slate-400">
                                  {latest.by} · {timeAgo(latest.at)}
                                </span>
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-400">ยังไม่มีอัปเดต</span>
                            )}
                          </td>
                          <td className="px-2 py-2 align-top whitespace-nowrap" onClick={e => e.stopPropagation()}>
                            {(row.kind === 'request' ? moveRequest(row.r) : moveTask(row.t)) ?? (
                              <span className="text-slate-500">{workLabel(row.status)}</span>
                            )}
                          </td>
                          <td className="px-2 py-2 align-top text-right">
                            {row.kind === 'request' ? ageBadge(row.r) : taskAgeBadge(row.t)}
                          </td>
                          <td className="px-2 py-2 align-top text-right">
                            {(row.kind === 'task' && dueDateBadge(row.t)) || <span className="text-[11px] text-slate-300">—</span>}
                          </td>
                        </tr>
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-4">
          <div className={`${card} p-2 sm:p-3`}>
            <h2 className="px-2 pt-1 pb-2 text-sm font-bold text-slate-900">สมาชิกในหน่วยงาน</h2>
            {members.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">ยังไม่มีพนักงานในหน่วยงานนี้</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {members.map(m => {
                  const boss = employees.find(e => e.id === m.reportsToId)?.name;
                  return (
                    <div key={m.id} className="px-2 py-2.5 flex items-center gap-3">
                      {m.avatar ? (
                        <img src={m.avatar} alt="" className="w-9 h-9 rounded-full object-cover shrink-0" />
                      ) : (
                        <span className="w-9 h-9 rounded-full bg-slate-100 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-semibold truncate ${m.disabled ? 'text-slate-400' : 'text-slate-800'}`}>
                          {m.name}
                          {m.disabled && <span className="ml-1.5 text-[11px] font-medium text-rose-600">ปิดการใช้งาน</span>}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {m.position}
                          {boss && <span className="text-slate-400"> · ขึ้นตรงกับ {boss}</span>}
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">
                        {ROLE_LABELS[m.role]}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="px-2 pt-2 text-[11px] text-slate-400">แก้ไขข้อมูลพนักงานได้ที่ การจัดการระบบ › Employee Directory</p>
          </div>

          <div className={`${card} p-4 space-y-2 h-fit`}>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Mail className="w-4 h-4 text-slate-500" />
              Microsoft 365
            </h2>
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">ยังไม่เชื่อมต่อ</p>
            <p className="text-xs text-slate-500 leading-relaxed">
              เมื่อฝ่าย IT อนุมัติแอป JMI-Internal-Services (Mail.Read) แล้ว สมาชิกจะกดเชื่อม Outlook ของตัวเองได้ที่นี่
              และเมลในโฟลเดอร์ DeskOS จะเข้ามาเป็นงานขาเข้าของหน่วยงาน
            </p>
          </div>
        </div>
      )}

      {taskModal && (
        <TeamTaskModal
          departmentId={dept.id}
          task={taskModal.task}
          startStatus={taskModal.status}
          startProject={taskModal.project}
          onClose={() => setTaskModal(null)}
        />
      )}
    </div>
  );
};
