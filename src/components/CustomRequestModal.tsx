import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { MenuItemPermission } from '../types';
import { resolveStepApprover } from '../utils/approvers';
import { CHECKBOX_SEPARATOR, checkedOptions, isTitleField, nextRequestCodeFor } from '../utils/forms';
import { INCIDENT_FORM_ID, INCIDENT_RECORDER_TITLE } from '../utils/incident';
import { CORPORATE_DEPARTMENTS } from '../data/mockData';
import { HandlerDraft, HandlerSteps, handlersToSteps, newHandler } from './HandlerSteps';
import { DraftNotice, SaveDraftButton, useFormDraft } from './FormDraft';
import { FilePicker, PickedFile } from './FilePicker';
import { AlertTriangle, Send, X } from 'lucide-react';

const handlerLabel = (n: number) => `ผู้ดำเนินการ ${n}`;

/** Fill in and submit a form made in the form builder. */
export const CustomRequestModal: React.FC<{ form: MenuItemPermission; onClose: () => void }> = ({ form, onClose }) => {
  const { workflows, employees, currentUser, requests, createNewRequest, saving } = useApp();
  const workflow = workflows.find(w => w.id === form.workflowId);
  // Every request already has its own title box, so a form field that only asks for the title again is left out
  const fields = (form.fields ?? []).filter(f => !isTitleField(f.label));
  const addsSteps = !!form.requesterAddsSteps;
  const isIncident = form.id === INCIDENT_FORM_ID;
  // Fixed steps whose person the requester fills in: one locked row each, titled as the step
  const pickSteps = (workflow?.steps ?? []).filter(step => step.approverType === 'requester_picks');
  const picking = pickSteps.length > 0;
  const stepLabel = picking ? (n: number) => pickSteps[n - 1]?.title ?? handlerLabel(n) : handlerLabel;

  const draft = useFormDraft<{
    title: string;
    values: Record<string, string>;
    files: Record<string, PickedFile[]>;
    handlers: HandlerDraft[];
  }>(form);
  const [title, setTitle] = useState(draft.restored?.title ?? '');
  const [values, setValues] = useState<Record<string, string>>(draft.restored?.values ?? {});
  // Files picked in "แนบไฟล์" fields, by field id
  const [files, setFiles] = useState<Record<string, PickedFile[]>>(draft.restored?.files ?? {});
  const [handlers, setHandlers] = useState<HandlerDraft[]>(() => {
    const restored = draft.restored?.handlers;
    if (picking) {
      // One row per step; a draft saved before the steps changed keeps only what still lines up
      return pickSteps.map((_, i) => restored?.[i] ?? newHandler());
    }
    return restored ?? (addsSteps ? [newHandler()] : []);
  });
  const [error, setError] = useState('');
  // Files still being saved: sending waits for them
  const [uploading, setUploading] = useState(0);
  const saveDraft = async () => {
    const saved = await draft.save(title, { title, values, files, handlers });
    if (saved) onClose();
  };
  /** A field's answer as text: what was typed, or the names of the files picked. */
  const answerOf = (fieldId: string, type: string) =>
    type === 'file'
      ? (files[fieldId] ?? []).map(f => f.name).join(', ')
      : (values[fieldId] ?? '').trim();

  // The form's own steps, resolved for the person filling it in
  const fixedSteps = (workflow?.steps ?? [])
    .filter(step => step.approverType !== 'requester' && step.approverType !== 'requester_picks')
    .map(step => ({
      key: step.id,
      title: step.title,
      name:
        step.approverType === 'department' && step.approverDepartmentId
          ? `ทีม ${CORPORATE_DEPARTMENTS.find(d => d.id === step.approverDepartmentId)?.nameEn ?? step.approverDepartmentId}`
          : resolveStepApprover(step, currentUser.id, employees)?.name,
    }));

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (uploading > 0) return setError('กำลังบันทึกไฟล์แนบ รอให้เสร็จก่อนแล้วกดส่งอีกครั้ง');
    if (!title.trim()) return setError('กรุณากรอกหัวเรื่อง');
    const missing = fields.find(f => f.required && !answerOf(f.id, f.type));
    if (missing) {
      return setError(
        missing.type === 'file'
          ? `กรุณาแนบไฟล์ "${missing.label}"`
          : missing.type === 'checkbox'
            ? `กรุณาเลือก "${missing.label}" อย่างน้อย 1 ข้อ`
            : `กรุณากรอก "${missing.label}"`
      );
    }
    if (!workflow) return setError('แบบฟอร์มนี้ยังไม่มีขั้นตอนอนุมัติ กรุณาติดต่อผู้ดูแลระบบ');
    if (picking) {
      const missingStep = pickSteps.find((_, i) => !handlers[i]?.employeeId);
      if (missingStep) return setError(`กรุณาเลือก${missingStep.title}`);
    } else if (handlers.some(h => !h.employeeId)) {
      return setError('กรุณาเลือกผู้ดำเนินการให้ครบทุกขั้น หรือลบขั้นที่ไม่ใช้');
    }
    if (!picking && fixedSteps.length === 0 && handlers.length === 0) {
      return setError('กรุณาเพิ่มผู้ดำเนินการอย่างน้อย 1 คน');
    }

    const answers = fields
      .map(f => ({ label: f.label, value: answerOf(f.id, f.type) }))
      .filter(a => a.value);
    // Each file was saved when picked; the request keeps where to find it
    const attachments = fields
      .filter(f => f.type === 'file')
      .flatMap(f => files[f.id] ?? []);
    const sent = await createNewRequest(
      {
        title: title.trim(),
        category: form.menuName,
        // A shared form has no owning department: the request belongs to the requester's own
        departmentId: currentUser.departmentId,
        workflowId: workflow.id,
        itilCategory: form.id === INCIDENT_FORM_ID ? 'incident' : 'service_request',
        formId: form.id,
        answers,
        details: answers.map(a => `${a.label}: ${a.value}`).join('\n'),
        ...(attachments.length ? { attachments } : {}),
      },
      // Picked people fill the form's own steps; otherwise they are steps added after them
      picking ? Object.fromEntries(pickSteps.map((step, i) => [step.id, handlers[i].employeeId])) : {},
      picking ? [] : handlersToSteps(handlers, stepLabel)
    );
    // Refused: the form stays open with what was filled in
    if (!sent) return;
    draft.sent();
    onClose();
  };

  const inputClass =
    'w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-sm text-slate-800 focus:outline-hidden focus:border-red-500';

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-request-title"
    >
      <form
        onSubmit={handleSubmit}
        inert={saving}
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full overflow-hidden flex flex-col max-h-[94vh]"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="custom-request-title" className="text-base font-bold text-slate-900">
              {form.menuName}
            </h2>
            <p className="text-xs text-slate-500">
              เลขที่เอกสารถัดไป{' '}
              <span className="font-mono text-slate-700">
                {nextRequestCodeFor(
                  form,
                  requests.map(r => r.code)
                )}
              </span>
            </p>
            <DraftNotice savedAt={draft.draft?.savedAt} />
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

        <div className="relative flex-1 overflow-y-auto overscroll-contain p-5 space-y-4 text-xs">
          {form.description && (
            <p className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 leading-relaxed whitespace-pre-line">
              {form.description}
            </p>
          )}

          <div>
            <label htmlFor="cr-title" className="block font-semibold text-slate-700 mb-1">
              หัวเรื่อง <span className="text-rose-600">*</span>
            </label>
            <input
              id="cr-title"
              value={title}
              onChange={e => setTitle(e.target.value)}
              // "ขออะไร" doesn't fit an incident record, so it gets no hint
              placeholder={isIncident ? undefined : 'สรุปสั้น ๆ ว่าขออะไร'}
              className={inputClass}
            />
          </div>

          {fields.map(field => {
            const id = `cr-${field.id}`;
            const value = values[field.id] ?? '';
            const set = (v: string) => setValues(prev => ({ ...prev, [field.id]: v }));
            return (
              <div key={field.id}>
                <label
                  {...(field.type === 'checkbox' ? { id } : { htmlFor: id })}
                  className="block font-semibold text-slate-700 mb-1"
                >
                  {field.label} {field.required && <span className="text-rose-600">*</span>}
                  {field.type === 'checkbox' && <span className="font-normal text-slate-500"> (เลือกได้หลายข้อ)</span>}
                </label>
                {field.type === 'checkbox' ? (
                  <div role="group" aria-labelledby={id} className="grid sm:grid-cols-2 gap-x-3 gap-y-1.5">
                    {(field.options ?? []).map(option => {
                      const ticked = checkedOptions(value);
                      const on = ticked.includes(option);
                      return (
                        <label key={option} className="flex items-start gap-2 text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() =>
                              // Kept in the order the form lists them, whatever order they were ticked
                              set(
                                (field.options ?? [])
                                  .filter(o => (o === option ? !on : ticked.includes(o)))
                                  .join(CHECKBOX_SEPARATOR)
                              )
                            }
                            className="mt-0.5 w-3.5 h-3.5 accent-red-600 cursor-pointer"
                          />
                          <span>{option}</span>
                        </label>
                      );
                    })}
                  </div>
                ) : field.type === 'file' ? (
                  <FilePicker
                    id={id}
                    files={files[field.id] ?? []}
                    onChange={list => setFiles(prev => ({ ...prev, [field.id]: list }))}
                    onBusyChange={busy => setUploading(n => Math.max(0, n + (busy ? 1 : -1)))}
                  />
                ) : field.type === 'textarea' ? (
                  <textarea id={id} rows={3} value={value} onChange={e => set(e.target.value)} className={inputClass} />
                ) : field.type === 'select' ? (
                  <select id={id} value={value} onChange={e => set(e.target.value)} className={inputClass}>
                    <option value="">— เลือก —</option>
                    {(field.options ?? []).map(option => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={id}
                    type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                    value={value}
                    onChange={e => set(e.target.value)}
                    className={inputClass}
                  />
                )}
              </div>
            );
          })}

          <HandlerSteps
            handlers={handlers}
            setHandlers={setHandlers}
            fixedSteps={fixedSteps}
            heading={picking ? 'ผู้ดำเนินการแต่ละขั้น' : 'ผู้ดำเนินการ'}
            label={stepLabel}
            inputClass={inputClass}
            allowAdd={addsSteps || picking}
            locked={picking}
            {...(isIncident ? { requesterLabel: INCIDENT_RECORDER_TITLE } : {})}
          />
        </div>

        {/* Above the buttons, outside the scrolling part: why it was not sent is always in view */}
        {error && (
          <p role="alert" className="px-5 py-2.5 border-t border-rose-200 bg-rose-50 flex items-center gap-1.5 text-sm text-rose-700 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </p>
        )}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 sm:px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            ยกเลิก
          </button>
          <SaveDraftButton onClick={saveDraft} />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap bg-red-600 hover:bg-red-700 text-white shadow-xs cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            {isIncident ? 'ส่งบันทึก' : 'ส่งคำร้อง'}
          </button>
        </div>
      </form>
    </div>
  );
};
