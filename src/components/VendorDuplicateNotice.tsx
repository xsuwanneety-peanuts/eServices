import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { type VendorMatch, type VendorQuery, checkVendor } from '../utils/vendorRegister';

export type VendorCheckState = { matches: VendorMatch[]; state: 'idle' | 'checking' | 'done' | 'failed' };

/** Asks the vendor register shortly after the typing stops. `enabled` false asks nothing. */
export const useVendorMatches = ({ taxId, branch, nameTh, nameEn }: VendorQuery, enabled = true): VendorCheckState => {
  const [result, setResult] = useState<VendorCheckState>({ matches: [], state: 'idle' });
  const empty = !taxId.trim() && !nameTh.trim() && !nameEn.trim();
  useEffect(() => {
    if (!enabled || empty) {
      setResult({ matches: [], state: 'idle' });
      return;
    }
    // An answer for what was typed before must not replace a newer one
    let current = true;
    setResult(prev => ({ ...prev, state: 'checking' }));
    const timer = setTimeout(() => {
      checkVendor({ taxId, branch, nameTh, nameEn })
        .then(matches => current && setResult({ matches, state: 'done' }))
        .catch(() => current && setResult({ matches: [], state: 'failed' }));
    }, 500);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [taxId, branch, nameTh, nameEn, enabled, empty]);
  return result;
};

const SOURCE = { supplier: 'Supplier', customer: 'Customer' };

/** What the register found. `onUseCode`: the requester switches to "เปลี่ยนแปลง" with that supplier code. */
export const VendorDuplicateNotice: React.FC<{
  check: VendorCheckState;
  onUseCode?: (code: string) => void;
  /** Say so too when nothing was found (reviewers). */
  showClear?: boolean;
  children?: React.ReactNode;
}> = ({ check, onUseCode, showClear, children }) => {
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
  const exact = matches.some(m => m.level === 'exact');
  return (
    <div
      role="status"
      className={`rounded-xl border-2 p-3 text-xs space-y-2 ${
        exact ? 'border-rose-300 bg-rose-50 text-rose-950' : 'border-amber-300 bg-amber-50 text-amber-950'
      }`}
    >
      <p className="font-bold flex items-center gap-1.5">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        {exact ? 'มีผู้ค้ารายนี้ในทะเบียนแล้ว' : 'อาจซ้ำกับผู้ค้าในทะเบียน กรุณาตรวจสอบ'}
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
            {onUseCode && m.source === 'supplier' && (
              <button
                type="button"
                onClick={() => onUseCode(m.code)}
                className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-100 cursor-pointer"
              >
                ใช้ "เปลี่ยนแปลง" กับรหัสนี้
              </button>
            )}
          </li>
        ))}
      </ul>
      {children}
    </div>
  );
};
