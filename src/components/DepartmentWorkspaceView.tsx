import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { DocumentRequest, TeamTask, UserPersona, WorkStatus } from '../types';
import { ROLE_LABELS } from '../utils/approvers';
import { DEPT_ICONS } from '../utils/departmentIcons';
import {
  WORK_COLUMNS,
  ageOf,
  ageText,
  departmentsByEmail,
  handledBy,
  holderOf,
  isOpenRequest,
  parseStamp,
  workColumn,
  workLabel,
} from '../utils/workBoard';
import { TeamTaskModal } from './TeamTaskModal';
import {
  AlertTriangle,
  CalendarDays,
  Inbox,
  KanbanSquare,
  Laptop,
  ListTodo,
  Mail,
  Plus,
  Settings,
  Table2,
  UserX,
} from 'lucide-react';

// หน่วยงาน › one department, in four tabs (after the user's TeamFlow design): งานขาเข้า (open work
// nobody has started), บอร์ดติดตามงาน (columns the team moves cards between), ตารางงานทั้งหมด,
// and ตั้งค่าหน่วยงาน (the team list, and Microsoft 365 once IT allows it). The board and the
// table hold requests and tasks the team adds by hand (teamTasks): work that is not a document.

type DeptTab = 'inbox' | 'board' | 'table' | 'settings';
type Channel = 'all' | 'form' | 'email' | 'task';

const card = 'bg-white rounded-2xl border border-slate-200/90 shadow-xs';

const COLUMN_TONE: Record<WorkStatus, string> = {
  todo: 'bg-slate-400',
  doing: 'bg-sky-500',
  waiting: 'bg-amber-500',
  done: 'bg-emerald-500',
};

