import React, { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { DocumentRequest, RequestHistoryRow } from '../types';
import { serverJson } from '../utils/serverApi';

// Every round of a request as the server recorded it: a step signed again after a return only
// shows its latest result above, here the earlier ones stay. Loaded when asked for.

const RESULT: Record<RequestHistoryRow['action'], { label: string; tone: string }> = {
  submit: { label: 'ส่งคำร้อง', tone: 'bg-slate-100 text-slate-700' },
  approve: { label: 'อนุมัติ', tone: 'bg-emerald-100 text-emerald-800' },
  return: { label: 'ตีกลับ', tone: 'bg-rose-100 text-rose-800' },
  return_to_step: { label: 'ส่งกลับผู้บันทึก', tone: 'bg-rose-100 text-rose-800' },
  decline: { label: 'ไม่อนุมัติ', tone: 'bg-rose-100 text-rose-800' },
  forward: { label: 'ส่งต่อ', tone: 'bg-indigo-100 text-indigo-800' },
  resubmit: { label: 'ส่งใหม่', tone: 'bg-slate-100 text-slate-700' },
  refused: { label: 'ถูกปฏิเสธ', tone: 'bg-amber-100 text-amber-900' },
};
const REFUSED_WHY: Record<string, string> = {
  decided: 'ขั้นนี้มีผลแล้ว',
  not_yours: 'ขั้นนี้ไม่ได้รอคนนี้',
  self: 'ผู้ขอทำขั้นของคำร้องตัวเอง',
  duty: 'คนบันทึกกับคนอนุมัติเป็นคนเดียวกัน',
  closed: 'คำร้องปิดแล้ว',
};

/** What was written with it; for a refused try ("approve: decided"), what was tried and why it was refused. */
const noteOf = (h: RequestHistoryRow) => {
  if (h.action !== 'refused') return h.comment;
  const [tried, why] = h.comment.split(': ');
  return `พยายาม${RESULT[tried as RequestHistoryRow['action']]?.label ?? tried} · ${REFUSED_WHY[why] ?? why}`;
};

export const RequestHistory: React.FC<{ request: DocumentRequest }> = ({ request }) => {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<RequestHistoryRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // A new result while it is open is read too
  const state = `${request.status}:${request.currentStepIndex}:${request.updatedAt}`;

  useEffect(() => {
    if (!open) return;
    let gone = false;
    serverJson<{ rows: RequestHistoryRow[] }>('GET', `/api/requests/${encodeURIComponent(request.id)}/history`)
      .then(answer => {
        if (gone) return;
        setRows(answer.rows);
        setFailed(false);
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
  }, [open, request.id, state, attempt]);

  const rounds = [...new Set((rows ?? []).map(h => h.round))];
  return (
    <div className="mt-4">
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
      >
        <History className="w-3.5 h-3.5" />
        ประวัติทุกรอบ
      </button>
      {open && (
        <div className="mt-3 space-y-3 text-xs">
          {failed ? (
            <p className="flex items-center gap-2 text-rose-700">
              โหลดประวัติไม่สำเร็จ
              <button type="button" onClick={() => setAttempt(n => n + 1)} className="font-bold underline cursor-pointer">
                ลองใหม่
              </button>
            </p>
          ) : rows === null ? (
            <p className="text-slate-500">กำลังโหลด…</p>
          ) : rows.length === 0 ? (
            <p className="text-slate-500">คำร้องนี้ส่งก่อนเริ่มเก็บประวัติทุกรอบ ดูผลล่าสุดของแต่ละขั้นด้านบน</p>
          ) : (
            <>
              {rows.some(h => h.imported) && (
                <p className="text-slate-500">ส่วนที่เกิดก่อนเริ่มเก็บประวัติทุกรอบ มีเฉพาะผลล่าสุดของแต่ละขั้น</p>
              )}
              {rounds.map(round => (
                <section key={round} className="rounded-xl border border-slate-200">
                  <h5 className="px-3 py-2 font-bold text-slate-800 bg-slate-50 rounded-t-xl border-b border-slate-200">รอบที่ {round}</h5>
                  <ul className="divide-y divide-slate-100">
                    {rows
                      .filter(h => h.round === round)
                      .map(h => (
                        <li key={h.id} className="px-3 py-2 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${RESULT[h.action]?.tone ?? ''}`}>
                              {RESULT[h.action]?.label ?? h.action}
                            </span>
                            <span className="font-semibold text-slate-800">{h.stepTitle}</span>
                            <span className="ml-auto text-[11px] text-slate-500">{h.at}</span>
                          </div>
                          <p className="text-slate-600">
                            {h.byName}
                            {h.action === 'forward' && h.record?.toName ? ` → ${h.record.toName}` : ''}
                          </p>
                          {noteOf(h) && <p className="text-slate-700 whitespace-pre-line break-words">{noteOf(h)}</p>}
                        </li>
                      ))}
                  </ul>
                </section>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
};
