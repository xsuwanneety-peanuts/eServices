import React from 'react';
import { DocumentRequest } from '../types';
import { stampParts } from '../utils/itRequest';
import { maskAccount, thaiIsoDate, vendorCodeOf, vendorCodeVisible, vendorSigners } from '../utils/vendorMaster';

/**
 * Once every step is done: the result to pass on to the requester and the vendor. The same box in the
 * request window and at the end of the printed form (`print`: its smaller type). Nothing before that.
 */
export const VendorApprovedSummary: React.FC<{ request: DocumentRequest; viewerEmail: string; print?: boolean }> = ({
  request,
  viewerEmail,
  print,
}) => {
  const v = request.vendorMaster;
  if (!v || request.status !== 'approved') return null;
  const signers = vendorSigners(request.steps);
  // The last signature: the Checker on requests made before 2026-12-25, else the head of accounting
  const finished = [signers.checker, signers.approvedBy].find(step => step?.status === 'approved');
  const doneOn = finished ? stampParts(finished.timestamp).date : '';
  const setup = v.review?.setup;
  const from = thaiIsoDate(setup?.effectiveDate) || doneOn;
  const lines = [
    ['ชื่อผู้ขาย', [v.nameTh, v.nameEn].filter(Boolean).join(' / ')],
    ['เลขผู้เสียภาษี / สาขา', [v.taxId, v.branch].filter(Boolean).join(' / ')],
    ['Payment Term', setup?.paymentTerm || v.paymentTerm],
    ['บัญชีรับชำระเงิน', [v.bankName, v.bankAccountNo && maskAccount(v.bankAccountNo), v.currency].filter(Boolean).join(' · ')],
    // A change leaves the status as it was, so there is only the date to tell
    [setup?.status ? 'สถานะ / มีผลตั้งแต่' : 'มีผลตั้งแต่', [setup?.status, from].filter(Boolean).join(' / ')],
  ];
  return (
    <div className={`border-2 border-emerald-600 overflow-hidden bg-white ${print ? 'mt-3 rounded-md' : 'rounded-xl text-sm text-slate-900'}`}>
      <div
        className={`bg-emerald-700 text-white font-bold flex flex-wrap justify-between gap-x-3 ${print ? 'px-2 py-1 text-[12px]' : 'px-4 py-2'}`}
      >
        <span>✓ อนุมัติแล้ว | สรุปข้อมูลผู้ขายสำหรับแจ้งต้นเรื่อง / ผู้ขาย</span>
        <span className={`font-semibold ${print ? 'text-[10px]' : 'text-xs leading-5'}`}>{doneOn && `บันทึกเสร็จ ${doneOn}`}</span>
      </div>
      <div
        className={`grid ${print ? 'px-3 py-2 grid-cols-[130px_1fr] gap-x-2 gap-y-0.5' : 'px-4 py-3 grid-cols-[120px_1fr] sm:grid-cols-[170px_1fr] gap-x-3 gap-y-1.5'}`}
      >
        <span className="text-slate-600">Vendor Code</span>
        <strong className={`tracking-wide ${print ? 'text-[14px]' : 'text-lg leading-6'}`}>
          {(vendorCodeVisible(request, viewerEmail) && vendorCodeOf(v)) || '-'}
        </strong>
        {lines.map(([label, value]) => (
          <React.Fragment key={label}>
            <span className="text-slate-600">{label}</span>
            <strong className="break-words min-w-0">{value || '-'}</strong>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};
