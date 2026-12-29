import React, { useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { useApp } from '../context/AppContext';
import { DepartmentId, TeamTask, WorkStatus } from '../types';
import { WORK_COLUMNS, WORK_TONE, taskAssigneeEmails, taskAssigneeNames, workLabel } from '../utils/workBoard';
import { closeOnBackdrop } from './backdrop';
import { askConfirm } from './ConfirmDialog';
import { RichTextEditor, RichTextView } from './RichText';
import { ProgressThread } from './ProgressThread';
import { CalendarDays, FolderKanban, Pencil, Trash2, X } from 'lucide-react';

// Add or change a task on a department's work board: something to do that is not a document.
// A task may belong to a project (the heading it is grouped under) and have several people on it.

interface Props {
  departmentId: DepartmentId;
  /** The task being changed; undefined adds a new one. */
  task?: TeamTask;
  /** Column a new task starts in. */
  startStatus?: WorkStatus;
  /** Project a new task starts in (added from a project heading). */
  startProject?: string;
  onClose: () => void;
}

const input =
  'w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-sm text-slate-800 focus:outline-hidden focus:border-red-500 disabled:bg-slate-50';

export const TeamTaskModal: React.FC<Props> = ({ departmentId, task: givenTask, startStatus = 'todo', startProject = '', onClose }) => {
  const { employees, teamTasks, saveTeamTask, deleteTeamTask, canEditTeamTask, canDeleteTeamTask } = useApp();
  // The task as it stands now (updates written in this pop-up show at once)
  const task = givenTask ? teamTasks.find(t => t.id === givenTask.id) ?? givenTask : undefined;
  const [project, setProject] = useState(task?.project ?? startProject);
  const [title, setTitle] = useState(task?.title ?? '');
  const [note, setNote] = useState(task?.note ?? '');
  const [noteContent, setNoteContent] = useState<JSONContent | undefined>(task?.noteContent);
  const [assignees, setAssignees] = useState<string[]>(task ? taskAssigneeEmails(task) : []);
  const [workStatus, setWorkStatus] = useState<WorkStatus>(task?.workStatus ?? startStatus);
  const [dueDate, setDueDate] = useState(task?.dueDate ?? '');
  const [error, setError] = useState('');
  // An existing task opens to read; แก้ไข switches to the form. A new one starts as the form.
  const [editing, setEditing] = useState(!task);

  const canEdit = !task || canEditTeamTask(task);
  const editable = editing && canEdit;
  const members = employees.filter(e => e.departmentId === departmentId && !e.disabled && e.email);
  // Projects this department already uses, offered while typing
  const projects = [...new Set(teamTasks.filter(t => t.departmentId === departmentId && t.project).map(t => t.project!))].sort((a, b) =>
    a.localeCompare(b, 'th')
  );
  const toggleAssignee = (email: string) =>
    setAssignees(prev => (prev.includes(email) ? prev.filter(e => e !== email) : [...prev, email]));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return setError('กรุณาใส่ Task');
    saveTeamTask(
      { departmentId, project, title, note, noteContent, assigneeEmails: assignees, workStatus, dueDate },
      task?.id,
      true
    );
    onClose();
  };

  const remove = async () => {
    if (!task) return;
    const ok = await askConfirm({
      title: `ลบ Task "${task.title}"?`,
      message: 'ลบแล้วกู้คืนไม่ได้',
      confirmLabel: 'ลบงาน',
      danger: true,
    });
    if (!ok) return;
    deleteTeamTask(task.id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" {...closeOnBackdrop(editing ? () => {} : onClose)}>
      <form onSubmit={submit} className="w-full max-w-2xl bg-white rounded-2xl shadow-xl max-h-[90vh] relative overflow-y-auto overscroll-contain">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-900">{!task ? 'เพิ่ม Task' : editing ? 'แก้ไข Task' : 'Task'}</h2>
          <button type="button" onClick={onClose} aria-label="ปิด" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {task && !editing && (
          <div className="px-5 py-4 space-y-4">
            <div>
              {task.project && (
                <p className="flex items-center gap-1.5 text-xs font-bold text-sky-800">
                  <FolderKanban className="w-4 h-4" />
                  {task.project}
                </p>
              )}
              <h3 className="mt-1 flex items-start gap-2 text-lg font-bold text-slate-900 leading-snug">
                <span title={workLabel(task.workStatus)} aria-label={workLabel(task.workStatus)} className={`mt-2 w-2.5 h-2.5 rounded-full shrink-0 ${WORK_TONE[task.workStatus]}`} />
                {task.title}
              </h3>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                  <span className={`w-2 h-2 rounded-full ${WORK_TONE[task.workStatus]}`} />
                  {workLabel(task.workStatus)}
                </span>
                <span className="text-slate-500">ความคืบหน้า {task.workStatus === 'done' ? 100 : task.progress ?? 0}%</span>
                {task.dueDate && (
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <CalendarDays className="w-3.5 h-3.5" />
                    ครบกำหนด {new Date(task.dueDate + 'T00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                )}
              </div>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1">รายละเอียด</p>
              {task.noteContent ? (
                <RichTextView content={task.noteContent} />
              ) : task.note ? (
                <p className="text-sm text-slate-700 whitespace-pre-line">{task.note}</p>
              ) : (
                <p className="text-sm text-slate-400">ยังไม่มีรายละเอียด</p>
              )}
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1">ผู้รับผิดชอบ</p>
              {taskAssigneeNames(task).length ? (
                <div className="flex flex-wrap gap-1.5">
                  {taskAssigneeNames(task).map(name => (
                    <span key={name} className="px-2.5 py-1 rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
                      {name}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-amber-700 font-semibold">ยังไม่มีผู้รับผิดชอบ</p>
              )}
            </div>
            <div className="pt-3 border-t border-slate-100">
              <ProgressThread updates={task.updates ?? []} target={{ kind: 'task', id: task.id }} canWrite={canEditTeamTask(task)} />
            </div>
            <p className="text-[11px] text-slate-400">
              เพิ่มโดย {task.createdByName} · {task.createdAt}
              {task.updatedByName && task.updatedAt !== task.createdAt && (
                <>
                  {' '}
                  · แก้ล่าสุดโดย {task.updatedByName} · {task.updatedAt}
                </>
              )}
            </p>
          </div>
        )}

        {editing && (
        <div className="px-5 py-4 space-y-4 text-xs">
          {/* The project is the heading the task sits under */}
          <div className="rounded-xl bg-sky-50/70 border border-sky-100 p-3">
            <label htmlFor="task-project" className="flex items-center gap-1.5 font-bold text-sky-800 mb-1.5">
              <FolderKanban className="w-4 h-4" />
              โปรเจกต์
            </label>
            <input
              id="task-project"
              list="task-project-options"
              value={project}
              onChange={e => setProject(e.target.value)}
              disabled={!editable}
              placeholder="เช่น ย้ายระบบเคลม (เว้นว่างได้)"
              className={`${input} text-base font-bold`}
              autoFocus={!task && !startProject}
            />
            <datalist id="task-project-options">
              {projects.map(p => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </div>

          <div>
            <label htmlFor="task-title" className="block font-semibold text-slate-700 mb-1">
              Task <span className="text-rose-600">*</span>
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
              autoFocus={!!task || !!startProject}
            />
          </div>

          <div>
            <span id="task-note-label" className="block font-semibold text-slate-700 mb-1">
              รายละเอียด
            </span>
            {editable ? (
              <RichTextEditor
                initialContent={task?.noteContent}
                initialText={task?.note}
                labelledBy="task-note-label"
                onChange={(json, text) => {
                  setNoteContent(json);
                  setNote(text);
                }}
              />
            ) : task?.noteContent ? (
              <div className="rounded-xl border border-slate-200 px-3 py-2.5">
                <RichTextView content={task.noteContent} />
              </div>
            ) : (
              <p className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-700 whitespace-pre-line">{note || '—'}</p>
            )}
          </div>

          <div>
            <p className="font-semibold text-slate-700 mb-1">
              ผู้รับผิดชอบ <span className="font-normal text-slate-400">(เลือกได้หลายคน)</span>
            </p>
            {members.length === 0 ? (
              <p className="text-slate-400">— หน่วยงานนี้ยังไม่มีพนักงาน —</p>
            ) : (
              <div role="group" aria-label="ผู้รับผิดชอบ" className="flex flex-wrap gap-1.5">
                {members.map(m => {
                  const email = m.email.toLowerCase();
                  const on = assignees.includes(email);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleAssignee(email)}
                      disabled={!editable}
                      aria-pressed={on}
                      className={`px-2.5 py-1 rounded-full border text-xs cursor-pointer disabled:cursor-default ${
                        on
                          ? 'bg-red-50 border-red-300 text-red-700 font-bold'
                          : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      {on ? '✓ ' : ''}
                      {m.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
        )}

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
            <button type="button" onClick={() => (task && editing ? setEditing(false) : onClose())} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">
              {editable ? 'ยกเลิก' : 'ปิด'}
            </button>
            {!editing && canEdit && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                แก้ไข
              </button>
            )}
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
