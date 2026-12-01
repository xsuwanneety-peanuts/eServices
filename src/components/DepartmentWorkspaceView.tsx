import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { MenuItemPermission, UserPersona } from '../types';
import { isOfferedForm } from '../utils/forms';
import { ROLE_LABELS } from '../utils/approvers';
import { DEPT_ICONS } from '../utils/departmentIcons';
import { FileText, Inbox, Laptop, Lock, Pencil, Plus, Users } from 'lucide-react';

// หน่วยงาน › one department: the forms it owns, its requests, and who is in its team.

type DeptTab = 'forms' | 'requests' | 'team';

const TABS: { key: DeptTab; label: string; icon: React.ElementType }[] = [
  { key: 'forms', label: 'แบบฟอร์ม', icon: FileText },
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
    menuPermissions,
    offeredForms,
    setFillingFormId,
    setFormBuilder,
    canManageForms,
    canEditForm,
    requests,
    canViewRequest,
    setActiveRequestId,
    employees,
    currentUser,
    isSystemAdmin,
  } = useApp();
  const [tab, setTab] = useState<DeptTab>('forms');

  const dept = departments.find(d => d.id === activeDeptFilter) ?? departments[0];
  // Each department opens on its forms
  useEffect(() => setTab('forms'), [dept?.id]);

  const forms = useMemo(
    () => menuPermissions.filter(f => f.ownerDepartmentId === dept?.id && isOfferedForm(f)),
    [menuPermissions, dept?.id]
  );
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

  const formCard = (form: MenuItemPermission) => {
    const usable = offeredForms.some(f => f.id === form.id);
    return (
      <div key={form.id} className={`${card} p-4 flex items-start gap-3`}>
        <span className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
          <FileText className="w-5 h-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-slate-800 leading-snug">{form.menuName}</p>
          {form.description && <p className="text-xs text-slate-500 mt-0.5">{form.description}</p>}
          <div className="mt-2.5 flex items-center gap-2">
            {usable ? (
              <button
                type="button"
                onClick={() => setFillingFormId(form.id)}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer"
              >
                กรอกแบบฟอร์ม
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                <Lock className="w-3.5 h-3.5" />
                หน่วยงานของคุณยังไม่มีสิทธิ์ใช้แบบฟอร์มนี้
              </span>
            )}
            {canEditForm(form) && (
              <button
                type="button"
                onClick={() => setFormBuilder({ deptId: form.ownerDepartmentId, form })}
                aria-label={`แก้ไขแบบฟอร์ม ${form.menuName}`}
                title="แก้ไขแบบฟอร์ม"
                className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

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

      {tab === 'forms' && (
        <div className="space-y-3">
          {canManageForms(dept.id) && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setFormBuilder({ deptId: dept.id, form: null })}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                สร้างแบบฟอร์มใหม่
              </button>
            </div>
          )}
          {forms.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">{forms.map(formCard)}</div>
          ) : (
            <p className={`${card} p-6 text-center text-xs text-slate-400`}>หน่วยงานนี้ยังไม่มีแบบฟอร์ม</p>
          )}
        </div>
      )}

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
