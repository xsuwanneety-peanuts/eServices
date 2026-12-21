import React, { useState } from 'react';
import { closeOnBackdrop } from './backdrop';
import { useApp } from '../context/AppContext';
import { MenuItemPermission, VendorAction, VendorMasterData, VendorType } from '../types';
import { resolveStepApprover } from '../utils/approvers';
import { thaiDate } from '../utils/memo';
import { VENDOR_ACTIONS, VENDOR_DOCUMENTS, VENDOR_TYPES, vendorTitle } from '../utils/vendorMaster';
import { AlertTriangle, ArrowRight, CheckCircle2, Circle, Lock, Send, X } from 'lucide-react';
import { DraftNotice, SaveDraftButton, useFormDraft } from './FormDraft';
import { FilePicker, PickedFile } from './FilePicker';

/** What the requester types: everything of sections 01–04 except who they are and the date. */
type Fields = Omit<
  VendorMasterData,
  'docNo' | 'date' | 'department' | 'requestedBy' | 'review' | 'maker' | 'checker'
>;

const EMPTY: Fields = {
  action: 'create',
  oldVendorCode: '',
  neededBy: '',
  purpose: '',
  goodsServices: '',
  changeDetail: '',
  vendorType: 'juristic',
  vatRegistered: true,
  nameTh: '',
  nameEn: '',
  taxId: '',
  branch: 'สำนักงานใหญ่',
  address: '',
  contact: '',
  paymentTerm: '',
  quotationRef: '',
  bankName: '',
  bankAccountName: '',
  bankAccountNo: '',
  currency: 'THB',
  swiftCode: '',
  iban: '',
  documents: [],
  otherDocument: '',
};

const inputClass =
  'w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-sm text-slate-800 focus:outline-hidden focus:border-red-500';
const lockedClass =
  'w-full px-3 py-2 border border-slate-200 rounded-xl bg-slate-100 text-sm text-slate-600 flex items-center gap-1.5';
const labelClass = 'block font-semibold text-slate-700 mb-1';
/** Section 04's last slot, for any document not in the list. */
const OTHER_SLOT = 'อื่น ๆ';
const Required = () => <span className="text-rose-600">*</span>;

const Section: React.FC<{ no: string; en: string; th: string; children: React.ReactNode }> = ({ no, en, th, children }) => (
  <section className="space-y-3">
    <h3 className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-bold">
      {no} {en} | <span className="font-semibold">{th}</span>
    </h3>
    {children}
  </section>
);

