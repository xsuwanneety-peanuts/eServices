import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { UserPersona } from '../types';
import { ROLE_LABELS } from '../utils/approvers';
import { DEPT_ICONS } from '../utils/departmentIcons';
import { Inbox, Laptop, Users } from 'lucide-react';

// หน่วยงาน › one department: its requests, and who is in its team. Forms are filled in from
// the เอกสารภายใน menu.

type DeptTab = 'requests' | 'team';

const TABS: { key: DeptTab; label: string; icon: React.ElementType }[] = [
  { key: 'requests', label: 'คำร้องของหน่วยงาน', icon: Inbox },
  { key: 'team', label: 'จัดการทีม', icon: Users },
];

const card = 'bg-white rounded-2xl border border-slate-200/90 shadow-xs';

/** People with nobody above them in the department come first, then by position in the chain. */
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

export const DepartmentWorkspaceView: React.FC = () => {
  const {
    activeDeptFilter,
    departments,
    requests,
    canViewRequest,
    setActiveRequestId,
    employees,
    currentUser,
    isSystemAdmin,
  } = useApp();
  const [tab, setTab] = useState<DeptTab>('requests');

  const dept = departments.find(d => d.id === activeDeptFilter) ?? departments[0];
  // Each department opens on its requests
  useEffect(() => setTab('requests'), [dept?.id]);

  const deptRequests = useMemo(
    () => requests.filter(r => r.departmentId === dept?.id && canViewRequest(r)),
    [requests, dept?.id, canViewRequest]
  );
  const members = useMemo(() => teamOrder(employees.filter(e => e.departmentId === dept?.id)), [employees, dept?.id]);

  if (!dept) return null;
  const Icon = DEPT_ICONS[dept.id] || Laptop;
  const activeCount = members.filter(m => !m.disabled).length;
  const isOwnDept = currentUser.departmentId === dept.id;
  const nameOf = (id?: string) => employees.find(e => e.id === id)?.name;

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex items-center gap-3">
        <span className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
          <Icon className="w-6 h-6" />
        </span>
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 leading-tight">{dept.nameEn}</h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {dept.nameTh} · {activeCount} คน
          </p>
        </div>
      </div>

      <div className="flex gap-1 border-b border-slate-200 overflow-x-auto overflow-y-hidden">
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
            </button>
          );
        })}
      </div>

      {tab === 'requests' && (
        <div className={`${card} p-2 sm:p-3`}>
          {!isOwnDept && !isSystemAdmin && (
            <p className="px-2 pb-2 text-[11px] text-slate-400">แสดงเฉพาะคำร้องที่เกี่ยวกับคุณ</p>
          )}
          {deptRequests.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-400">ยังไม่มีคำร้อง</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {deptRequests.map(r => {
                const step = r.steps[r.currentStepIndex];
                const pending = r.status === 'pending' || r.status === 'in_review';
                const approved = r.status === 'approved';
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setActiveRequestId(r.id)}
                    className="w-full px-2 py-2.5 rounded-xl hover:bg-red-50/40 text-left flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <span className="min-w-0">
                      <span className="block text-[11px] font-bold text-red-700">{r.code}</span>
                      <span className="block text-sm font-semibold text-slate-800 truncate">{r.title}</span>
                      <span className="block text-xs text-slate-400 truncate">
                        {r.requestorName} · {r.createdAt.split(' ')[0]}
                        {pending && step && <span className="text-amber-700"> · {step.stepTitle}</span>}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 text-xs font-bold px-2.5 py-1 rounded-full ${
                        approved
                          ? 'bg-emerald-100 text-emerald-800'
                          : pending
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {approved ? 'อนุมัติแล้ว' : pending ? 'รอตรวจสอบ' : 'ตีกลับ'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'team' && (
        <div className={`${card} p-2 sm:p-3`}>
          {members.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-400">ยังไม่มีพนักงานในหน่วยงานนี้</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {members.map(m => {
                const boss = nameOf(m.reportsToId);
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
      )}
    </div>
  );
};
