import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { DepartmentId, FormFieldType, MenuItemPermission, StepApproverType } from '../types';
import { APPROVER_TYPE_LABELS } from '../utils/approvers';
import {
  CustomFormInput,
  DEFAULT_DOC_PREFIX,
  FIELD_TYPE_LABELS,
  FormAudience,
  isTitleField,
  isValidDocPrefix,
  newId,
  requestNumbering,
} from '../utils/forms';
import { AlertTriangle, ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { askConfirm } from './ConfirmDialog';

type FieldDraft = CustomFormInput['fields'][number] & { optionsText: string };
type StepDraft = CustomFormInput['steps'][number];

const FIELD_TYPES: FormFieldType[] = ['text', 'textarea', 'number', 'date', 'select', 'checkbox', 'file'];
const hasOptions = (type: FormFieldType) => type === 'select' || type === 'checkbox';
const APPROVER_TYPES: StepApproverType[] = ['reports_to', 'reports_to_2', 'employee'];

const move = <T,>(list: T[], index: number, delta: number): T[] => {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
};

/** Create or edit a shared form (one with no owning department) for the แบบฟอร์ม menu. */
export const FormBuilderModal: React.FC<{
  deptId: DepartmentId;
  form: MenuItemPermission | null;
  onClose: () => void;
}> = ({ deptId, form, onClose }) => {
  const { departments, employees, workflows, currentUser, saveCustomForm, deleteCustomForm, isAdminLogin } = useApp();
  // "Own department" is that of the signed-in account, whoever made the form
  const ownDeptId = currentUser.departmentId;
  const dept = departments.find(d => d.id === ownDeptId);
  const isNew = form === null;
  const workflow = form?.workflowId ? workflows.find(w => w.id === form.workflowId) : undefined;

  const allowedCount = form ? departments.filter(d => form.allowedDepartments[d.id]).length : 0;
  const initialAudience: FormAudience = !form
    ? 'all'
    : allowedCount === departments.length
      ? 'all'
      : allowedCount === 1 && form.allowedDepartments[ownDeptId]
        ? 'own'
        : 'custom';

  const [name, setName] = useState(form?.menuName ?? '');
  // The department that owns the form (its page lists it); admins may pick any, others own theirs
  const [ownerDept, setOwnerDept] = useState<DepartmentId>(form?.ownerDepartmentId ?? deptId);
  const [description, setDescription] = useState(form?.description ?? '');
  const [docPrefix, setDocPrefix] = useState(form?.docPrefix ?? '');
  // Set once: changing it later would split one form's requests over two number series
  const prefixLocked = !!form?.docPrefix;
  const [audience, setAudience] = useState<FormAudience>(initialAudience);
  const [requesterAddsSteps, setRequesterAddsSteps] = useState(!!form?.requesterAddsSteps);
  const [fields, setFields] = useState<FieldDraft[]>(
    form?.fields?.map(f => ({ ...f, optionsText: (f.options ?? []).join(', ') })) ?? [
      { id: newId('field'), label: 'รายละเอียด', type: 'textarea', required: true, optionsText: '' },
    ]
  );
  const [steps, setSteps] = useState<StepDraft[]>(
    workflow?.steps
      .filter(s => s.approverType !== 'requester')
      .map(s => ({ id: s.id, title: s.title, approverType: s.approverType, approverEmployeeId: s.approverEmployeeId })) ?? [
      { id: newId('step'), title: 'หัวหน้างานต้นสังกัด', approverType: 'reports_to' },
    ]
  );
  const [error, setError] = useState('');

  const updateField = (id: string, patch: Partial<FieldDraft>) =>
    setFields(prev => prev.map(f => (f.id === id ? { ...f, ...patch } : f)));
  const updateStep = (id: string, patch: Partial<StepDraft>) =>
    setSteps(prev => prev.map(s => (s.id === id ? { ...s, ...patch } : s)));

  const handleSave = () => {
    if (!name.trim()) return setError('กรุณาตั้งชื่อแบบฟอร์ม');
    const prefix = docPrefix.trim();
    if (isNew && !prefix) return setError('กรุณาระบุคำนำหน้าเลขที่เอกสาร');
    if (prefix && !prefixLocked && !isValidDocPrefix(prefix)) {
      return setError('คำนำหน้าเลขที่เอกสารใช้ได้เฉพาะตัวอักษรอังกฤษและตัวเลข 2–12 ตัว และต้องขึ้นต้นด้วยตัวอักษร');
    }
    if (fields.length === 0) return setError('แบบฟอร์มต้องมีช่องข้อมูลอย่างน้อย 1 ช่อง');
    if (fields.some(f => !f.label.trim())) return setError('กรุณาตั้งชื่อช่องข้อมูลให้ครบทุกช่อง');
    const titleField = fields.find(f => isTitleField(f.label));
    if (titleField) {
      return setError(`ไม่ต้องเพิ่มช่อง "${titleField.label.trim()}" เพราะทุกคำร้องมีช่องหัวเรื่องให้อยู่แล้ว กรุณาลบช่องนี้ออก`);
    }
    const options = (f: FieldDraft) =>
      f.optionsText
        .split(',')
        .map(o => o.trim())
        .filter(Boolean);
    if (fields.some(f => hasOptions(f.type) && options(f).length === 0)) {
      return setError('ช่องแบบตัวเลือกต้องมีตัวเลือกอย่างน้อย 1 รายการ (คั่นด้วยจุลภาค)');
    }
    if (steps.length === 0 && !requesterAddsSteps) {
      return setError('ต้องมีขั้นตอนอนุมัติอย่างน้อย 1 ขั้น หรือเปิดให้ผู้ยื่นเพิ่มผู้ดำเนินการเอง');
    }
    if (steps.some(s => !s.title.trim())) return setError('กรุณาตั้งชื่อขั้นตอนอนุมัติให้ครบ');
    if (steps.some(s => s.approverType === 'employee' && !s.approverEmployeeId)) {
      return setError('กรุณาเลือกพนักงานผู้อนุมัติให้ครบ');
    }

    saveCustomForm(
      ownerDept,
      {
        name: name.trim(),
        description: description.trim(),
        audience,
        docPrefix: prefix,
        requesterAddsSteps,
        fields: fields.map(({ optionsText, ...f }) => ({
          ...f,
          label: f.label.trim(),
          options: hasOptions(f.type) ? options({ ...f, optionsText }) : undefined,
        })),
        steps: steps.map(s => ({
          ...s,
          title: s.title.trim(),
          approverEmployeeId: s.approverType === 'employee' ? s.approverEmployeeId : undefined,
        })),
      },
      form?.id
    );
    onClose();
  };

  const handleDelete = async () => {
    if (!form) return;
    if (
      await askConfirm({
        title: `ลบแบบฟอร์ม "${form.menuName}"?`,
        message: 'คำร้องที่ยื่นไปแล้วยังอยู่ แต่จะยื่นแบบฟอร์มนี้ใหม่ไม่ได้อีก',
        confirmLabel: 'ลบแบบฟอร์ม',
        danger: true,
      })
    ) {
      deleteCustomForm(form.id);
      onClose();
    }
  };

  const inputClass =
    'w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-sm text-slate-800 focus:outline-hidden focus:border-red-500';
  const iconButton = 'p-1 rounded text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer';

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="form-builder-title"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden flex flex-col max-h-[94vh]">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id="form-builder-title" className="text-base font-bold text-slate-900">
              {isNew ? 'สร้างแบบฟอร์มใหม่' : 'แก้ไขแบบฟอร์ม'}
            </h2>
            <p className="text-xs text-slate-500 truncate">
              หน่วยงานเจ้าของ: {departments.find(d => d.id === ownerDept)?.nameEn ?? ownerDept}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิด"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative flex-1 overflow-y-auto overscroll-contain p-5 space-y-6 text-xs">
          {/* Basics */}
          <section className="space-y-3">
            {isAdminLogin && (
              <div>
                <label htmlFor="fb-owner" className="block font-semibold text-slate-700 mb-1">
                  หน่วยงานเจ้าของแบบฟอร์ม
                </label>
                <select id="fb-owner" value={ownerDept} onChange={e => setOwnerDept(e.target.value as DepartmentId)} className={inputClass}>
                  {departments.map(d => (
                    <option key={d.id} value={d.id}>
                      {d.nameEn}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-slate-500">ผู้ดูแลระบบเลือกได้ พนักงานทั่วไปสร้างได้เฉพาะของหน่วยงานตัวเอง</p>
              </div>
            )}
            <div>
              <label htmlFor="fb-name" className="block font-semibold text-slate-700 mb-1">
                ชื่อแบบฟอร์ม
              </label>
              <input
                id="fb-name"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="เช่น ขอใช้รถส่วนกลาง"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="fb-desc" className="block font-semibold text-slate-700 mb-1">
                คำอธิบาย (ไม่บังคับ)
              </label>
              <textarea
                id="fb-desc"
                rows={2}
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="แบบฟอร์มนี้ใช้ทำอะไร ต้องเตรียมอะไร"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="fb-prefix" className="block font-semibold text-slate-700 mb-1">
                คำนำหน้าเลขที่เอกสาร {isNew && <span className="text-rose-600">*</span>}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="fb-prefix"
                  value={docPrefix}
                  onChange={e => setDocPrefix(e.target.value)}
                  placeholder={isNew ? 'เช่น Ticket' : DEFAULT_DOC_PREFIX}
                  maxLength={12}
                  disabled={prefixLocked}
                  className={`${inputClass} max-w-40 font-mono disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed`}
                />
                <span className="text-slate-500">
                  เลขที่จะออกเป็น{' '}
                  <span className="font-mono text-slate-800">
                    {(() => {
                      // The standard forms (and Ticket) have fixed numbers: show the real format
                      const { prefix, digits } = requestNumbering({
                        template: form?.template,
                        docPrefix: docPrefix.trim(),
                      });
                      return `${prefix || DEFAULT_DOC_PREFIX}-${new Date().getFullYear()}-${'1'.padStart(digits, '0')}`;
                    })()}
                  </span>{' '}
                  นับลำดับแยกตามคำนำหน้าและปี
                </span>
              </div>
              <p className="mt-1 text-slate-500">
                {prefixLocked
                  ? 'ตั้งไว้แล้ว เปลี่ยนไม่ได้'
                  : isNew
                    ? 'ตั้งได้ครั้งเดียว บันทึกแล้วเปลี่ยนไม่ได้'
                    : 'แบบฟอร์มนี้ยังไม่ได้ตั้ง (ใช้ REQ อยู่) ตั้งได้ครั้งเดียว บันทึกแล้วเปลี่ยนไม่ได้'}
              </p>
            </div>
          </section>

          {/* Fields */}
          <section>
            <h3 className="text-sm font-bold text-slate-900">ช่องข้อมูลที่ผู้ยื่นต้องกรอก</h3>
            <p className="text-slate-500 mb-3">ระบบมีช่อง "หัวเรื่อง" ให้อยู่แล้ว เพิ่มเฉพาะข้อมูลที่หน่วยงานต้องการ</p>
            <div className="space-y-2.5">
              {fields.map((field, index) => (
                <div key={field.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-red-100 text-red-700 text-[11px] font-bold flex items-center justify-center shrink-0">
                      {index + 1}
                    </span>
                    <input
                      value={field.label}
                      onChange={e => updateField(field.id, { label: e.target.value })}
                      placeholder="ชื่อช่อง เช่น วันที่ต้องการใช้"
                      aria-label={`ชื่อช่องที่ ${index + 1}`}
                      className={inputClass}
                    />
                    <button
                      type="button"
                      onClick={() => setFields(prev => move(prev, index, -1))}
                      disabled={index === 0}
                      title="เลื่อนขึ้น"
                      className={iconButton}
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setFields(prev => move(prev, index, 1))}
                      disabled={index === fields.length - 1}
                      title="เลื่อนลง"
                      className={iconButton}
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setFields(prev => prev.filter(f => f.id !== field.id))}
                      title="ลบช่องนี้"
                      className="p-1 rounded text-red-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pl-7">
                    <select
                      value={field.type}
                      onChange={e => updateField(field.id, { type: e.target.value as FormFieldType })}
                      aria-label="ชนิดข้อมูล"
                      className="px-2 py-1 border border-slate-300 rounded-lg bg-white text-xs text-slate-700 focus:outline-hidden focus:border-red-500"
                    >
                      {FIELD_TYPES.map(type => (
                        <option key={type} value={type}>
                          {FIELD_TYPE_LABELS[type]}
                        </option>
                      ))}
                    </select>
                    <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={field.required}
                        onChange={e => updateField(field.id, { required: e.target.checked })}
                        className="w-3.5 h-3.5 rounded border-slate-300 text-red-600 cursor-pointer"
                      />
                      บังคับกรอก
                    </label>
                  </div>
                  {hasOptions(field.type) && (
                    <div className="pl-7">
                      <input
                        value={field.optionsText}
                        onChange={e => updateField(field.id, { optionsText: e.target.value })}
                        placeholder="ตัวเลือก คั่นด้วยจุลภาค เช่น เช้า, บ่าย, ทั้งวัน"
                        aria-label="ตัวเลือก"
                        className={inputClass}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                setFields(prev => [
                  ...prev,
                  { id: newId('field'), label: '', type: 'text', required: false, optionsText: '' },
                ])
              }
              className="mt-2.5 w-full py-2 rounded-xl border border-dashed border-red-300 text-red-700 bg-red-50/40 hover:bg-red-50 font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              เพิ่มช่องข้อมูล
            </button>
          </section>

          {/* Approval steps */}
          <section>
            <h3 className="text-sm font-bold text-slate-900">ขั้นตอนอนุมัติ</h3>
            <p className="text-slate-500 mb-3">
              ผู้อนุมัติดึงจาก Employee Directory — ระบบส่งอีเมลขออนุมัติตามลำดับนี้หลังผู้ยื่นส่งคำร้อง
            </p>
            <div className="space-y-2.5">
              {steps.map((step, index) => (
                <div key={step.id} className="p-3 rounded-xl border border-slate-200 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-slate-400 shrink-0 w-12">ขั้นที่ {index + 1}</span>
                    <input
                      value={step.title}
                      onChange={e => updateStep(step.id, { title: e.target.value })}
                      placeholder="ชื่อขั้นตอน เช่น หัวหน้าฝ่ายธุรการ"
                      aria-label={`ชื่อขั้นตอนที่ ${index + 1}`}
                      className={inputClass}
                    />
                    <button
                      type="button"
                      onClick={() => setSteps(prev => move(prev, index, -1))}
                      disabled={index === 0}
                      title="เลื่อนขึ้น"
                      className={iconButton}
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSteps(prev => move(prev, index, 1))}
                      disabled={index === steps.length - 1}
                      title="เลื่อนลง"
                      className={iconButton}
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSteps(prev => prev.filter(s => s.id !== step.id))}
                      title="ลบขั้นตอนนี้"
                      className="p-1 rounded text-red-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:pl-14">
                    <select
                      value={step.approverType}
                      onChange={e => {
                        const approverType = e.target.value as StepApproverType;
                        updateStep(step.id, {
                          approverType,
                          approverEmployeeId: approverType === 'employee' ? step.approverEmployeeId : undefined,
                        });
                      }}
                      aria-label="ผู้อนุมัติ"
                      className={inputClass}
                    >
                      {APPROVER_TYPES.map(type => (
                        <option key={type} value={type}>
                          {APPROVER_TYPE_LABELS[type]}
                        </option>
                      ))}
                    </select>
                    {step.approverType === 'employee' && (
                      <select
                        value={step.approverEmployeeId ?? ''}
                        onChange={e => updateStep(step.id, { approverEmployeeId: e.target.value || undefined })}
                        aria-label="พนักงานผู้อนุมัติ"
                        className={inputClass}
                      >
                        <option value="">— เลือกพนักงาน —</option>
                        {/* Switched-off people are not offered; one already chosen stays listed, marked */}
                        {employees
                          .filter(person => !person.disabled || person.id === step.approverEmployeeId)
                          .map(person => (
                            <option key={person.id} value={person.id}>
                              {person.name} — {person.position}
                              {person.disabled ? ' (ปิดการใช้งาน)' : ''}
                            </option>
                          ))}
                      </select>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSteps(prev => [...prev, { id: newId('step'), title: '', approverType: 'reports_to' }])}
              className="mt-2.5 w-full py-2 rounded-xl border border-dashed border-red-300 text-red-700 bg-red-50/40 hover:bg-red-50 font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              เพิ่มขั้นตอนอนุมัติ
            </button>
            <label className="mt-3 flex items-start gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50/60 cursor-pointer">
              <input
                type="checkbox"
                checked={requesterAddsSteps}
                onChange={e => setRequesterAddsSteps(e.target.checked)}
                className="mt-0.5 w-3.5 h-3.5 rounded border-slate-300 text-red-600 cursor-pointer"
              />
              <span>
                <span className="block font-semibold text-slate-800">ให้ผู้ยื่นเพิ่มผู้ดำเนินการเองตอนกรอก</span>
                <span className="block text-slate-500">
                  ผู้ยื่นเลือกพนักงานจากหน่วยงานใดก็ได้ กี่คนก็ได้ ตามลำดับที่ต้องการ ต่อท้ายขั้นตอนข้างบน
                  (ถ้าไม่ต้องการขั้นตอนตายตัว ลบขั้นตอนข้างบนออกได้)
                </span>
              </span>
            </label>
          </section>

          {/* Audience */}
          <section>
            <h3 className="text-sm font-bold text-slate-900 mb-2">ใครยื่นแบบฟอร์มนี้ได้</h3>
            <div className="space-y-1.5">
              {(
                [
                  ['all', 'ทุกหน่วยงาน'],
                  ['own', `เฉพาะหน่วยงานของตัวเอง (${dept?.nameEn ?? currentUser.departmentName})`],
                  ...(initialAudience === 'custom' ? [['custom', 'ตามที่ตั้งไว้ในหน้าสิทธิ์เข้าถึง']] : []),
                ] as [FormAudience, string][]
              ).map(([value, label]) => (
                <label key={value} className="flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="fb-audience"
                    value={value}
                    checked={audience === value}
                    onChange={() => setAudience(value)}
                    className="w-3.5 h-3.5 text-red-600 cursor-pointer"
                  />
                  {label}
                </label>
              ))}
            </div>
          </section>
        </div>

        {/* Above the buttons, outside the scrolling part: why it was not sent is always in view */}
        {error && (
          <p role="alert" className="px-5 py-2.5 border-t border-rose-200 bg-rose-50 flex items-center gap-1.5 text-sm text-rose-700 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </p>
        )}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          {!isNew ? (
            <button
              type="button"
              onClick={handleDelete}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:text-rose-800 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              ลบแบบฟอร์ม
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white shadow-xs cursor-pointer"
            >
              {isNew ? 'สร้างแบบฟอร์ม' : 'บันทึก'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
