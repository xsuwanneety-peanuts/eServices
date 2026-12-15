import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { DepartmentId, MenuItemPermission } from '../types';
import { DEPT_ICONS, DEPT_TONES } from '../utils/departmentIcons';
import { DeptIcon } from './DeptIcon';
import { FileText, Pencil, Plus, Search, X } from 'lucide-react';

// Knowledge › เอกสารภายใน: every form this person may fill in, and สร้างแบบฟอร์มใหม่.

const card = 'bg-white rounded-2xl border border-slate-200/90 shadow-xs';
const chip = (on: boolean) =>
  `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
    on ? 'bg-red-600 border-red-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-red-200 hover:text-red-700'
  }`;

export const InternalDocsView: React.FC = () => {
  const { offeredForms, departments, setFillingFormId, setFormBuilder, canManageForms, canEditForm, currentUser } =
    useApp();
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState<DepartmentId | 'all'>('all');

  const deptName = (form: MenuItemPermission) => departments.find(d => d.id === form.ownerDepartmentId)?.nameEn;

  // Only the departments that own at least one of these forms get a chip
  const ownerDepts = useMemo(
    () => departments.filter(d => offeredForms.some(f => f.ownerDepartmentId === d.id)),
    [departments, offeredForms]
  );

  const q = query.trim().toLowerCase();
  const shown = offeredForms.filter(
    f =>
      (deptFilter === 'all' || f.ownerDepartmentId === deptFilter) &&
      (!q || [f.menuName, f.description, deptName(f)].some(s => s?.toLowerCase().includes(q)))
  );

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900">เอกสารภายใน</h1>
          <p className="text-xs sm:text-sm text-slate-500">เลือกแบบฟอร์มเพื่อกรอกและส่งคำร้อง</p>
        </div>
        {canManageForms(currentUser.departmentId) && (
          <button
            type="button"
            onClick={() => setFormBuilder({ deptId: currentUser.departmentId, form: null })}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            สร้างแบบฟอร์มใหม่
          </button>
        )}
      </div>

      {offeredForms.length > 0 && (
        <div className="space-y-3">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="ค้นหาแบบฟอร์ม"
              aria-label="ค้นหาแบบฟอร์ม"
              className="w-full pl-9 pr-9 py-2 border border-slate-300 rounded-xl bg-white text-sm text-slate-800 focus:outline-hidden focus:border-red-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="ล้างคำค้นหา"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {ownerDepts.length > 1 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="กรองตามหน่วยงาน">
              <button type="button" onClick={() => setDeptFilter('all')} aria-pressed={deptFilter === 'all'} className={chip(deptFilter === 'all')}>
                ทั้งหมด ({offeredForms.length})
              </button>
              {ownerDepts.map(d => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDeptFilter(d.id)}
                  aria-pressed={deptFilter === d.id}
                  title={d.nameTh}
                  className={`${chip(deptFilter === d.id)} pl-1.5`}
                >
                  {/* The same picture as in the หน่วยงาน menu */}
                  <DeptIcon id={d.id} className="w-5 h-5" />
                  {d.nameEn} ({offeredForms.filter(f => f.ownerDepartmentId === d.id).length})
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {offeredForms.length === 0 ? (
        <p className={`${card} p-6 text-center text-xs text-slate-400`}>ยังไม่มีแบบฟอร์มที่คุณใช้ได้</p>
      ) : shown.length === 0 ? (
        <p className={`${card} p-6 text-center text-xs text-slate-400`}>ไม่พบแบบฟอร์มที่ตรงกับการค้นหา</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {shown.map(form => {
            const owner = form.ownerDepartmentId as DepartmentId | undefined;
            const Icon = (owner && DEPT_ICONS[owner]) || FileText;
            const tone = (owner && DEPT_TONES[owner]) || 'bg-red-50 text-red-600';
            return (
              <div key={form.id} className={`${card} p-4 flex items-start gap-3 hover:border-red-200 transition-colors`}>
                <button
                  type="button"
                  onClick={() => setFillingFormId(form.id)}
                  className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer group"
                >
                  <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${tone}`}>
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-slate-800 leading-snug group-hover:text-red-700">
                      {form.menuName}
                    </span>
                    {form.description && <span className="block text-xs text-slate-500 mt-0.5">{form.description}</span>}
                    {deptName(form) && <span className="block text-[11px] text-slate-400 mt-1">{deptName(form)}</span>}
                  </span>
                </button>
                {canEditForm(form) && (
                  <button
                    type="button"
                    onClick={() => setFormBuilder({ deptId: form.ownerDepartmentId, form })}
                    aria-label={`แก้ไขแบบฟอร์ม ${form.menuName}`}
                    title="แก้ไขแบบฟอร์ม"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
