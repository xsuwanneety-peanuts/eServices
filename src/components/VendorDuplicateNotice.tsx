import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { type VendorMatch, type VendorQuery, checkVendor, usable } from '../utils/vendorRegister';

export type VendorCheckState = { matches: VendorMatch[]; state: 'idle' | 'checking' | 'done' | 'failed' };

/**
 * Asks the vendor register shortly after the typing stops. `enabled` false asks nothing.
 * `checkNow` asks at once and shows that answer, so what stops a send is always on screen; when the
 * register does not answer it gives what is known.
 */
export const useVendorMatches = (
  { taxId, branch, nameTh, nameEn }: VendorQuery,
  enabled = true
): VendorCheckState & { checkNow: () => Promise<VendorMatch[]> } => {
  const [result, setResult] = useState<VendorCheckState>({ matches: [], state: 'idle' });
  // Counts the questions: only the answer to the latest one is shown
  const asked = useRef(0);
  const empty = !taxId.trim() && !nameTh.trim() && !nameEn.trim();
  useEffect(() => {
    if (!enabled || empty) {
      setResult({ matches: [], state: 'idle' });
      return;
    }
    // An answer for what was typed before must not replace a newer one
    const mine = ++asked.current;
    setResult(prev => ({ ...prev, state: 'checking' }));
    const timer = setTimeout(() => {
      checkVendor({ taxId, branch, nameTh, nameEn })
        .then(matches => mine === asked.current && setResult({ matches, state: 'done' }))
        .catch(() => mine === asked.current && setResult({ matches: [], state: 'failed' }));
    }, 500);
    return () => {
      asked.current++;
      clearTimeout(timer);
    };
  }, [taxId, branch, nameTh, nameEn, enabled, empty]);
  const checkNow = async () => {
    const mine = ++asked.current;
    try {
      const matches = await checkVendor({ taxId, branch, nameTh, nameEn });
      if (mine === asked.current) setResult({ matches, state: 'done' });
      return matches;
    } catch {
      if (result.state === 'done') return result.matches;
      if (mine === asked.current) setResult({ matches: [], state: 'failed' });
      return [];
    }
  };
  return { ...result, checkNow };
};

const SOURCE = { supplier: 'Supplier', customer: 'Customer' };

/** What the register found. `onUse`: the requester changes that vendor instead, with its data filled in. */
export const VendorDuplicateNotice: React.FC<{
  check: VendorCheckState;
  onUse?: (match: VendorMatch) => void;
  /** That data is on its way. */
  busy?: boolean;
  /** Say so too when nothing was found (reviewers). */
  showClear?: boolean;
  /** A change or suspend request: another entry (the same company as a customer) is no alarm. */
  neutral?: boolean;
  children?: React.ReactNode;
}> = ({ check, onUse, busy, showClear, neutral, children }) => {
  const { matches, state } = check;
  if (state === 'failed')
    return (
      <p className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs text-slate-700">
        <Info className="w-4 h-4 shrink-0" />
        ตรวจกับทะเบียนผู้ค้าเดิมไม่ได้ในขณะนี้ ฝ่ายบัญชีต้องตรวจ Vendor ซ้ำเอง
      </p>
    );
  if (!matches.length)
    return showClear && state === 'done' ? (
      <p className="flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        ไม่พบเลขหรือชื่อที่ตรงกันในทะเบียนผู้ค้าเดิม (บางรายในทะเบียนไม่มีเลขผู้เสียภาษี)
      </p>
    ) : null;
  const exact = !neutral && matches.some(m => m.level === 'exact');
  return (
    <div
      role="status"
      className={`rounded-xl border-2 p-3 text-xs space-y-2 ${
        exact ? 'border-rose-300 bg-rose-50 text-rose-950' : 'border-amber-300 bg-amber-50 text-amber-950'
      }`}
    >
      <p className="font-bold flex items-center gap-1.5">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        {neutral
          ? 'รหัสอื่นในทะเบียนที่เลขหรือชื่อตรงกัน'
          : exact
            ? 'มีผู้ค้ารายนี้ในระบบแล้ว'
            : 'อาจซ้ำกับผู้ค้าในทะเบียน กรุณาตรวจสอบ'}
      </p>
      <ul className="space-y-1.5">
        {matches.map(m => (
          <li key={`${m.source}:${m.code}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <strong>{m.code}</strong>
            <span>{m.name}</span>
            <span className="text-slate-600">
              ({SOURCE[m.source]}
              {m.status && m.status !== 'Active' ? ` · ${m.status}` : ''} ·{' '}
              {m.level === 'exact'
                ? 'เลขและสาขาตรงกัน'
                : m.by === 'taxId'
                  ? `เลขตรงกัน คนละสาขา (${m.branch})`
                  : 'ชื่อตรงกัน'}
              )
            </span>
            {onUse && usable(m, matches) && (
              <button
                type="button"
                onClick={() => onUse(m)}
                disabled={busy}
                className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-100 cursor-pointer disabled:opacity-60"
              >
                {busy ? 'กำลังดึงข้อมูล...' : 'ใช้ข้อมูลเดิม (เปลี่ยนแปลง)'}
              </button>
            )}
          </li>
        ))}
      </ul>
      {children}
    </div>
  );
};
