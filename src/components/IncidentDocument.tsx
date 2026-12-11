import React, { forwardRef } from 'react';
import { DocumentRequest } from '../types';
import { COMPANY_NAME_TH, stampParts } from '../utils/itRequest';
import { INCIDENT_FIELDS, INCIDENT_KINDS, INCIDENT_RECORDER_TITLE, incidentAnswer } from '../utils/incident';
import { checkedOptions } from '../utils/forms';
import companyLogo from '../assets/company-logo.png';

// A4 at 96 dpi, the same width the other printed forms use
const A4_WIDTH_PX = 794;

interface IncidentDocumentProps {
  request: DocumentRequest;
  /** Lay out at full A4 width regardless of the screen (used for the PDF copy). */
  forExport?: boolean;
}

/** yyyy-mm-dd as dd/mm/yyyy in the Buddhist era; anything else as typed. */
const beDate = (iso: string) => {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${Number(m[1]) + 543}` : iso;
};

/** IT Incident Report as printed: logo header, the incident, then who recorded, fixed and approved it. */
export const IncidentDocument = forwardRef<HTMLDivElement, IncidentDocumentProps>(({ request, forExport = false }, ref) => {
  const answer = (label: string) => incidentAnswer(request, label);
  const issued = stampParts(request.createdAt);
  const border = 'border border-slate-900';
  const head = 'bg-slate-100 font-bold px-2 py-1 border-b border-slate-900';
  const files = (request.attachments ?? []).map(f => f.name).join(', ');

  const Row: React.FC<{ label: string; value?: string; children?: React.ReactNode }> = ({ label, value, children }) => (
    <div className="flex border-b border-slate-900 last:border-b-0">
      <p className="w-[28%] shrink-0 px-2 py-1.5 font-semibold border-r border-slate-900">{label}</p>
      <div className="flex-1 px-2 py-1.5 whitespace-pre-wrap break-words">{children ?? (value || '-')}</div>
    </div>
  );

  // Every kind of problem with the ticked ones marked, as on a paper form; a kind no longer
  // on the list (or picked before the list became tick boxes) still shows, ticked
  const ticked = checkedOptions(answer(INCIDENT_FIELDS.kind));
  const kinds = [...INCIDENT_KINDS, ...ticked.filter(k => !INCIDENT_KINDS.includes(k))];

  // Every step after the person who recorded it, in order
  const recorder = request.steps[0];
  const reviewers = request.steps.slice(1);

  return (
    <div
      ref={ref}
      className={`${forExport ? 'p-10' : 'p-4 sm:p-8 overflow-y-auto'} font-sans bg-white text-slate-900 text-[12px] leading-snug space-y-4`}
      style={forExport ? { width: A4_WIDTH_PX } : undefined}
    >
      {/* Title block */}
      <div className={`${border} flex items-stretch`}>
        <div className="w-[18%] flex items-center justify-center p-2 border-r border-slate-900">
          <img src={companyLogo} alt="Jaymart Insurance" className="w-14 h-14 object-contain" />
        </div>
        <div className="flex-1 flex flex-col items-center justify-center p-2 text-center">
          <p className="text-lg font-bold tracking-wide">IT INCIDENT REPORT</p>
          <p className="text-sm font-semibold">บันทึกเหตุขัดข้องระบบไอที</p>
        </div>
        <div className="w-[32%] border-l border-slate-900">
          <p className="px-2 py-1 border-b border-slate-900">
            Doc NO. <span className="font-semibold">{request.code}</span>
          </p>
          <p className="px-2 py-1 border-b border-slate-900">
            วันที่บันทึก {issued.date} {issued.time && `เวลา ${issued.time} น.`}
          </p>
          <p className="px-2 py-1">{COMPANY_NAME_TH}</p>
        </div>
      </div>

      {/* The incident */}
      <div className={border}>
        <p className={head}>1. ข้อมูลเหตุการณ์</p>
        <Row label="หัวเรื่อง" value={request.title} />
        <Row label={INCIDENT_FIELDS.system} value={answer(INCIDENT_FIELDS.system)} />
        <Row label={INCIDENT_FIELDS.kind}>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 whitespace-normal">
            {kinds.map(kind => (
              <span key={kind} className="flex items-start gap-1.5">
                <span className="mt-[2px] inline-flex items-center justify-center w-3 h-3 shrink-0 border border-slate-900 text-[9px] leading-none font-bold">
                  {ticked.includes(kind) ? '✓' : ''}
                </span>
                {kind}
              </span>
            ))}
          </div>
        </Row>
        <Row label={INCIDENT_FIELDS.impactLevel} value={answer(INCIDENT_FIELDS.impactLevel)} />
        <Row
          label="วันเวลาที่เกิดเหตุ"
          value={[beDate(answer(INCIDENT_FIELDS.date)), answer(INCIDENT_FIELDS.time) && `เวลา ${answer(INCIDENT_FIELDS.time)} น.`]
            .filter(Boolean)
            .join(' ')}
        />
      </div>

      <div className={border}>
        <p className={head}>2. รายละเอียดและผลกระทบ</p>
        <Row label={INCIDENT_FIELDS.description} value={answer(INCIDENT_FIELDS.description)} />
        <Row label={INCIDENT_FIELDS.impact} value={answer(INCIDENT_FIELDS.impact)} />
      </div>

      <div className={border}>
        <p className={head}>3. สาเหตุและการแก้ไข</p>
        <Row label={INCIDENT_FIELDS.cause} value={answer(INCIDENT_FIELDS.cause)} />
        <Row label={INCIDENT_FIELDS.fix} value={answer(INCIDENT_FIELDS.fix)} />
        <Row label="ไฟล์แนบ" value={files} />
      </div>

      {/* Signatures */}
      <div className={`${border} grid`} style={{ gridTemplateColumns: `repeat(${1 + reviewers.length}, minmax(0, 1fr))` }}>
        {[recorder, ...reviewers].map((step, i) => {
          const signed = step?.status === 'approved' || i === 0;
          const when = stampParts(i === 0 ? request.createdAt : step?.timestamp);
          return (
            <div key={i} className={`p-3 text-center space-y-1 ${i > 0 ? 'border-l border-slate-900' : ''}`}>
              <p className="font-semibold">{i === 0 ? INCIDENT_RECORDER_TITLE : step?.stepTitle}</p>
              <p className="pt-3 border-b border-dotted border-slate-500 min-h-[1.5rem] font-semibold">
                {signed ? `✓ ${i === 0 ? request.requestorName : step?.approverName}` : ''}
              </p>
              <p className="text-[11px]">{i === 0 ? request.requestorDepartment : step?.approverRole}</p>
              <p className="text-[11px]">วันที่ {signed ? when.date : '........................'}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
});
IncidentDocument.displayName = 'IncidentDocument';
