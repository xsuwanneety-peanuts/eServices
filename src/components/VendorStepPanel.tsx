import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { VendorDuplicateNotice, useVendorMatches } from './VendorDuplicateNotice';
import { otherMatches } from '../utils/vendorRegister';
import { DocumentRequest, VendorCheckResult, VendorHeadResult, VendorMasterData, VendorReview, VendorSetup } from '../types';
import {
  VENDOR_CHECKS,
  VENDOR_CHECK_RESULTS,
  VENDOR_SETUP_FIELDS,
  checkResultLabel,
  VENDOR_COMPLIANCE_NATURES,
  complianceLabel,
  vendorComplianceError,
  thaiIsoDate,
  vendorCodeOf,
  vendorDutyConflict,
  vendorHeadCheckError,
  vendorHeadCheckItems,
  vendorHeadReturnReason,
  vendorSummaryLines,
} from '../utils/vendorMaster';
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  ClipboardCheck,
  Database,
  ShieldAlert,
  ShieldCheck,
  Undo2,
  XCircle,
} from 'lucide-react';

const inputClass =
  'w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-sm text-slate-800 focus:outline-hidden focus:border-red-500';
const labelClass = 'block font-semibold text-slate-700 mb-1';
const primaryButton =
  'w-full sm:flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold text-xs sm:text-sm shadow-xs flex items-center justify-center gap-2 cursor-pointer';
const returnButton =
  'w-full sm:w-auto py-2.5 px-4 rounded-xl bg-white hover:bg-rose-50 hover:text-rose-700 text-slate-700 font-semibold text-xs border border-slate-300 cursor-pointer inline-flex items-center justify-center gap-1.5';

const today = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const ErrorLine: React.FC<{ message: string }> = ({ message }) =>
  message ? (
    <p role="alert" className="flex items-center gap-1.5 text-rose-700 font-semibold">
      <AlertTriangle className="w-4 h-4 shrink-0" />
      {message}
    </p>
  ) : null;

const Panel: React.FC<{ icon: React.ReactNode; title: string; children: React.ReactNode }> = ({ icon, title, children }) => {
  const { currentUser, saving } = useApp();
  return (
    <div inert={saving} className="p-4 rounded-xl border-2 border-red-200 bg-red-50/30 space-y-4 text-xs inert:opacity-60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-red-950 flex items-center gap-1.5">
          {icon}
          {title}
        </span>
        <span className="text-[11px] text-red-800">
          ผู้ดำเนินการ: <strong>{currentUser.name}</strong>
        </span>
      </div>
      {children}
    </div>
  );
};

/** Who the vendor is (type, name, ID), for the step that comes before Accounting's checks. */
const VendorSummary: React.FC<{ request: DocumentRequest }> = ({ request }) => {
  const v = request.vendorMaster!;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1 text-slate-700">
      {vendorSummaryLines(v).map(line => (
        <p key={line.label}>
          {line.label}: <strong>{line.value}</strong>
        </p>
      ))}
    </div>
  );
};

