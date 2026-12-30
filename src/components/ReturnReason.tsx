import React from 'react';

/** What has to be fixed: goes to the requester when a step with its own form sends the request back. */
export const ReturnReason: React.FC<{ id: string; value: string; onChange: (value: string) => void }> = ({ id, value, onChange }) => (
  <div>
    <label htmlFor={id} className="block font-semibold text-slate-700 mb-1">
      หมายเหตุ / รายการที่ต้องแก้ไข{' '}
      <span className="font-normal text-slate-500">(กรอกเมื่อส่งกลับแก้ไข ผู้ขอเห็นข้อความนี้)</span>
    </label>
    <textarea
      id={id}
      rows={3}
      value={value}
      onChange={e => onChange(e.target.value)}
      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-sm text-slate-800 focus:outline-hidden focus:border-red-500"
    />
  </div>
);

export const RETURN_REASON_MISSING = 'กรุณาเขียนรายการที่ต้องแก้ไขในช่องหมายเหตุ ก่อนส่งกลับ';
