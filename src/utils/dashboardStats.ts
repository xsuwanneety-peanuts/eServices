import type { DepartmentId, DocumentRequest, TeamTask, UserPersona } from '../types';
import { ageOf, departmentsByEmail, isOpenRequest, parseStamp } from './workBoard';

// แดชบอร์ด: where open work is waiting, counted by department (never by person).
// A request waits at the department of its current step; the wait is counted from when it
// reached that step. Team Tasks are shown per department as their unfinished projects.

export const UNKNOWN_DEPT = 'unknown';
export const NO_PROJECT = 'ไม่มีโปรเจกต์';

export type DeptRequestRow = { id: string; code: string; title: string; step: string; days: number; overdue: boolean };
export type DeptProjectRow = { name: string; open: number; overdue: number; percent: number; nextDue?: string; late: boolean };
export type DeptStat = {
  deptId: DepartmentId | typeof UNKNOWN_DEPT;
  /** Open requests waiting at this department, and how many of them are past their SLA. */
  open: number;
  overdue: number;
  /** Unfinished Team Tasks of this department, and how many are past their due date. */
  tasksOpen: number;
  tasksOverdue: number;
  requests: DeptRequestRow[];
  projects: DeptProjectRow[];
};
export type BottleneckStats = { total: number; overdue: number; tasksOpen: number; tasksOverdue: number; rows: DeptStat[] };

const DAY_MS = 86_400_000;
const todayKey = (now: Date) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const average = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Days since the request reached its current step (0 when the time is unknown). */
const daysAtStep = (r: DocumentRequest, now: Date) => {
  const since = parseStamp(r.steps[r.currentStepIndex - 1]?.timestamp) ?? parseStamp(r.createdAt);
  return since ? Math.max(0, (now.getTime() - since.getTime()) / DAY_MS) : 0;
};

/** A department's unfinished projects: tasks not done, grouped by project. */
const projectsOf = (tasks: TeamTask[], today: string): DeptProjectRow[] => {
  const groups = new Map<string, TeamTask[]>();
  tasks.forEach(t => {
    const name = t.project?.trim() || NO_PROJECT;
    groups.set(name, [...(groups.get(name) ?? []), t]);
  });
  return [...groups.entries()]
    .map(([name, all]) => {
      const open = all.filter(t => t.workStatus !== 'done');
      const nextDue = open.map(t => t.dueDate).filter((d): d is string => !!d).sort()[0];
      return {
        name,
        open: open.length,
        overdue: open.filter(t => t.dueDate && t.dueDate < today).length,
        percent: Math.round(average(all.map(t => (t.workStatus === 'done' ? 100 : t.progress ?? 0)))),
        nextDue,
        late: !!nextDue && nextDue < today,
      };
    })
    .filter(p => p.open > 0)
    .sort((a, b) => (a.name === NO_PROJECT ? 1 : b.name === NO_PROJECT ? -1 : b.open - a.open));
};

export const bottleneckStats = (
  requests: DocumentRequest[],
  teamTasks: TeamTask[],
  employees: UserPersona[],
  now = new Date()
): BottleneckStats => {
  const deptOf = departmentsByEmail(employees);
  const today = todayKey(now);
  const byDept = new Map<DeptStat['deptId'], DeptRequestRow[]>();

  // Departments with unfinished Team Tasks show up even when no request waits there
  teamTasks.forEach(t => {
    if (t.workStatus !== 'done' && !byDept.has(t.departmentId)) byDept.set(t.departmentId, []);
  });

  requests.filter(isOpenRequest).forEach(r => {
    const step = r.steps[r.currentStepIndex];
    const dept = step?.approverDepartmentId ?? deptOf.get((step?.approverEmail ?? '').toLowerCase()) ?? UNKNOWN_DEPT;
    const row: DeptRequestRow = {
      id: r.id,
      code: r.code,
      title: r.title,
      step: step?.stepTitle ?? '',
      days: daysAtStep(r, now),
      overdue: ageOf(r, now).overdue,
    };
    byDept.set(dept, [...(byDept.get(dept) ?? []), row]);
  });

  const rows: DeptStat[] = [...byDept.entries()]
    .map(([deptId, list]) => {
      const projects = deptId === UNKNOWN_DEPT ? [] : projectsOf(teamTasks.filter(t => t.departmentId === deptId), today);
      return {
        deptId,
        open: list.length,
        overdue: list.filter(x => x.overdue).length,
        tasksOpen: projects.reduce((n, p) => n + p.open, 0),
        tasksOverdue: projects.reduce((n, p) => n + p.overdue, 0),
        // overdue first, then the one waiting longest
        requests: [...list].sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.days - a.days),
        projects,
      };
    })
    .sort((a, b) => b.open - a.open || b.overdue - a.overdue || b.tasksOpen - a.tasksOpen);

  const all = rows.flatMap(x => x.requests);
  return {
    total: all.length,
    overdue: all.filter(x => x.overdue).length,
    tasksOpen: rows.reduce((n, x) => n + x.tasksOpen, 0),
    tasksOverdue: rows.reduce((n, x) => n + x.tasksOverdue, 0),
    rows,
  };
};