/** Slide 11: the requester's head ticks each item ครบ / ไม่ครบ; any ไม่ครบ means send it back. */
const HeadCheckForm: React.FC<{ request: DocumentRequest }> = ({ request }) => {
  const { approveRequest, rejectRequest } = useApp();
  const items = vendorHeadCheckItems(request.vendorMaster!);
  const saved = request.vendorMaster!.headCheck;
  const [results, setResults] = useState<Record<string, VendorHeadResult>>(() => ({
    ...(saved?.results ?? {}),
    ...Object.fromEntries(items.filter(i => i.fixed).map(i => [i.key, 'na' as const])),
  }));
  const [remark, setRemark] = useState(saved?.remark ?? '');
  const [error, setError] = useState('');
  const problem = vendorHeadCheckError(items, results);
  const handleApprove = () => {
    if (problem) return setError(problem);
    approveRequest(request.id, 'ตรวจข้อมูลและเอกสารครบ ส่งต่อ Compliance', undefined, {
      headCheck: { results, remark: remark.trim() },
    });
  };
  // The head sends it back from here, so the ticks and the remark go with it (not the generic box)
  const handleReturn = () => {
    const reason = vendorHeadReturnReason(items, results, remark);
    if (!reason) return setError('กรุณาเลือกข้อที่ไม่ครบ หรือระบุหมายเหตุ / รายการที่ต้องแก้ไข');
    rejectRequest(request.id, reason, { headCheck: { results, remark: remark.trim() } });
  };
  const choice = (key: string, value: VendorHeadResult, label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={results[key] === value}
      onClick={() => {
        setResults(prev => ({ ...prev, [key]: value }));
        setError('');
      }}
      className={`px-2.5 h-8 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
        results[key] === value
          ? value === 'incomplete'
            ? 'bg-rose-600 border-rose-600 text-white'
            : 'bg-red-600 border-red-600 text-white'
          : 'bg-white border-slate-300 text-slate-600 hover:border-red-400'
      }`}
    >
      {label}
    </button>
  );
  return (
    <Panel icon={<ClipboardCheck className="w-4 h-4 text-red-600" />} title="05 ผู้อนุมัติตรวจ (หัวหน้าแผนก)">
      <VendorSummary request={request} />
      <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
        {items.map(item => (
          <div key={item.key} className="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-slate-800">{item.label}</span>
            {item.fixed ? (
              <span className="text-slate-500 font-semibold">ไม่เกี่ยวข้อง</span>
            ) : (
              <div className="flex gap-1.5 shrink-0" role="radiogroup" aria-label={item.label}>
                {choice(item.key, 'complete', 'ครบ')}
                {choice(item.key, 'incomplete', 'ไม่ครบ')}
              </div>
            )}
          </div>
        ))}
      </div>
      <div>
        <label htmlFor="vh-remark" className={labelClass}>
          หมายเหตุ / รายการที่ต้องแก้ไข
        </label>
        <textarea id="vh-remark" rows={2} value={remark} onChange={e => setRemark(e.target.value)} className={inputClass} />
      </div>
      <ErrorLine message={error} />
      <div className="flex flex-col sm:flex-row items-center gap-3">
        <button type="button" onClick={handleApprove} disabled={items.some(i => !i.fixed && results[i.key] === 'incomplete')} className={primaryButton}>
          <CheckCircle2 className="w-4 h-4" />
          อนุมัติ (ส่งต่อ Compliance)
        </button>
        <button type="button" onClick={handleReturn} className={returnButton}>
          <Undo2 className="w-3.5 h-3.5" />
          ส่งกลับแก้ไข (แจ้งผู้ขอ)
        </button>
      </div>
    </Panel>
  );
};