const CHANNELS: [Channel, string][] = [
  ['all', 'ทั้งหมด'],
  ['form', 'แบบฟอร์ม'],
  ['email', 'อีเมล'],
  ['task', 'Team Tasks'],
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
  } = useApp();
  const [tab, setTab] = useState<DeptTab>('inbox');
  const [channel, setChannel] = useState<Channel>('all');
  const [holder, setHolder] = useState('all');
  const [sort, setSort] = useState<'age' | 'updated' | 'overdue'>('overdue');
  const [statusFilter, setStatusFilter] = useState<'open' | 'all' | WorkStatus>('open');
  /** What is being dragged: 'r:<request id>' or 't:<task id>'. */
  const [dragging, setDragging] = useState<string | null>(null);
  const [taskModal, setTaskModal] = useState<{ task?: TeamTask; status?: WorkStatus } | null>(null);

  const dept = departments.find(d => d.id === activeDeptFilter) ?? departments[0];
  // Each department opens on its incoming work, with no filters left over
  useEffect(() => {
    setTab('inbox');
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

  if (!dept) return null;
  const Icon = DEPT_ICONS[dept.id] || Laptop;
  const open = work.filter(isOpenRequest);
  const counts = Object.fromEntries(
    WORK_COLUMNS.map(c => [
      c.key,
      work.filter(r => workColumn(r) === c.key).length + tasks.filter(t => t.workStatus === c.key).length,
    ])
  ) as Record<WorkStatus, number>;
  const filteredWork = work.filter(
    r =>
      channel !== 'task' &&
      (channel === 'all' || channelOf(r) === channel) &&
      (holder === 'all' || holderOf(r) === holder)
  );
  const filteredTasks = tasks.filter(
    t => (channel === 'all' || channel === 'task') && (holder === 'all' || t.assigneeName === holder)
  );
  const holders = [
    ...new Set([...open.map(holderOf), ...tasks.filter(t => t.workStatus !== 'done').map(t => t.assigneeName ?? '')].filter(Boolean)),
  ];
  const canAdd = canAddTeamTask(dept.id);

  // ---- Shared pieces ----
  const ageBadge = (r: DocumentRequest) => {
    const { hours, overdue } = ageOf(r);
    if (!isOpenRequest(r)) return null;
    return (
      <span className={`text-[11px] font-bold whitespace-nowrap ${overdue ? 'text-red-700' : 'text-slate-500'}`}>
        {overdue && <AlertTriangle className="w-3 h-3 inline -mt-0.5 mr-0.5" />}
        {ageText(hours)}
      </span>
    );
  };
  const dueBadge = (t: TeamTask) =>
    t.dueDate ? (
      <span className={`text-[11px] font-bold whitespace-nowrap ${taskOverdue(t) ? 'text-red-700' : 'text-slate-500'}`}>
        {taskOverdue(t) ? <AlertTriangle className="w-3 h-3 inline -mt-0.5 mr-0.5" /> : <CalendarDays className="w-3 h-3 inline -mt-0.5 mr-0.5" />}
        {dueText(t.dueDate)}
      </span>
    ) : null;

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
          <span className="text-[11px] font-bold text-red-700 truncate">
            {r.code}
            {r.email && <Mail className="w-3 h-3 inline ml-1 -mt-0.5 text-slate-400" />}
          </span>
          {ageBadge(r)}
        </div>
        <p className="text-sm font-semibold text-slate-800 leading-snug line-clamp-2">{r.title}</p>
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
        {moveRequest(r)}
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
        <span className="text-[11px] font-bold text-sky-700 inline-flex items-center gap-1">
          <ListTodo className="w-3 h-3" />
          Team Task
        </span>
        {dueBadge(t)}
      </div>
      <p className="text-sm font-semibold text-slate-800 leading-snug line-clamp-2">{t.title}</p>
      {t.note && <p className="text-[11px] text-slate-500 line-clamp-2">{t.note}</p>}
      <p className="text-[11px] text-slate-500 truncate">
        {t.assigneeName ?? <span className="text-amber-700 font-bold">ยังไม่มีผู้รับผิดชอบ</span>}
      </p>
      {moveTask(t)}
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
        {small ? '+ เพิ่มงาน' : (
          <>
            <Plus className="w-3.5 h-3.5" />
            เพิ่มงาน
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
          className={`text-xs px-2.5 py-1 rounded-lg border cursor-pointer ${
            channel === key ? 'bg-red-50 border-red-300 text-red-700 font-bold' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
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
      {(tab === 'board' || tab === 'table') && <span className="ml-auto">{addTaskButton()}</span>}
    </div>
  );

  const TABS: { key: DeptTab; label: string; icon: React.ElementType; count?: number }[] = [
    { key: 'inbox', label: 'งานขาเข้า', icon: Inbox, count: work.filter(r => isOpenRequest(r) && workColumn(r) === 'todo').length },
    { key: 'board', label: 'บอร์ดติดตามงาน', icon: KanbanSquare, count: open.length + tasks.filter(t => t.workStatus !== 'done').length },
    { key: 'table', label: 'ตารางงานทั้งหมด', icon: Table2, count: work.length + tasks.length },
    { key: 'settings', label: 'ตั้งค่าหน่วยงาน', icon: Settings },
  ];

  // ---- งานขาเข้า: open requests nobody has started ----
  const inbox = filteredWork
    .filter(r => isOpenRequest(r) && workColumn(r) === 'todo')
    .sort((a, b) => ageOf(b).hours - ageOf(a).hours);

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
      statusFilter === 'all' ? true : statusFilter === 'open' ? row.status !== 'done' : row.status === statusFilter
    )
    .sort((a, b) =>
      sort === 'updated'
        ? b.updated - a.updated
        : sort === 'overdue'
          ? Number(b.overdue) - Number(a.overdue) || b.hours - a.hours
          : b.hours - a.hours
    );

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
          <span className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
            <Icon className="w-6 h-6" />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 leading-tight">{dept.nameEn}</h1>
            <p className="text-xs sm:text-sm text-slate-500">
              {dept.nameTh} · สมาชิก {members.filter(m => !m.disabled).length} คน · รอรับ {counts.todo} · กำลังทำ{' '}
              {counts.doing} · รอตอบกลับ {counts.waiting}
            </p>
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

      {tab === 'inbox' && (
        <div className={`${card} p-2 sm:p-3`}>
          {inbox.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-400">ไม่มีงานรอรับ</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {inbox.map(r => {
                const who = holderOf(r);
                return (
                  <div key={r.id} className="px-2 py-2.5 flex items-center justify-between gap-3">
                    <button type="button" onClick={() => setActiveRequestId(r.id)} className="min-w-0 text-left cursor-pointer">
                      <span className="block text-[11px] font-bold text-red-700">
                        {r.code} · {r.category}
                      </span>
                      <span className="block text-sm font-semibold text-slate-800 truncate">{r.title}</span>
                      <span className="block text-xs text-slate-400 truncate">
                        จาก {r.requestorName} ·{' '}
                        {who ? (
                          <>ผู้รับผิดชอบ {who}</>
                        ) : (
                          <span className="text-amber-700 font-bold">
                            <UserX className="w-3 h-3 inline -mt-0.5" /> ยังไม่มีผู้รับผิดชอบ
                          </span>
                        )}
                      </span>
                    </button>
                    <span className="flex items-center gap-2 shrink-0">
                      {ageBadge(r)}
                      {canMoveWork(r) && (
                        <button
                          type="button"
                          onClick={() => setWorkStatus(r.id, 'doing')}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer"
                        >
                          รับงาน
                        </button>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'board' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {WORK_COLUMNS.map(col => {
            const colWork = filteredWork.filter(r => workColumn(r) === col.key).sort((a, b) => ageOf(b).hours - ageOf(a).hours);
            const colTasks = filteredTasks.filter(t => t.workStatus === col.key);
            // Finished requests pile up: the column shows the latest ones
            const shownWork =
              col.key === 'done'
                ? colWork.filter(isOpenRequest).concat(colWork.filter(r => !isOpenRequest(r)).slice(0, 15))
                : colWork;
            const shownTasks = col.key === 'done' ? colTasks.slice(0, 15) : colTasks;
            return (
              <div
                key={col.key}
                onDragOver={e => e.preventDefault()}
                onDrop={() => dropOn(col.key)}
                className="bg-slate-100/70 rounded-2xl p-2.5 space-y-2 min-h-32"
              >
                <div className="flex items-center justify-between px-1">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <span className={`w-2 h-2 rounded-full ${COLUMN_TONE[col.key]}`} />
                    {col.label}
                  </span>
                  <span className="text-[11px] text-slate-500">{colWork.length + colTasks.length} งาน</span>
                </div>
                {shownTasks.map(taskCard)}
                {shownWork.map(requestCard)}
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
              <option value="overdue">เรียง: เกินกำหนดก่อน</option>
              <option value="age">เรียง: รอนานสุด</option>
              <option value="updated">เรียง: อัปเดตล่าสุด</option>
            </select>
          </div>
          {rows.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-400">ไม่มีงาน</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs min-w-[640px]">
                <thead>
                  <tr className="text-left text-slate-400">
                    <th className="font-medium px-2 py-1.5">เลขที่</th>
                    <th className="font-medium px-2 py-1.5">เรื่อง</th>
                    <th className="font-medium px-2 py-1.5">ผู้ยื่น / ผู้เพิ่ม</th>
                    <th className="font-medium px-2 py-1.5">ผู้รับผิดชอบ</th>
                    <th className="font-medium px-2 py-1.5">สถานะงาน</th>
                    <th className="font-medium px-2 py-1.5 text-right">อายุงาน / ครบกำหนด</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map(row =>
                    row.kind === 'request' ? (
                      <tr key={row.key} onClick={() => setActiveRequestId(row.r.id)} className="hover:bg-red-50/40 cursor-pointer">
                        <td className="px-2 py-2 font-bold text-red-700 whitespace-nowrap">{row.r.code}</td>
                        <td className="px-2 py-2 text-slate-800 font-semibold max-w-64 truncate">{row.r.title}</td>
                        <td className="px-2 py-2 text-slate-600 whitespace-nowrap">{row.r.requestorName}</td>
                        <td className="px-2 py-2 text-slate-600 whitespace-nowrap">{holderOf(row.r) || (isOpenRequest(row.r) ? '—' : '')}</td>
                        <td className="px-2 py-2 whitespace-nowrap" onClick={e => e.stopPropagation()}>
                          {moveRequest(row.r) ?? <span className="text-slate-500">{workLabel(row.status)}</span>}
                        </td>
                        <td className="px-2 py-2 text-right">{ageBadge(row.r)}</td>
                      </tr>
                    ) : (
                      <tr key={row.key} onClick={() => setTaskModal({ task: row.t })} className="hover:bg-sky-50/50 cursor-pointer">
                        <td className="px-2 py-2 font-bold text-sky-700 whitespace-nowrap">
                          <ListTodo className="w-3 h-3 inline -mt-0.5 mr-0.5" />
                          Team Task
                        </td>
                        <td className="px-2 py-2 text-slate-800 font-semibold max-w-64 truncate">{row.t.title}</td>
                        <td className="px-2 py-2 text-slate-600 whitespace-nowrap">{row.t.createdByName}</td>
                        <td className="px-2 py-2 text-slate-600 whitespace-nowrap">{row.t.assigneeName ?? '—'}</td>
                        <td className="px-2 py-2 whitespace-nowrap" onClick={e => e.stopPropagation()}>
                          {moveTask(row.t) ?? <span className="text-slate-500">{workLabel(row.status)}</span>}
                        </td>
                        <td className="px-2 py-2 text-right">{dueBadge(row.t)}</td>
                      </tr>
                    )
                  )}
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
              และเมลในโฟลเดอร์ E-Service จะเข้ามาเป็นงานขาเข้าของหน่วยงาน
            </p>
          </div>
        </div>
      )}

      {taskModal && (
        <TeamTaskModal
          departmentId={dept.id}
          task={taskModal.task}
          startStatus={taskModal.status}
          onClose={() => setTaskModal(null)}
        />
      )}
    </div>
  );
};
