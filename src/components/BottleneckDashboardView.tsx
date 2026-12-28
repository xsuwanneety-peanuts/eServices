import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, FileText, FolderKanban, Inbox, LayoutDashboard, TrendingUp } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DeptIcon } from './DeptIcon';
import { DashboardRequest } from '../types';
import { serverJson } from '../utils/serverApi';
import { bottleneckStats, DeptStat, UNKNOWN_DEPT } from '../utils/dashboardStats';

// แดชบอร์ด: which department open requests are waiting at, and each department's unfinished projects.
// Department level only: no person's name or email is shown here.

const OK_COLOUR = '#257de0';
const LATE_COLOUR = '#ec4647';
const LATE_FILL = `repeating-linear-gradient(135deg, ${LATE_COLOUR} 0 6px, #f37b7c 6px 10px)`;
const UNKNOWN_NAME = 'ไม่ระบุหน่วยงาน';

const fmtDue = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
};

const Kpi: React.FC<{ label: string; value: React.ReactNode; unit?: string; icon: React.ElementType; tone: string }> = ({
  label,
  value,
  unit,
  icon: Icon,
  tone,
}) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-start gap-3 min-w-0">
    <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${tone}`}>
      <Icon className="w-5 h-5" />
    </span>
    <div className="min-w-0">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="text-xl font-bold text-slate-800 truncate">
        {value}
        {unit && <span className="ml-1 text-sm font-medium text-slate-500">{unit}</span>}
      </p>
    </div>
  </div>
);

export const BottleneckDashboardView: React.FC = () => {
  const { teamTasks, departments } = useApp();
  const [requests, setRequests] = useState<DashboardRequest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const stats = useMemo(() => bottleneckStats(requests ?? [], teamTasks), [requests, teamTasks]);
  const [picked, setPicked] = useState<string | null>(null);

  // Company-wide numbers come from their own call: the requests themselves are not sent to everyone here
  useEffect(() => {
    let gone = false;
    const load = () =>
      serverJson<{ requests: DashboardRequest[] }>('GET', '/api/dashboard')
        .then(answer => {
          if (gone) return;
          setRequests(answer.requests);
          setFailed(false);
        })
        .catch(() => !gone && setFailed(true));
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      gone = true;
      window.clearInterval(timer);
    };
  }, [attempt]);

  const nameOf = (id: DeptStat['deptId']) =>
    id === UNKNOWN_DEPT ? UNKNOWN_NAME : departments.find(d => d.id === id)?.nameEn ?? id;
  const selected = stats.rows.find(r => r.deptId === picked) ?? stats.rows[0];
  const maxOpen = Math.max(1, ...stats.rows.map(r => r.open));
  const top = stats.rows[0]?.open ? stats.rows[0] : undefined;

  const heading = (
    <div className="flex items-center gap-2.5">
      <LayoutDashboard className="w-6 h-6 text-red-600" />
      <h1 className="text-xl sm:text-2xl font-bold text-slate-800">แดชบอร์ด</h1>
    </div>
  );
  const failure = failed && (
    <p role="alert" className="flex items-center gap-3 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
      โหลดแดชบอร์ดไม่สำเร็จ
      <button type="button" onClick={() => setAttempt(n => n + 1)} className="font-bold underline cursor-pointer">
        ลองใหม่
      </button>
    </p>
  );
  if (!requests)
    return (
      <div className="space-y-5">
        {heading}
        {failure || <p className="py-10 text-center text-sm text-slate-500">กำลังโหลด…</p>}
      </div>
    );

  return (
    <div className="space-y-5">
      {heading}
      {failure}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label="ค้างทั้งหมด" value={stats.total} unit="คำร้อง" icon={Inbox} tone="bg-sky-50 text-sky-600" />
        <Kpi label="เกินกำหนด" value={<span className="text-red-600">{stats.overdue}</span>} unit="คำร้อง" icon={AlertTriangle} tone="bg-red-50 text-red-600" />
        <Kpi
          label="Task โปรเจกต์ค้าง"
          value={
            <>
              {stats.tasksOpen}
              {stats.tasksOverdue > 0 && <span className="ml-1 text-base text-red-600">({stats.tasksOverdue})</span>}
            </>
          }
          unit="Task"
          icon={FolderKanban}
          tone="bg-amber-50 text-amber-600"
        />
        <Kpi label="คอขวดอันดับ 1" value={top ? nameOf(top.deptId) : '-'} icon={TrendingUp} tone="bg-violet-50 text-violet-600" />
      </div>

      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 mb-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm" style={{ background: OK_COLOUR }} /> ยังไม่เกินกำหนด
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm" style={{ background: LATE_FILL }} /> เกินกำหนด
          </span>
        </div>

        {stats.rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">ไม่มีคำร้องค้าง</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[560px]">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                  <th className="py-2 pr-3 font-medium">หน่วยงาน</th>
                  <th className="py-2 pr-3 font-medium w-[40%]">คำร้องที่ค้าง</th>
                  <th className="py-2 pr-3 font-medium text-right">คำร้องค้าง</th>
                  <th className="py-2 pr-3 font-medium text-right">เกินกำหนด</th>
                  <th className="py-2 font-medium text-right">Task ค้าง</th>
                </tr>
              </thead>
              <tbody>
                {stats.rows.map(row => {
                  const isSel = row.deptId === selected?.deptId;
                  const okPct = ((row.open - row.overdue) / maxOpen) * 100;
                  const latePct = (row.overdue / maxOpen) * 100;
                  return (
                    <tr
                      key={row.deptId}
                      onClick={() => setPicked(row.deptId)}
                      aria-selected={isSel}
                      className={`cursor-pointer border-b border-slate-100 last:border-0 ${
                        isSel ? 'bg-red-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className={`py-2.5 pr-3 border-l-4 pl-2 ${isSel ? 'border-red-600' : 'border-transparent'}`}>
                        <span className="flex items-center gap-2 font-medium text-slate-800">
                          <DeptIcon id={row.deptId === UNKNOWN_DEPT ? undefined : row.deptId} className="w-7 h-7" />
                          <span className="truncate">{nameOf(row.deptId)}</span>
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="h-4 rounded-md bg-slate-100 flex overflow-hidden">
                          <div style={{ width: `${okPct}%`, background: OK_COLOUR }} />
                          <div style={{ width: `${latePct}%`, background: LATE_FILL }} />
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right whitespace-nowrap font-semibold text-slate-800">{row.open}</td>
                      <td
                        className={`py-2.5 pr-3 text-right whitespace-nowrap font-semibold ${
                          row.overdue ? 'text-red-600' : 'text-slate-300'
                        }`}
                      >
                        {row.overdue || '-'}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap text-slate-700">
                        {row.tasksOpen || <span className="text-slate-300">-</span>}
                        {row.tasksOverdue > 0 && <span className="ml-1 text-red-600 font-medium">({row.tasksOverdue})</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selected && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-5">
          <h2 className="flex items-center gap-2.5 text-lg font-bold text-slate-800">
            <DeptIcon id={selected.deptId === UNKNOWN_DEPT ? undefined : selected.deptId} className="w-9 h-9" />
            {nameOf(selected.deptId)}
          </h2>

          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-700 mb-2">
              <FileText className="w-4 h-4 text-slate-500" /> คำร้อง
            </h3>
            {selected.requests.length === 0 ? (
              <p className="px-3 py-4 text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl text-center">
                ไม่มีคำร้องค้าง
              </p>
            ) : (
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {selected.requests.map(r => (
                <li key={r.id} className="px-3 py-2.5 flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-0.5 text-sm">
                  <span className="font-mono text-xs text-slate-500 shrink-0">{r.code}</span>
                  <span className="font-medium text-slate-800 min-w-0 flex-1 truncate">{r.title}</span>
                  <span className="text-xs text-slate-500 truncate sm:max-w-[30%]">{r.step}</span>
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                      r.overdue ? 'bg-red-50 text-red-600' : 'bg-sky-50 text-sky-700'
                    }`}
                  >
                    {r.overdue && <AlertTriangle className="w-3.5 h-3.5" />}
                    {r.overdue ? 'เกินกำหนด' : 'ตามกำหนด'}
                  </span>
                </li>
              ))}
            </ul>
            )}
          </div>

          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-700 mb-2">
              <FolderKanban className="w-4 h-4 text-slate-500" /> งานโปรเจกต์ (Team Tasks)
            </h3>
            {selected.projects.length === 0 ? (
              <p className="px-3 py-4 text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl text-center">
                ไม่มีโปรเจกต์ที่ยังไม่จบ
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-sm min-w-[480px]">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 bg-slate-50 border-b border-slate-200">
                      <th className="px-3 py-2 font-medium">โปรเจกต์</th>
                      <th className="px-3 py-2 font-medium text-right">Task ค้าง</th>
                      <th className="px-3 py-2 font-medium w-[30%]">คืบหน้า</th>
                      <th className="px-3 py-2 font-medium text-right">ครบกำหนด</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.projects.map(p => (
                      <tr key={p.name} className="border-b border-slate-100 last:border-0">
                        <td className="px-3 py-2.5 font-medium text-slate-800">
                          <span className="flex items-center gap-1.5">
                            <FolderKanban className="w-4 h-4 text-amber-500 shrink-0" />
                            {p.name}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap font-semibold text-slate-800">
                          {p.open}
                          {p.overdue > 0 && <span className="ml-1 text-red-600 font-medium">({p.overdue})</span>}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 rounded-full bg-slate-100 overflow-hidden">
                              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${p.percent}%` }} />
                            </div>
                            <span className="text-xs text-slate-600 w-9 text-right">{p.percent}%</span>
                          </div>
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right whitespace-nowrap ${
                            p.late ? 'text-red-600 font-semibold' : 'text-slate-600'
                          }`}
                        >
                          {p.nextDue ? fmtDue(p.nextDue) : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
