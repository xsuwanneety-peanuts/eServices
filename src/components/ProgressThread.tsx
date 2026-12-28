import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { ProgressUpdate } from '../types';
import { timeAgo } from '../utils/workBoard';
import { askConfirm } from './ConfirmDialog';
import { MessageSquare } from 'lucide-react';

// Progress updates on a request or a team task, written like comments inside its pop-up:
// a box to write one (and, for a task, set its %), then the updates, newest first.
// No <form> here: the task pop-up is itself a form, and forms cannot nest.

interface Props {
  updates: ProgressUpdate[];
  target: { kind: 'request' | 'task'; id: string };
  canWrite: boolean;
  /** False on a finished request: what was written stays as it is. */
  canChange?: boolean;
  /** Show lines the system wrote (รับงาน, moved to a column). */
  showSystem?: boolean;
}

const PERCENTS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

export const ProgressThread: React.FC<Props> = ({ updates, target, canWrite, canChange = true, showSystem = true }) => {
  const { addRequestUpdate, addTaskUpdate, canChangeUpdate, changeProgressUpdate, saving } = useApp();
  const [text, setText] = useState('');
  const [percent, setPercent] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  const shown = [...updates].reverse().filter(u => showSystem || !u.system);
  const ready = !!text.trim() || (target.kind === 'task' && percent !== '');
  const save = async () => {
    if (!ready) return;
    if (target.kind === 'request') {
      // Not saved: what was typed stays in the box
      if (!(await addRequestUpdate(target.id, text))) return;
    } else addTaskUpdate(target.id, text, percent === '' ? undefined : Number(percent));
    setText('');
    setPercent('');
  };
  const saveEdit = async () => {
    if (!editing?.text.trim()) return;
    if (await changeProgressUpdate(target, editing.id, editing.text)) setEditing(null);
  };

  return (
    <section className="space-y-3">
      <p className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
        <MessageSquare className="w-4 h-4 text-slate-500" />
        อัปเดตความคืบหน้า
        {shown.length > 0 && <span className="text-xs font-semibold text-slate-400">{shown.length}</span>}
      </p>

      {canWrite && (
        <div className="rounded-xl border border-slate-300 bg-white focus-within:border-red-500">
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => {
              // Enter sends, Shift+Enter adds a line
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void save();
              }
            }}
            rows={2}
            placeholder="เขียนรายละเอียดความคืบหน้าหรือหมายเหตุเพิ่มเติม"
            aria-label="อัปเดตความคืบหน้า"
            className="block w-full resize-none rounded-t-xl px-3 py-2 text-sm text-slate-800 focus:outline-hidden"
          />
          <div className="flex items-center justify-end gap-2 px-2 py-1.5 border-t border-slate-100">
            {target.kind === 'task' && (
              <select
                value={percent}
                onChange={e => setPercent(e.target.value)}
                aria-label="ความคืบหน้า (%)"
                className="px-2 py-1 border border-slate-200 rounded-lg bg-white text-xs text-slate-600"
              >
                <option value="">% คงเดิม</option>
                {PERCENTS.map(p => (
                  <option key={p} value={p}>
                    {p}%
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={save}
              disabled={!ready || saving}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer disabled:opacity-40 disabled:cursor-default"
            >
              บันทึกอัปเดต
            </button>
          </div>
        </div>
      )}

      {shown.length === 0 ? (
        <p className="text-xs text-slate-400">ยังไม่มีอัปเดต</p>
      ) : (
        <ul className="space-y-2.5">
          {shown.map(u => (
            <li key={u.id} className="flex gap-2.5">
              <span
                aria-hidden
                className={`mt-0.5 w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-[11px] font-bold ${
                  u.system ? 'bg-slate-100 text-slate-400' : 'bg-sky-100 text-sky-700'
                }`}
              >
                {u.by.trim().charAt(0).toUpperCase() || '?'}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] text-slate-400">
                  <span className={u.system ? '' : 'font-semibold text-slate-700'}>{u.system ? `${u.by} (ระบบ)` : u.by}</span>
                  {' · '}
                  {timeAgo(u.at)}
                  {u.percent !== undefined && <> · {u.percent}%</>}
                  {u.editedAt && <> · แก้ไขแล้ว</>}
                </p>
                {editing?.id === u.id ? (
                  <div className="mt-1 space-y-1.5">
                    <textarea
                      value={editing.text}
                      onChange={e => setEditing({ id: u.id, text: e.target.value })}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void saveEdit();
                        }
                      }}
                      rows={2}
                      aria-label="แก้ไขอัปเดต"
                      autoFocus
                      className="block w-full resize-none px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-sm focus:outline-hidden focus:border-red-500"
                    />
                    <div className="flex gap-1.5">
                      <button type="button" onClick={saveEdit} className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer">
                        บันทึก
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditing(null)}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:bg-slate-100 cursor-pointer"
                      >
                        ยกเลิก
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className={`text-sm whitespace-pre-line break-words ${u.system ? 'text-slate-500' : 'text-slate-800'}`}>{u.text}</p>
                )}
                {canChange && canChangeUpdate(u) && editing?.id !== u.id && (
                  <span className="inline-flex gap-3 text-[11px] mt-0.5">
                    <button
                      type="button"
                      onClick={() => setEditing({ id: u.id, text: u.text })}
                      className="font-semibold text-slate-400 hover:text-red-700 cursor-pointer"
                    >
                      แก้ไข
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await askConfirm({
                          title: 'ลบอัปเดตนี้?',
                          message: `"${u.text}"\n\nลบแล้วกู้คืนไม่ได้`,
                          confirmLabel: 'ลบอัปเดต',
                          danger: true,
                        });
                        if (ok) changeProgressUpdate(target, u.id, null);
                      }}
                      className="font-semibold text-slate-400 hover:text-rose-700 cursor-pointer"
                    >
                      ลบ
                    </button>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
