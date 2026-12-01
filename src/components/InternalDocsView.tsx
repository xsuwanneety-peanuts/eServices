import React from 'react';
import { useApp } from '../context/AppContext';
import { MenuItemPermission } from '../types';
import { FileText, Pencil, Plus } from 'lucide-react';

// Knowledge › เอกสารภายใน: every form this person may fill in, and สร้างแบบฟอร์มใหม่.

const card = 'bg-white rounded-2xl border border-slate-200/90 shadow-xs';

export const InternalDocsView: React.FC = () => {
  const { offeredForms, departments, setFillingFormId, setFormBuilder, canManageForms, canEditForm, currentUser } =
    useApp();
  const deptName = (form: MenuItemPermission) => departments.find(d => d.id === form.ownerDepartmentId)?.nameEn;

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

      {offeredForms.length === 0 ? (
        <p className={`${card} p-6 text-center text-xs text-slate-400`}>ยังไม่มีแบบฟอร์มที่คุณใช้ได้</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {offeredForms.map(form => (
            <div key={form.id} className={`${card} p-4 flex items-start gap-3 hover:border-red-200 transition-colors`}>
              <button
                type="button"
                onClick={() => setFillingFormId(form.id)}
                className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer group"
              >
                <span className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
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
          ))}
        </div>
      )}
    </div>
  );
};