/** Compliance: is the vendor related to the company, and how. Checked once per request. */
const ComplianceForm: React.FC<{ request: DocumentRequest; onReturn: () => void }> = ({ request, onReturn }) => {
  const { approveRequest } = useApp();
  const saved = request.vendorMaster!.compliance;
  const [related, setRelated] = useState<boolean | undefined>(saved?.related);
  const [detail, setDetail] = useState(saved?.detail ?? '');
  const [natures, setNatures] = useState<string[]>(saved?.natures ?? []);
  const [otherNature, setOtherNature] = useState(saved?.otherNature ?? '');
  const [persons, setPersons] = useState(saved?.persons ?? '');
  const [error, setError] = useState('');
  const toggleNature = (n: string) => setNatures(prev => (prev.includes(n) ? prev.filter(x => x !== n) : [...prev, n]));
  const handlePass = () => {
    const compliance =
      related === undefined
        ? undefined
        : related
          ? {
              related,
              natures,
              otherNature: natures.includes('อื่น ๆ') ? otherNature.trim() : '',
              persons: persons.trim(),
              detail: detail.trim(),
            }
          : { related, detail: '' };
    const problem = vendorComplianceError(compliance);
    if (problem || !compliance) return setError(problem);
    approveRequest(request.id, complianceLabel(compliance), undefined, { compliance });
  };
  const choice = (value: boolean, label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={related === value}
      onClick={() => setRelated(value)}
      className={`px-3 h-9 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
        related === value ? 'bg-red-600 border-red-600 text-white' : 'bg-white border-slate-300 text-slate-600 hover:border-red-400'
      }`}
    >
      {label}
    </button>
  );
  return (
    <Panel icon={<ShieldCheck className="w-4 h-4 text-red-600" />} title="Compliance: ความเกี่ยวข้องกับบริษัท">
      <VendorSummary request={request} />
      <div className="flex gap-2" role="radiogroup" aria-label="ความเกี่ยวข้องกับบริษัท">
        {choice(false, 'ไม่เกี่ยวข้อง')}
        {choice(true, 'เกี่ยวข้อง')}
      </div>
      {related && (
        <div className="space-y-3">
          <fieldset>
            <legend className={labelClass}>
              ลักษณะความเกี่ยวข้อง (เลือกได้มากกว่า 1 ข้อ) <span className="text-rose-600">*</span>
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
              {VENDOR_COMPLIANCE_NATURES.map(n => (
                <label key={n} className="inline-flex items-center gap-1.5 text-slate-800 cursor-pointer">
                  <input type="checkbox" checked={natures.includes(n)} onChange={() => toggleNature(n)} className="w-4 h-4 accent-red-600" />
                  {n}
                </label>
              ))}
            </div>
            {natures.includes('อื่น ๆ') && (
              <input
                aria-label="ระบุลักษณะอื่น ๆ"
                placeholder="ระบุ"
                value={otherNature}
                onChange={e => setOtherNature(e.target.value)}
                className={`${inputClass} mt-2`}
              />
            )}
          </fieldset>
          <div>
            <label htmlFor="vc-persons" className={labelClass}>
              บุคคลใดที่มีความเกี่ยวข้อง (ระบุชื่อ-นามสกุล) <span className="text-rose-600">*</span>
            </label>
            <textarea id="vc-persons" rows={2} value={persons} onChange={e => setPersons(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="vc-detail" className={labelClass}>
              อธิบายเพิ่มเติม (เช่น กรรมการร่วม)
            </label>
            <textarea id="vc-detail" rows={2} value={detail} onChange={e => setDetail(e.target.value)} className={inputClass} />
          </div>
        </div>
      )}
      <ErrorLine message={error} />
      <div className="flex flex-col sm:flex-row items-center gap-3">
        <button type="button" onClick={handlePass} className={primaryButton}>
          <CheckCircle2 className="w-4 h-4" />
          ผ่าน ส่งต่อฝ่ายบัญชี
        </button>
        <button type="button" onClick={onReturn} className={returnButton}>
          <Undo2 className="w-3.5 h-3.5" />
          ส่งกลับแก้ไข
        </button>
      </div>
    </Panel>
  );
};

/** Sections 05 and 06: Accounting checks the request and fills in the SunSystems data. */
const ReviewForm: React.FC<{ request: DocumentRequest; onReturn: () => void }> = ({ request, onReturn }) => {
  const { approveRequest } = useApp();
  const data = request.vendorMaster!;
  const [checks, setChecks] = useState<Record<string, VendorCheckResult>>(data.review?.checks ?? {});
  const [bankEvidence, setBankEvidence] = useState(data.review?.bankEvidence ?? '');
  const [remark, setRemark] = useState(data.review?.remark ?? '');
  const [setup, setSetup] = useState<VendorSetup>(
    data.review?.setup ?? {
      vendorCode: data.oldVendorCode,
      vendorGroup: '',
      glCode: '',
      analysisCode: '',
      vatCode: data.vatRegistered ? 'VAT 7%' : 'Non-VAT',
      whtCode: '',
      paymentTerm: data.paymentTerm,
      status: data.action === 'suspend' ? 'Suspended' : 'Active',
      effectiveDate: data.neededBy || today(),
    }
  );
  const [error, setError] = useState('');
  const failed = VENDOR_CHECKS.filter(c => checks[c.key] === 'fail');

  const handleSave = () => {
    const missing = VENDOR_CHECKS.filter(c => !checks[c.key]);
    if (missing.length) return setError(`กรุณาเลือกผลตรวจให้ครบ (${missing.length} ข้อที่ยังไม่ได้เลือก)`);
    if (failed.length) return setError('มีข้อที่ไม่ผ่าน กรุณาส่งกลับแก้ไขพร้อมระบุรายการที่ต้องแก้');
    if (!bankEvidence.trim() && (data.action === 'create' || data.action === 'change'))
      return setError('กรุณาระบุหลักฐาน / วิธีการยืนยันบัญชีธนาคาร');
    if (!setup.vendorCode.trim()) return setError('กรุณากรอก Vendor Code ที่บันทึกใน SunSystems');
    const review: VendorReview = {
      checks,
      bankEvidence: bankEvidence.trim(),
      remark: remark.trim(),
      setup: Object.fromEntries(Object.entries(setup).map(([k, v]) => [k, v.trim()])) as unknown as VendorSetup,
    };
    approveRequest(request.id, 'ตรวจสอบและบันทึก SunSystems แล้ว ส่งให้หัวหน้าบัญชี', undefined, { review });
  };

  return (
    <Panel icon={<ClipboardCheck className="w-4 h-4 text-red-600" />} title="05 การตรวจสอบข้อมูล และ 06 ข้อมูลสำหรับ SunSystems">
      <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
        {VENDOR_CHECKS.map(check => (
          <div key={check.key} className="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-slate-800">{check.label}</span>
            <div className="flex gap-1.5 shrink-0" role="radiogroup" aria-label={check.label}>
              {VENDOR_CHECK_RESULTS.map(r => (
                <button
                  key={r.value}
                  type="button"
                  role="radio"
                  aria-checked={checks[check.key] === r.value}
                  onClick={() => setChecks(prev => ({ ...prev, [check.key]: r.value }))}
                  className={`px-2.5 h-8 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                    checks[check.key] === r.value
                      ? r.value === 'fail'
                        ? 'bg-rose-600 border-rose-600 text-white'
                        : 'bg-red-600 border-red-600 text-white'
                      : 'bg-white border-slate-300 text-slate-600 hover:border-red-400'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="vr-evidence" className={labelClass}>
            หลักฐาน / วิธีการยืนยันบัญชีธนาคาร
          </label>
          <textarea id="vr-evidence" rows={2} value={bankEvidence} onChange={e => setBankEvidence(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="vr-remark" className={labelClass}>
            หมายเหตุ / รายการที่ต้องแก้ไข
          </label>
          <textarea id="vr-remark" rows={2} value={remark} onChange={e => setRemark(e.target.value)} className={inputClass} />
        </div>
      </div>

      <div>
        <p className="font-bold text-slate-800 mb-2 flex items-center gap-1.5">
          <Database className="w-4 h-4 text-red-600" />
          06 ข้อมูลสำหรับบันทึกใน SunSystems
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {VENDOR_SETUP_FIELDS.map(f => (
            <div key={f.key}>
              <label htmlFor={`vr-${f.key}`} className={labelClass}>
                {f.label}
              </label>
              <input
                id={`vr-${f.key}`}
                type={f.type ?? 'text'}
                value={setup[f.key]}
                onChange={e => setSetup(prev => ({ ...prev, [f.key]: e.target.value }))}
                className={inputClass}
              />
            </div>
          ))}
        </div>
      </div>

      {failed.length > 0 && (
        <p className="text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-2">
          ไม่ผ่าน {failed.length} ข้อ: ส่งกลับให้ผู้ร้องขอแก้ไข แล้วระบุรายการที่ต้องแก้ในความเห็น
        </p>
      )}
      <ErrorLine message={error} />

      <div className="flex flex-col sm:flex-row items-center gap-3">
        <button type="button" onClick={handleSave} disabled={failed.length > 0} className={primaryButton}>
          <CheckCircle2 className="w-4 h-4" />
          บันทึก SunSystems แล้ว ส่งให้หัวหน้าบัญชี
        </button>
        <button type="button" onClick={onReturn} className={returnButton}>
          <Undo2 className="w-3.5 h-3.5" />
          ส่งกลับแก้ไข
        </button>
      </div>
    </Panel>
  );
};

/** What Accounting's approver sees before deciding: the checks and the data to be keyed in. */
const ReviewSummary: React.FC<{ request: DocumentRequest }> = ({ request }) => {
  const review = request.vendorMaster?.review;
  if (!review) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5">
      {VENDOR_CHECKS.map(c => (
        <p key={c.key} className="flex justify-between gap-3">
          <span className="text-slate-600">{c.label}</span>
          <strong className={review.checks[c.key] === 'fail' ? 'text-rose-700' : 'text-slate-800'}>
            {checkResultLabel(review.checks[c.key])}
          </strong>
        </p>
      ))}
      <p className="pt-1.5 border-t border-slate-100 text-slate-700">
        Vendor Code: <strong>{vendorCodeOf(request.vendorMaster!) || '—'}</strong> · Effective{' '}
        <strong>{thaiIsoDate(review.setup.effectiveDate) || '—'}</strong>
      </p>
    </div>
  );
};

/**
 * Section 07: the head of accounting decides: อนุมัติ, ไม่อนุมัติ (closes it) or ส่งกลับผู้บันทึกแก้ไข,
 * which sends it back to the accounting staff who keyed it in (slide 14), not to the requester.
 */
const ApproveForm: React.FC<{ request: DocumentRequest }> = ({ request }) => {
  const { approveRequest, declineRequest, returnToStep } = useApp();
  const [mode, setMode] = useState<'decide' | 'decline' | 'return'>('decide');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const confirm = () => {
    if (!reason.trim()) return setError(mode === 'decline' ? 'กรุณาระบุเหตุผลที่ไม่อนุมัติ' : 'กรุณาระบุรายการที่ต้องแก้ไข');
    if (mode === 'decline') void declineRequest(request.id, reason.trim());
    else void returnToStep(request.id, reason.trim());
  };
  return (
    <Panel icon={<BadgeCheck className="w-4 h-4 text-red-600" />} title="07 ผลการพิจารณา (หัวหน้าบัญชี / Approved by)">
      <ReviewSummary request={request} />
      {mode !== 'decide' ? (
        <div className="space-y-2">
          <label htmlFor="va-reason" className={labelClass}>
            {mode === 'decline' ? 'เหตุผลที่ไม่อนุมัติ' : 'หมายเหตุ / รายการที่ต้องแก้ไข'} <span className="text-rose-600">*</span>{' '}
            <span className="font-normal text-slate-500">
              {mode === 'decline'
                ? '(คำร้องจะปิด ผู้ร้องขอส่งใหม่ในคำร้องนี้ไม่ได้)'
                : '(ส่งกลับไปที่เจ้าหน้าที่บัญชีผู้บันทึก แก้แล้วกลับมาที่หัวหน้าบัญชี)'}
            </span>
          </label>
          <textarea id="va-reason" rows={2} value={reason} onChange={e => setReason(e.target.value)} className={inputClass} />
          <ErrorLine message={error} />
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <button
              type="button"
              onClick={confirm}
              className="w-full sm:flex-1 py-2.5 px-4 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold text-xs sm:text-sm shadow-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              {mode === 'decline' ? <XCircle className="w-4 h-4" /> : <Undo2 className="w-4 h-4" />}
              {mode === 'decline' ? 'ยืนยันไม่อนุมัติ' : 'ยืนยันส่งกลับผู้บันทึก'}
            </button>
            <button type="button" onClick={() => setMode('decide')} className={returnButton}>
              ยกเลิก
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <button type="button" onClick={() => approveRequest(request.id, 'อนุมัติ', undefined, {})} className={primaryButton}>
            <CheckCircle2 className="w-4 h-4" />
            อนุมัติ
          </button>
          <button type="button" onClick={() => setMode('decline')} className={returnButton}>
            <XCircle className="w-3.5 h-3.5" />
            ไม่อนุมัติ
          </button>
          <button type="button" onClick={() => setMode('return')} className={returnButton}>
            <Undo2 className="w-3.5 h-3.5" />
            ส่งกลับผู้บันทึกแก้ไข
          </button>
        </div>
      )}
    </Panel>
  );
};

/** Maker: keys the vendor into SunSystems and confirms the Vendor Code. */
const MakerForm: React.FC<{ request: DocumentRequest; onReturn: () => void }> = ({ request, onReturn }) => {
  const { approveRequest } = useApp();
  const [vendorCode, setVendorCode] = useState(vendorCodeOf(request.vendorMaster!));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const handleSave = () => {
    if (!vendorCode.trim()) return setError('กรุณากรอก Vendor Code ที่บันทึกใน SunSystems');
    approveRequest(request.id, 'บันทึกข้อมูลใน SunSystems แล้ว', undefined, {
      maker: { vendorCode: vendorCode.trim(), note: note.trim() },
    });
  };
  return (
    <Panel icon={<Database className="w-4 h-4 text-red-600" />} title="ผู้บันทึก / Maker: บันทึกใน SunSystems">
      <ReviewSummary request={request} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="vm-code" className={labelClass}>
            Vendor Code ที่บันทึก <span className="text-rose-600">*</span>
          </label>
          <input id="vm-code" value={vendorCode} onChange={e => setVendorCode(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="vm-note" className={labelClass}>
            หมายเหตุ
          </label>
          <input id="vm-note" value={note} onChange={e => setNote(e.target.value)} className={inputClass} />
        </div>
      </div>
      <ErrorLine message={error} />
      <div className="flex flex-col sm:flex-row items-center gap-3">
        <button type="button" onClick={handleSave} className={primaryButton}>
          <CheckCircle2 className="w-4 h-4" />
          บันทึกใน SunSystems แล้ว
        </button>
        <button type="button" onClick={onReturn} className={returnButton}>
          <Undo2 className="w-3.5 h-3.5" />
          ส่งกลับ
        </button>
      </div>
    </Panel>
  );
};

/** Checker: checks what the maker keyed in and sends the result back to the requester. */
const CheckerForm: React.FC<{ request: DocumentRequest; onReturn: () => void }> = ({ request, onReturn }) => {
  const { approveRequest } = useApp();
  const [notifiedDate, setNotifiedDate] = useState(today());
  const [note, setNote] = useState('');
  const handleSave = () =>
    approveRequest(request.id, 'ตรวจสอบหลังบันทึกแล้ว แจ้งผลต้นเรื่อง', undefined, {
      checker: { notifiedDate, note: note.trim() },
    });
  return (
    <Panel icon={<ShieldAlert className="w-4 h-4 text-red-600" />} title="ผู้ตรวจสอบหลังบันทึก / Checker">
      <p className="text-slate-700">
        ตรวจสอบข้อมูลใน SunSystems ให้ตรงกับคำขอ Vendor Code ที่บันทึก:{' '}
        <strong>{vendorCodeOf(request.vendorMaster!) || '—'}</strong>
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="vc-date" className={labelClass}>
            วันที่แจ้งผล / Vendor Code กลับต้นเรื่อง
          </label>
          <input id="vc-date" type="date" value={notifiedDate} onChange={e => setNotifiedDate(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="vc-note" className={labelClass}>
            หมายเหตุ
          </label>
          <input id="vc-note" value={note} onChange={e => setNote(e.target.value)} className={inputClass} />
        </div>
      </div>
      <div className="flex flex-col sm:flex-row items-center gap-3">
        <button type="button" onClick={handleSave} className={primaryButton}>
          <CheckCircle2 className="w-4 h-4" />
          ตรวจสอบแล้ว แจ้งผลต้นเรื่อง
        </button>
        <button type="button" onClick={onReturn} className={returnButton}>
          <Undo2 className="w-3.5 h-3.5" />
          ส่งกลับ
        </button>
      </div>
    </Panel>
  );
};

/** The register's answer for this request, above every reviewer's panel. */
const RegisterCheck: React.FC<{ data: VendorMasterData }> = ({ data }) => {
  const check = useVendorMatches(data);
  const own = data.action === 'create' ? '' : data.oldVendorCode;
  return (
    <div className="mb-3">
      <VendorDuplicateNotice check={{ ...check, matches: otherMatches(check.matches, own) }} showClear={data.action === 'create'} neutral={data.action !== 'create'}>
        {data.duplicate?.reason && (
          <p>
            เหตุผลที่ผู้ขอยังขอสร้างใหม่: <strong>{data.duplicate.reason}</strong>
          </p>
        )}
      </VendorDuplicateNotice>
    </div>
  );
};

/** What Accounting fills in at its steps of a Vendor Master Request, in place of the plain approve button. */
export const VendorStepPanel: React.FC<{ request: DocumentRequest; onReturn: () => void }> = ({ request, onReturn }) =>
  request.vendorMaster ? (
    <div>
      <RegisterCheck data={request.vendorMaster} />
      <StepForm request={request} onReturn={onReturn} />
    </div>
  ) : null;

const StepForm: React.FC<{ request: DocumentRequest; onReturn: () => void }> = ({ request, onReturn }) => {
  const { currentUser } = useApp();
  const task = request.steps[request.currentStepIndex]?.task;
  if (!request.vendorMaster || !task) return null;
  // The form's footnote: whoever keys it in may not approve or check their own entry
  const conflict = vendorDutyConflict(task, request.steps, currentUser.email);
  if (conflict) {
    return (
      <div role="alert" className="p-4 rounded-xl border-2 border-amber-300 bg-amber-50 text-xs text-amber-900 space-y-1">
        <p className="font-bold flex items-center gap-1.5">
          <ShieldAlert className="w-4 h-4" />
          ขั้นนี้ต้องเป็นคนอื่นในฝ่ายบัญชี
        </p>
        <p>
          คุณลงนามเป็น {conflict} ในคำขอนี้แล้ว ผู้บันทึกไม่ควรเป็นผู้อนุมัติหรือตรวจสอบรายการของตนเอง
          กรุณาให้เพื่อนร่วมฝ่ายบัญชีดำเนินการขั้นนี้
        </p>
      </div>
    );
  }
  if (task === 'vendor_head_check') return <HeadCheckForm request={request} />;
  if (task === 'vendor_compliance') return <ComplianceForm request={request} onReturn={onReturn} />;
  if (task === 'vendor_review') return <ReviewForm request={request} onReturn={onReturn} />;
  if (task === 'vendor_approve') return <ApproveForm request={request} />;
  if (task === 'vendor_maker') return <MakerForm request={request} onReturn={onReturn} />;
  if (task === 'vendor_checker') return <CheckerForm request={request} onReturn={onReturn} />;
  return null;
};
