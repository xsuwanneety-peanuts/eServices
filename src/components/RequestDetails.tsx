import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { DocumentRequest } from '../types';
import { requestDetailSections } from '../utils/requestDetails';
import { Download, FileText, Loader2, Paperclip } from 'lucide-react';
import { downloadRequestFile } from '../utils/requestFiles';
import { isIncidentRequest } from '../utils/incident';

/** What the request says, as labelled fields in titled groups (the same look for every form). */
export const RequestDetails: React.FC<{ request: DocumentRequest }> = ({ request }) => {
  const { currentUser } = useApp();
  const sections = requestDetailSections(request, currentUser.email);
  const attachments = request.attachments ?? [];
  // Already beside the documents they belong to
  const filesShown = sections.some(section => section.documents);
  const [fetching, setFetching] = useState<string | null>(null);
  const [fileError, setFileError] = useState('');
  const download = async (att: (typeof attachments)[number]) => {
    setFileError('');
    setFetching(att.id ?? null);
    try {
      await downloadRequestFile(att);
    } catch {
      setFileError(`ดาวน์โหลด "${att.name}" ไม่สำเร็จ ลองอีกครั้ง`);
    } finally {
      setFetching(null);
    }
  };

  /** One file: a button that downloads it. `named`: with the name of its document in front. */
  const fileButton = (att: (typeof attachments)[number], named: boolean) =>
    att.id ? (
      <button
        type="button"
        onClick={() => download(att)}
        disabled={fetching === att.id}
        title={`ดาวน์โหลด ${att.name}`}
        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white border border-slate-200 text-xs text-slate-700 hover:border-red-300 hover:bg-red-50/40 cursor-pointer disabled:cursor-wait text-left"
      >
        <span className="flex items-center gap-2 min-w-0">
          <Paperclip className="w-3.5 h-3.5 text-red-500 shrink-0" />
          <span className="truncate">
            {named && att.label && <span className="text-slate-500">{att.label}: </span>}
            <span className="font-medium">{att.name}</span>
          </span>
        </span>
        <span className="flex items-center gap-1.5 text-[11px] text-slate-400 shrink-0">
          {att.size}
          {fetching === att.id ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-red-600" />
          ) : (
            <Download className="w-3.5 h-3.5 text-red-600" />
          )}
        </span>
      </button>
    ) : (
      <span
        title="แนบไว้ก่อนมีระบบเก็บไฟล์ จึงมีแค่ชื่อไฟล์"
        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-500"
      >
        <span className="flex items-center gap-2 min-w-0">
          <Paperclip className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="font-medium truncate">{att.name}</span>
        </span>
        <span className="text-[11px] text-slate-400 shrink-0">ชื่อไฟล์เท่านั้น</span>
      </span>
    );

  return (
    <section aria-labelledby="request-details-title" className="rounded-xl border border-slate-200 overflow-hidden">
      <h4
        id="request-details-title"
        className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-sm font-bold text-slate-900 flex items-center gap-1.5"
      >
        <FileText className="w-4 h-4 text-red-600" />
        {isIncidentRequest(request) ? 'รายละเอียดเหตุการณ์' : 'รายละเอียดคำร้อง'}
      </h4>

      <div className="divide-y divide-slate-100">
        {sections.map((section, idx) => (
          <div key={idx} className="px-4 py-3">
            {section.title && (
              <p className="mb-3 pb-1.5 border-b border-red-100 text-[15px] font-bold text-red-700">{section.title}</p>
            )}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 empty:hidden">
              {section.fields.map((f, i) => (
                <div key={i} className={f.wide ? 'sm:col-span-2' : undefined}>
                  {f.label && <dt className="text-[13px] font-semibold text-slate-600">{f.label}</dt>}
                  <dd
                    className={`text-sm text-slate-900 leading-relaxed whitespace-pre-line break-words ${
                      f.label ? 'mt-0.5 font-medium' : ''
                    }`}
                  >
                    {f.value}
                  </dd>
                </div>
              ))}
            </dl>
            {section.documents && (
              <ul className="divide-y divide-slate-100">
                {section.documents.map(doc => (
                  <li key={doc.name} className="py-2 first:pt-0 last:pb-0 grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-x-4 gap-y-1.5 items-start">
                    <span className="sm:pt-1.5 text-sm font-medium text-slate-900 break-words">{doc.name}</span>
                    {doc.files.length > 0 ? (
                      <div className="min-w-0 space-y-1.5">
                        {doc.files.map((att, i) => (
                          <React.Fragment key={att.id ?? i}>{fileButton(att, false)}</React.Fragment>
                        ))}
                      </div>
                    ) : (
                      <span className="sm:pt-1.5 text-xs text-slate-500">ไม่มีไฟล์แนบ</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}

        {!!request.amount && (
          <div className="px-4 py-3">
            <p className="text-[13px] font-semibold text-slate-600">วงเงินงบประมาณ</p>
            <p className="mt-0.5 text-base font-extrabold text-red-700">฿{request.amount.toLocaleString()} บาท</p>
          </div>
        )}

        {attachments.length > 0 && !filesShown && (
          <div className="px-4 py-3">
            <p className="mb-2 text-[13px] font-semibold text-slate-600">เอกสารแนบ ({attachments.length})</p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {attachments.map((att, i) => (
                <li key={att.id ?? i}>
                  {fileButton(att, true)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {fileError && <p className="px-4 py-2 text-xs font-semibold text-rose-600">{fileError}</p>}
      </div>
    </section>
  );
};
