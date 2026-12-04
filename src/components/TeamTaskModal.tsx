import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { DepartmentId, TeamTask, WorkStatus } from '../types';
import { WORK_COLUMNS } from '../utils/workBoard';
import { closeOnBackdrop } from './backdrop';
import { askConfirm } from './ConfirmDialog';
import { Trash2, X } from 'lucide-react';

// Add or change a task on a department's work board: something to do that is not a document.

interface Props {
  departmentId: DepartmentId;
  /** The task being changed; undefined adds a new one. */
  task?: TeamTask;
  /** Column a new task starts in. */
  startStatus?: WorkStatus;
  onClose: () => void;
}

const input =
  'w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-sm text-slate-800 focus:outline-hidden focus:border-red-500 disabled:bg-slate-50';

export const TeamTaskModal: React.FC<Props> = ({ departmentId, task, startStatus = 'todo', onClose }) => {
  const { employees, teamTasks, saveTeamTask, deleteTeamTask, canEditTeamTask, canDeleteTeamTask } = useApp();
  const [title, setTitle] = useState(task?.title ?? '');
  const [note, setNote] = useState(task?.note ?? '');
  const [project, setProject] = useState(task?.project ?? '');
  const [assigneeEmail, setAssigneeEmail] = useState(task?.assigneeEmail ?? '');
  const [workStatus, setWorkStatus] = useState<WorkStatus>(task?.workStatus ?? startStatus);
  const [dueDate, setDueDate] = useState(task?.dueDate ?? '');
  const [error, setError] = useState('');

  const editable = !task || canEditTeamTask(task);
  const members = employees.filter(e => e.departmentId === departmentId && !e.disabled && e.email);
  // Projects this department already uses, offered while typing
  const projects = [...new Set(teamTasks.filter(t => t.departmentId === departmentId && t.project).map(t => t.project!))].sort((a, b) =>
    a.localeCompare(b, 'th')
  );

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return setError('กรุณาใส่ชื่องาน');
    saveTeamTask({ departmentId, title, project, note, assigneeEmail, workStatus, dueDate }, task?.id);
    onClose();
  };

  const remove = async () => {
    if (!task) return;
    const ok = await askConfirm({
      title: `ลบงาน "${task.title}"?`,
      message: 'ลบแล้วกู้คืนไม่ได้',
      confirmLabel: 'ลบงาน',
      danger: true,
    });
    if (!ok) return;
    deleteTeamTask(task.id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" {...closeOnBackdrop(onClose)}>
      <form onSubmit={submit} className="w-full max-w-lg bg-white rounded-2xl shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-900">{task ? 'งาน' : 'เพิ่มงาน'}</h2>
          <button type="button" onClick={onClose} aria-label="ปิด" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3 text-xs">
          <div>
            <label htmlFor="task-title" className="block font-semibold text-slate-700 mb-1">
              ชื่องาน <span className="text-rose-600">*</span>
            </label>
            <input
              id="task-title"
              value={title}
              onChange={e => {
                setTitle(e.target.value);
                setError('');
              }}
              disabled={!editable}
              placeholder="เช่น โทรตามเอกสารเคลมลูกค้า ก"
              className={input}
              autoFocus
            />
          </div>
          <div>
            <label htmlFor="task-project" className="block font-semibold text-slate-700 mb-1">
              โปรเจกต์
            </label>
            <input
              id="task-project"
              list="task-project-options"
              value={project}
              onChange={e => setProject(e.target.value)}
              disabled={!editable}
              placeholder="เช่น ย้ายระบบเคลม (เว้นว่างได้)"
              className={input}
            />
            <datalist id="task-project-options">
              {projects.map(p => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </div>
          <div>
            <label htmlFor="task-note" className="block font-semibold text-slate-700 mb-1">
              รายละเอียด
            </label>
            <textarea
              id="task-note"
              value={note}
              onChange={e => setNote(e.target.value)}
              disabled={!editable}
              rows={4}
              className={input}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="task-assignee" className="block font-semibold text-slate-700 mb-1">
                ผู้รับผิดชอบ
              </label>
              <select
                id="task-assignee"
                value={assigneeEmail}
                onChange={e => setAssigneeEmail(e.target.value)}
                disabled={!editable}
                className={input}
              >
                <option value="">— ยังไม่มี —</option>
                {members.map(m => (
                  <option key={m.id} value={m.email.toLowerCase()}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="task-due" className="block font-semibold text-slate-700 mb-1">
                ครบกำหนด
              </label>
              <input
                id="task-due"
                type="date"
                value={dueDate}
                onChange={e => setDueDate(e.target.value)}
                disabled={!editable}
                className={input}
              />
            </div>
          </div>
          <div>
            <label htmlFor="task-status" className="block font-semibold text-slate-700 mb-1">
              สถานะ
            </label>
            <select
              id="task-status"
              value={workStatus}
              onChange={e => setWorkStatus(e.target.value as WorkStatus)}
              disabled={!editable}
              className={input}
            >
              {WORK_COLUMNS.map(c => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          {task && (
            <p className="text-[11px] text-slate-400">
              เพิ่มโดย {task.createdByName} · {task.createdAt}
              {task.updatedByName && task.updatedAt !== task.createdAt && (
                <>
                  {' '}
                  · แก้ล่าสุดโดย {task.updatedByName} · {task.updatedAt}
                </>
              )}
            </p>
          )}
          {error && <p className="text-rose-600 font-semibold">{error}</p>}
        </div>

        <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-slate-100">
          {task && canDeleteTeamTask(task) ? (
            <button
              type="button"
              onClick={remove}
              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-800 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              ลบงาน
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">
              {editable ? 'ยกเลิก' : 'ปิด'}
            </button>
            {editable && (
              <button type="submit" className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer">
                บันทึก
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};
