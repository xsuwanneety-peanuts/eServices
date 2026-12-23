import React from 'react';
import { useApp } from '../context/AppContext';
import { useAuth } from './AuthGate';
import { FlaskConical, RotateCcw } from 'lucide-react';

/**
 * Local development only (rendered when DEV_ACT_AS is true, left out of every build): pick an
 * employee to test as. Everything then behaves as that person; the server still sees your account.
 */
export const DevActAsBar: React.FC = () => {
  const { devActAs, employees, departments } = useApp();
  const { user } = useAuth();
  if (!devActAs.allowed) return null;
  const acting = devActAs.actingAs;
  const deptName = (id: string) => departments.find(d => d.id === id)?.nameTh ?? id;
  const people = employees
    .filter(e => !e.disabled)
    .slice()
    .sort((a, b) => deptName(a.departmentId).localeCompare(deptName(b.departmentId), 'th') || a.name.localeCompare(b.name, 'th'));

  return (
    <div
      className={`shrink-0 px-3 sm:px-6 py-1.5 flex flex-wrap items-center gap-2 text-xs border-b ${
        acting ? 'bg-amber-300 border-amber-500 text-amber-950' : 'bg-amber-50 border-amber-200 text-amber-900'
      }`}
    >
      <FlaskConical className="w-4 h-4 shrink-0" />
      <span className="font-bold">ทดสอบในชื่อ (DEV):</span>
      <select
        aria-label="ทดสอบในชื่อพนักงาน"
        value={acting?.id ?? ''}
        onChange={e => devActAs.set(e.target.value)}
        className="px-2 py-1 rounded-lg border border-amber-500 bg-white text-slate-800 max-w-[22rem]"
      >
        <option value="">ตัวเอง ({user.email})</option>
        {people.map(e => (
          <option key={e.id} value={e.id}>
            {e.name} — {deptName(e.departmentId)} · {e.position}
            {e.role === 'system_admin' ? ' (ผู้ดูแลระบบ)' : ''}
          </option>
        ))}
      </select>
      {acting && (
        <>
          <span className="hidden sm:inline">
            ระบบทำงานเหมือน <strong>{acting.name}</strong> ({acting.email}) · ใช้เฉพาะ npm run dev
          </span>
          <button
            type="button"
            onClick={() => devActAs.set('')}
            className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/70 hover:bg-white font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            กลับเป็นตัวเอง
          </button>
        </>
      )}
    </div>
  );
};