/** Sections 01–04 of the Vendor Master Request Form: the requesting department asks Accounting. */
export const VendorMasterModal: React.FC<{ form: MenuItemPermission; onClose: () => void }> = ({ form, onClose }) => {
  const { workflows, employees, currentUser, departments, createNewRequest } = useApp();
  const workflow = workflows.find(w => w.id === form.workflowId);
  const dept = departments.find(d => d.id === currentUser.departmentId);

  type Saved = { fields: Fields; files: PickedFile[] };
  const draft = useFormDraft<Saved>(form);
  const [fields, setFields] = useState<Fields>({ ...EMPTY, ...draft.restored?.fields });
  // Every file belongs to one slot of section 04: its label is the document's name (or อื่น ๆ)
  const [files, setFiles] = useState<PickedFile[]>(
    (draft.restored?.files ?? []).map(f => ({ ...f, label: f.label ?? OTHER_SLOT }))
  );
  const filesOf = (slot: string) => files.filter(f => f.label === slot);
  const setSlot = (slot: string, picked: PickedFile[]) =>
    setFiles(prev => [...prev.filter(f => f.label !== slot), ...picked.map(f => ({ ...f, label: slot }))]);
  // Each slot reports its own uploads; the form waits while any is busy
  const [busySlots, setBusySlots] = useState<string[]>([]);
  const busyFor = (slot: string) => (busy: boolean) =>
    setBusySlots(prev => (busy ? [...new Set([...prev, slot])] : prev.filter(s => s !== slot)));
  const uploading = busySlots.length > 0;
  const [error, setError] = useState('');

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => setFields(prev => ({ ...prev, [key]: value }));
  const text = (key: keyof Fields) => ({
    id: `vmr-${key}`,
    value: fields[key] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(key, e.target.value as never),
    className: inputClass,
  });
  const needsOldCode = fields.action !== 'create';
  const isChange = fields.action === 'change';
  const isForeign = fields.vendorType === 'foreign';

  const saveDraft = () => {
    draft.save(fields.nameTh || fields.nameEn ? vendorTitle(fields) : '', { fields, files });
    onClose();
  };

  // Who the form goes to after it is sent, in order
  const path = (workflow?.steps ?? []).slice(1).map(step => {
    const person = step.approverType === 'department' ? undefined : resolveStepApprover(step, currentUser.id, employees);
    const who =
      step.approverType === 'department'
        ? `ทีม ${departments.find(d => d.id === step.approverDepartmentId)?.nameEn ?? ''}`
        : person?.name;
    return { step, who };
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!workflow) return setError('แบบฟอร์มนี้ยังไม่มีขั้นตอนอนุมัติ กรุณาติดต่อผู้ดูแลระบบ');
    if (uploading) return setError('กำลังบันทึกไฟล์แนบ รอให้เสร็จก่อนแล้วกดส่งอีกครั้ง');
    const t = (key: keyof Fields) => (fields[key] as string).trim();
    if (needsOldCode && !t('oldVendorCode')) return setError('กรุณากรอก "Vendor Code เดิม"');
    if (isChange && !t('changeDetail')) return setError('กรุณาระบุข้อมูลเดิมและข้อมูลใหม่ที่ต้องการเปลี่ยน');
    if (!t('purpose')) return setError('กรุณากรอก "วัตถุประสงค์ / เหตุผลที่ขอ"');
    if (!t('nameTh') && !t('nameEn')) return setError('กรุณากรอกชื่อผู้ขาย (ภาษาไทยหรือภาษาอังกฤษ)');
    if (fields.vendorType !== 'foreign' && !/^\d{13}$/.test(t('taxId').replace(/[-\s]/g, '')))
      return setError('เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก');
    if (fields.action === 'create' && (!t('bankName') || !t('bankAccountName') || !t('bankAccountNo')))
      return setError('ผู้ขายรายใหม่ต้องกรอกข้อมูลบัญชีธนาคารให้ครบ');
    const swift = t('swiftCode').replace(/\s/g, '').toUpperCase();
    if (isForeign && fields.action === 'create' && !swift) return setError('ผู้ขายต่างประเทศต้องกรอก SWIFT / BIC Code');
    if (isForeign && swift && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(swift))
      return setError('SWIFT / BIC Code ต้องเป็นตัวอักษรและตัวเลข 8 หรือ 11 ตัว');

    if (filesOf(OTHER_SLOT).length && !t('otherDocument')) return setError('กรุณาระบุชื่อเอกสารในช่อง "อื่น ๆ"');

    const trimmed = Object.fromEntries(
      Object.entries(fields).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])
    ) as Fields;
    const otherName = trimmed.otherDocument;
    const sentFiles = files.map(f =>
      f.label === OTHER_SLOT && otherName ? { ...f, label: `${OTHER_SLOT} (${otherName})` } : f
    );
    createNewRequest({
      category: form.menuName,
      departmentId: form.ownerDepartmentId,
      workflowId: workflow.id,
      itilCategory: 'service_request',
      formId: form.id,
      ...(sentFiles.length ? { attachments: sentFiles } : {}),
      vendorMaster: {
        ...trimmed,
        taxId: trimmed.taxId.replace(/[-\s]/g, ''),
        // Only a foreign vendor keeps SWIFT / IBAN
        swiftCode: isForeign ? trimmed.swiftCode?.replace(/\s/g, '').toUpperCase() ?? '' : '',
        iban: isForeign ? trimmed.iban?.replace(/\s/g, '').toUpperCase() ?? '' : '',
        oldVendorCode: needsOldCode ? trimmed.oldVendorCode : '',
        changeDetail: isChange ? trimmed.changeDetail : '',
        // A document counts as supplied when its slot has a file
        documents: VENDOR_DOCUMENTS.filter(doc => files.some(f => f.label === doc)),
        otherDocument: otherName,
        department: dept ? `${dept.nameEn} (${dept.nameTh})` : currentUser.departmentName,
        requestedBy: currentUser.name,
        docNo: '',
        date: '',
      },
    });
    draft.sent();
    onClose();
  };

  const radio = <T extends string>(name: string, value: T, current: T, label: string, onPick: (v: T) => void) => (
    <label key={value} className="inline-flex items-center gap-1.5 text-sm text-slate-800 cursor-pointer">
      <input type="radio" name={name} checked={current === value} onChange={() => onPick(value)} className="w-4 h-4 accent-red-600" />
      {label}
    </label>
  );

  return (
    <div
      {...closeOnBackdrop(onClose)}
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vmr-title"
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-3xl w-full overflow-hidden flex flex-col max-h-[94vh]"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="vmr-title" className="text-base font-bold text-slate-900">
              VENDOR MASTER REQUEST FORM
            </h2>
            <p className="text-xs text-slate-500">แบบฟอร์มขอสร้างและเปลี่ยนแปลงข้อมูลผู้ขาย | สำหรับฝ่ายงานต้นเรื่อง</p>
            <DraftNotice savedAt={draft.draft?.savedAt} />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิด"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          <Section no="01" en="REQUEST INFORMATION" th="ข้อมูลคำขอ">
            <fieldset className="flex flex-wrap gap-x-5 gap-y-2" aria-label="ประเภทคำขอ">
              {VENDOR_ACTIONS.map(a => radio<VendorAction>('vmr-action', a.value, fields.action, a.label, v => set('action', v)))}
            </fieldset>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <span className={labelClass}>ฝ่ายงาน / Department</span>
                <p className={lockedClass}>
                  <Lock className="w-3 h-3 shrink-0" />
                  <span className="truncate">{dept?.nameEn ?? currentUser.departmentName}</span>
                </p>
              </div>
              <div>
                <span className={labelClass}>ผู้ร้องขอ / Requested by</span>
                <p className={lockedClass}>
                  <Lock className="w-3 h-3 shrink-0" />
                  <span className="truncate">
                    {currentUser.name} · {thaiDate(new Date())}
                  </span>
                </p>
              </div>
              <div>
                <label htmlFor="vmr-oldVendorCode" className={labelClass}>
                  Vendor Code เดิม {needsOldCode ? <Required /> : '(ถ้ามี)'}
                </label>
                <input {...text('oldVendorCode')} />
              </div>
              <div>
                <label htmlFor="vmr-neededBy" className={labelClass}>
                  วันที่ต้องการใช้งาน
                </label>
                <input type="date" {...text('neededBy')} />
              </div>
              <div>
                <label htmlFor="vmr-purpose" className={labelClass}>
                  วัตถุประสงค์ / เหตุผลที่ขอ <Required />
                </label>
                <textarea rows={2} {...text('purpose')} />
              </div>
              <div>
                <label htmlFor="vmr-goodsServices" className={labelClass}>
                  ประเภทสินค้า / บริการ
                </label>
                <textarea rows={2} {...text('goodsServices')} />
              </div>
            </div>
            {isChange && (
              <div>
                <label htmlFor="vmr-changeDetail" className={labelClass}>
                  กรณีเปลี่ยนแปลง ระบุข้อมูลเดิมและข้อมูลใหม่ <Required />
                </label>
                <textarea rows={3} placeholder="เช่น เลขที่บัญชีเดิม ... → ใหม่ ..." {...text('changeDetail')} />
              </div>
            )}
          </Section>

          <Section no="02" en="VENDOR INFORMATION" th="ข้อมูลผู้ขาย">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {VENDOR_TYPES.map(t => radio<VendorType>('vmr-type', t.value, fields.vendorType, t.label, v => set('vendorType', v)))}
              <span className="font-semibold text-slate-700 ml-2">VAT:</span>
              {radio('vmr-vat', 'yes', fields.vatRegistered ? 'yes' : 'no', 'จดทะเบียน', () => set('vatRegistered', true))}
              {radio('vmr-vat', 'no', fields.vatRegistered ? 'yes' : 'no', 'ไม่จดทะเบียน', () => set('vatRegistered', false))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="vmr-nameTh" className={labelClass}>
                  ชื่อภาษาไทย <Required />
                </label>
                <input {...text('nameTh')} />
              </div>
              <div>
                <label htmlFor="vmr-nameEn" className={labelClass}>
                  ชื่อภาษาอังกฤษ
                </label>
                <input {...text('nameEn')} />
              </div>
              <div>
                <label htmlFor="vmr-taxId" className={labelClass}>
                  เลขประจำตัวผู้เสียภาษี {fields.vendorType !== 'foreign' && <Required />}
                </label>
                <input inputMode="numeric" placeholder="13 หลัก" {...text('taxId')} />
              </div>
              <div>
                <label htmlFor="vmr-branch" className={labelClass}>
                  สำนักงานใหญ่ / สาขา (ระบุรหัส)
                </label>
                <input {...text('branch')} />
              </div>
              <div>
                <label htmlFor="vmr-address" className={labelClass}>
                  ที่อยู่ตามเอกสารภาษี
                </label>
                <textarea rows={2} {...text('address')} />
              </div>
              <div>
                <label htmlFor="vmr-contact" className={labelClass}>
                  ชื่อผู้ติดต่อ / โทรศัพท์ / Email
                </label>
                <textarea rows={2} {...text('contact')} />
              </div>
              <div>
                <label htmlFor="vmr-paymentTerm" className={labelClass}>
                  Payment Term / เงื่อนไขชำระเงิน
                </label>
                <input placeholder="เช่น 30 วัน" {...text('paymentTerm')} />
              </div>
              <div>
                <label htmlFor="vmr-quotationRef" className={labelClass}>
                  เลขที่ใบเสนอราคา / สัญญา (ถ้ามี)
                </label>
                <input {...text('quotationRef')} />
              </div>
            </div>
          </Section>

          <Section no="03" en="BANK INFORMATION" th="ข้อมูลบัญชีธนาคาร">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="vmr-bankName" className={labelClass}>
                  ธนาคาร / สาขา {fields.action === 'create' && <Required />}
                </label>
                <input {...text('bankName')} />
              </div>
              <div>
                <label htmlFor="vmr-bankAccountName" className={labelClass}>
                  ชื่อบัญชีธนาคาร {fields.action === 'create' && <Required />}
                </label>
                <input {...text('bankAccountName')} />
              </div>
              <div>
                <label htmlFor="vmr-bankAccountNo" className={labelClass}>
                  เลขที่บัญชีธนาคาร {fields.action === 'create' && <Required />}
                </label>
                <input inputMode="numeric" {...text('bankAccountNo')} />
              </div>
              <div>
                <label htmlFor="vmr-currency" className={labelClass}>
                  สกุลเงิน / Currency
                </label>
                <input placeholder={isForeign ? 'เช่น USD' : undefined} {...text('currency')} />
              </div>
              {isForeign && (
                <>
                  <div>
                    <label htmlFor="vmr-swiftCode" className={labelClass}>
                      SWIFT / BIC Code {fields.action === 'create' && <Required />}
                    </label>
                    <input placeholder="8 หรือ 11 ตัว เช่น BKKBTHBK" {...text('swiftCode')} />
                  </div>
                  <div>
                    <label htmlFor="vmr-iban" className={labelClass}>
                      IBAN (ถ้าประเทศนั้นใช้)
                    </label>
                    <input {...text('iban')} />
                  </div>
                </>
              )}
            </div>
          </Section>

          <Section no="04" en="SUPPORTING DOCUMENTS" th="เอกสารประกอบ">
            <p className="text-slate-500">แนบไฟล์ให้ตรงกับเอกสารแต่ละช่อง ช่องที่มีไฟล์จะถือว่าส่งเอกสารนั้นแล้ว (ไฟล์ละไม่เกิน 5 MB)</p>
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {[...VENDOR_DOCUMENTS, OTHER_SLOT].map((doc, i) => {
                const slotFiles = filesOf(doc);
                return (
                  <li key={doc} className="px-3 py-2.5 grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-x-3 gap-y-1.5 items-start">
                    <span className="flex items-center gap-1.5 min-h-[30px] text-sm text-slate-800">
                      {slotFiles.length > 0 ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Circle className="w-4 h-4 text-slate-300 shrink-0" />
                      )}
                      {doc === OTHER_SLOT ? 'อื่น ๆ' : doc}
                    </span>
                    <div className="space-y-1.5">
                      {doc === OTHER_SLOT && (
                        <input aria-label="ชื่อเอกสารอื่น ๆ" placeholder="ระบุชื่อเอกสาร" {...text('otherDocument')} />
                      )}
                      <FilePicker
                        compact
                        id={`vmr-file-${i}`}
                        files={slotFiles}
                        onChange={picked => setSlot(doc, picked)}
                        onBusyChange={busyFor(doc)}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="text-slate-600">รับรองว่าข้อมูลและเอกสารที่นำส่งถูกต้องครบถ้วนตามที่ตรวจสอบได้ (ลงนามด้วยการกดส่ง)</p>
          </Section>

          <div>
            <p className={labelClass}>ขั้นตอนหลังส่ง</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {path.map(({ step, who }, index) => (
                <React.Fragment key={step.id}>
                  {index > 0 && <ArrowRight className="w-3.5 h-3.5 text-slate-300" />}
                  <span
                    className={`px-2 py-1 rounded-lg border ${
                      who ? 'border-slate-200 bg-slate-50 text-slate-700' : 'border-amber-300 bg-amber-50 text-amber-800'
                    }`}
                  >
                    {step.title}: <strong>{who ?? 'ยังไม่ได้กำหนด'}</strong>
                  </span>
                </React.Fragment>
              ))}
            </div>
          </div>

          {error && (
            <p role="alert" className="flex items-center gap-1.5 text-rose-700 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {error}
            </p>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 sm:px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            ยกเลิก
          </button>
          <SaveDraftButton onClick={saveDraft} />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap bg-red-600 hover:bg-red-700 text-white shadow-xs cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            ส่งคำขอ
          </button>
        </div>
      </form>
    </div>
  );
};
