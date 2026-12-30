import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { DocumentRequest, MenuItemPermission, VendorAction, VendorPurchaseCategory } from '../types';
import { resolveStepApprover } from '../utils/approvers';
import { thaiDate } from '../utils/memo';
import {
  VENDOR_ACTIONS,
  VENDOR_OTHER_SLOT as OTHER_SLOT,
  VENDOR_PURCHASE_CATEGORIES,
  VENDOR_SUBTYPES,
  VENDOR_TYPES,
  VendorKindType,
  VendorRequestFields,
  englishOnly,
  vendorDocLabel,
  vendorDocumentsFor,
  vendorFieldsForEdit,
  vendorFilesForEdit,
  vendorKind,
  vendorNeedsPurpose,
  vendorRequestError,
  vendorTitle,
} from '../utils/vendorMaster';
import { AlertTriangle, ArrowRight, CheckCircle2, Circle, Lock, Send, X } from 'lucide-react';
import { DraftNotice, SaveDraftButton, useFormDraft } from './FormDraft';
import { FilePicker, PickedFile } from './FilePicker';
import { VendorDuplicateNotice, useVendorMatches } from './VendorDuplicateNotice';
import { type VendorMatch, duplicateError, exactCodes, reasonFor, taxIdDigits, vendorEntry, withEntry } from '../utils/vendorRegister';

/** What the requester types: everything of sections 01–04 except who they are and the date. */
type Fields = VendorRequestFields;

const EMPTY: Fields = {
  action: 'create',
  oldVendorCode: '',
  neededBy: '',
  purpose: '',
  goodsServices: '',
  changeDetail: '',
  vendorType: 'juristic',
  vendorSubtype: undefined,
  purchaseCategory: undefined,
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
const Required = () => <span className="text-rose-600">*</span>;

const Section: React.FC<{ no: string; en: string; th: string; children: React.ReactNode }> = ({ no, en, th, children }) => (
  <section className="space-y-3">
    <h3 className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-bold">
      {no} {en} | <span className="font-semibold">{th}</span>
    </h3>
    {children}
  </section>
);

/**
 * Sections 01–04 of the Vendor Master Request Form: the requesting department asks Accounting.
 * With `returned` it opens that sent-back request to be fixed and sent again under the same number.
 */
export const VendorMasterModal: React.FC<{ form: MenuItemPermission; onClose: () => void; returned?: DocumentRequest }> = ({
  form,
  onClose,
  returned,
}) => {
  const { workflows, employees, currentUser, departments, createNewRequest, resubmitRequest } = useApp();
  const workflow = workflows.find(w => w.id === form.workflowId);
  const dept = departments.find(d => d.id === currentUser.departmentId);

  type Saved = { fields: Fields; files: PickedFile[] };
  const draft = useFormDraft<Saved>(form);
  // A draft saved before 2026-12-25 may say 'foreign': it is นิติบุคคล · ต่างประเทศ now
  const [fields, setFields] = useState<Fields>(() => {
    // The old บริษัทจำกัด tick is left out: VAT decides about บอจ.5 now
    if (returned?.vendorMaster) return { ...EMPTY, ...vendorFieldsForEdit(returned.vendorMaster), limitedCompany: undefined };
    const restored = { ...EMPTY, ...draft.restored?.fields };
    const kind = vendorKind(restored);
    return { ...restored, vendorType: kind.type, vendorSubtype: kind.subtype, limitedCompany: undefined };
  });
  // Every file belongs to one slot of section 04: its label is the document's name (or อื่น ๆ)
  const [files, setFiles] = useState<PickedFile[]>(() =>
    returned?.vendorMaster
      ? vendorFilesForEdit(
          returned.attachments ?? [],
          vendorDocumentsFor(vendorKind(returned.vendorMaster), returned.vendorMaster.vatRegistered).map(d => d.name)
        )
      : (draft.restored?.files ?? []).map(f => ({ ...f, label: f.label ?? OTHER_SLOT }))
  );
  // Closing without sending must leave the sent request's own files alone
  const sentFileIds = (returned?.attachments ?? []).flatMap(a => (a.id ? [a.id] : []));
  const returnedStep = returned?.steps.find(s => s.status === 'rejected');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  // Closed while the register was being asked: nothing may be sent then
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  const filesOf = (slot: string) => files.filter(f => f.label === slot);
  const setSlot = (slot: string, picked: PickedFile[]) =>
    setFiles(prev => [...prev.filter(f => f.label !== slot), ...picked.map(f => ({ ...f, label: slot }))]);
  // Each slot reports its own uploads; the form waits while any is busy
  const [busySlots, setBusySlots] = useState<string[]>([]);
  const busyFor = (slot: string) => (busy: boolean) =>
    setBusySlots(prev => (busy ? [...new Set([...prev, slot])] : prev.filter(s => s !== slot)));
  const [error, setError] = useState('');
  /** Just typed or pasted something the English name does not take. */
  const [englishHint, setEnglishHint] = useState(false);

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => setFields(prev => ({ ...prev, [key]: value }));
  const text = (key: keyof Fields) => ({
    id: `vmr-${key}`,
    value: fields[key] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(key, e.target.value as never),
    className: inputClass,
  });
  const needsOldCode = fields.action !== 'create';
  const isChange = fields.action === 'change';
  const needsPurpose = vendorNeedsPurpose(fields.action);
  const kind = vendorKind(fields);
  const isPerson = kind.type === 'individual';
  const isForeign = kind.subtype === 'foreign';
  // Section 04 for this type; a file in a slot of another type is not sent
  const docSlots = vendorDocumentsFor(kind, fields.vatRegistered);
  const shownSlots = [...docSlots.map(d => d.name), OTHER_SLOT];
  // A slot hidden by a change of type unmounts mid-upload and never reports done: only shown slots count
  const uploading = busySlots.some(slot => shownSlots.includes(slot));
  const pickType = (type: VendorKindType) =>
    setFields(prev => (prev.vendorType === type ? prev : { ...prev, vendorType: type, vendorSubtype: undefined }));

  // Is this vendor already in the register? Asked while filling in, and once more when sending
  // (a person has no branch or English name: what was typed for a company before is left out)
  const asked = { taxId: fields.taxId, nameTh: fields.nameTh, ...(isPerson ? { branch: '', nameEn: '' } : { branch: fields.branch, nameEn: fields.nameEn }) };
  const register = useVendorMatches(asked, fields.action === 'create');
  const alreadyThere = exactCodes(register.matches).length > 0;
  const taxCount = taxIdDigits(fields.taxId).length;

  // "ใช้ข้อมูลเดิม": the request becomes a change of that vendor, filled in from the register
  const [taking, setTaking] = useState(false);
  const [takeError, setTakeError] = useState('');
  const [takenCode, setTakenCode] = useState('');
  const top = useRef<HTMLDivElement>(null);
  const takeEntry = async (match: VendorMatch) => {
    setTaking(true);
    setTakeError('');
    try {
      const entry = await vendorEntry(match, asked);
      if (closed.current) return;
      setFields(prev => withEntry(prev, entry));
      setTakenCode(entry.code);
      setError('');
      // The switch is in section 01, above what is on screen now
      top.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      if (!closed.current) setTakeError('ดึงข้อมูลเดิมไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      if (!closed.current) setTaking(false);
    }
  };

  const saveDraft = async () => {
    const saved = await draft.save(fields.nameTh || fields.nameEn ? vendorTitle(fields) : '', { fields, files });
    if (saved) onClose();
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

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (sending) return;
    if (!workflow) return setError('แบบฟอร์มนี้ยังไม่มีขั้นตอนอนุมัติ กรุณาติดต่อผู้ดูแลระบบ');
    if (uploading) return setError('กำลังบันทึกไฟล์แนบ รอให้เสร็จก่อนแล้วกดส่งอีกครั้ง');
    const t = (key: keyof Fields) => (fields[key] as string).trim();
    const attached = shownSlots.filter(slot => filesOf(slot).length > 0);
    const problem = vendorRequestError(fields, attached);
    if (problem) return setError(problem);
    if (filesOf(OTHER_SLOT).length && !t('otherDocument')) {
      document.getElementById('vmr-otherDocument')?.focus();
      return setError('แนบไฟล์ในช่อง "อื่น ๆ" ไว้ กรุณาระบุชื่อเอกสารในช่องนั้น');
    }

    // The register being down must not stop the work: Accounting still checks for duplicates
    let matches = register.matches;
    if (fields.action === 'create') {
      setSending(true);
      matches = await register.checkNow();
      if (closed.current) return;
      setSending(false);
    }
    const reason = reasonFor(fields.duplicate, matches);
    const duplicate = duplicateError(fields.action, matches, reason);
    if (duplicate) return setError(duplicate);

    const trimmed = Object.fromEntries(
      Object.entries(fields).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])
    ) as Fields;
    const otherName = trimmed.otherDocument;
    const sentFiles = files.filter(f => shownSlots.includes(f.label ?? OTHER_SLOT)).map(f =>
      f.label === OTHER_SLOT && otherName ? { ...f, label: `${OTHER_SLOT} (${otherName})` } : f
    );
    const data: Fields = {
      ...trimmed,
      taxId: trimmed.taxId.replace(/[-\s]/g, ''),
      vendorType: kind.type,
      vendorSubtype: kind.subtype,
      purchaseCategory: fields.action === 'create' ? fields.purchaseCategory : undefined,
      // A person has no VAT, branch or English name on this form
      ...(isPerson ? { vatRegistered: false, nameEn: '', branch: '' } : {}),
      // Only a foreign vendor keeps SWIFT / IBAN
      swiftCode: isForeign ? trimmed.swiftCode?.replace(/\s/g, '').toUpperCase() ?? '' : '',
      iban: isForeign ? trimmed.iban?.replace(/\s/g, '').toUpperCase() ?? '' : '',
      // What this kind of request is not asked is left out, also when typed before switching to it
      oldVendorCode: needsOldCode ? trimmed.oldVendorCode : '',
      purpose: needsPurpose ? trimmed.purpose : '',
      neededBy: '',
      goodsServices: '',
      quotationRef: '',
      changeDetail: isChange ? trimmed.changeDetail : '',
      // A document counts as supplied when its slot has a file
      documents: docSlots.map(d => d.name).filter(doc => files.some(f => f.label === doc)),
      otherDocument: otherName,
      duplicate:
        fields.action === 'create' && exactCodes(matches).length
          ? { codes: exactCodes(matches), reason: reason.trim() }
          : undefined,
    };
    if (returned) {
      setSending(true);
      const sent = await resubmitRequest(returned.id, {
        title: vendorTitle(data),
        details: data.purpose,
        note: note.trim(),
        vendor: { fields: data, attachments: sentFiles },
      });
      setSending(false);
      // Refused: the form stays open with what was filled in
      if (sent) onClose();
      return;
    }
    setSending(true);
    const sent = await createNewRequest({
      category: form.menuName,
      departmentId: form.ownerDepartmentId,
      workflowId: workflow.id,
      itilCategory: 'service_request',
      formId: form.id,
      ...(sentFiles.length ? { attachments: sentFiles } : {}),
      vendorMaster: {
        ...data,
        department: dept ? `${dept.nameEn} (${dept.nameTh})` : currentUser.departmentName,
        requestedBy: currentUser.name,
        docNo: '',
        date: '',
      },
    });
    setSending(false);
    if (!sent) return;
    draft.sent();
    onClose();
  };

  /** Under the tax id: this vendor is already in the register. */
  const duplicateNotice = fields.action === 'create' && (
    <div className="sm:col-span-2 empty:hidden">
      <VendorDuplicateNotice check={register} onUse={takeEntry} busy={taking}>
        {takeError && <p className="font-semibold">{takeError}</p>}
        {alreadyThere && (
          <div>
            <label htmlFor="vmr-duplicate" className={labelClass}>
              ถ้ายังต้องสร้างใหม่ ระบุเหตุผล <Required />
            </label>
            <textarea
              id="vmr-duplicate"
              rows={2}
              placeholder="เช่น เคยเป็น Customer ต้องเปิดรหัส Supplier เพิ่ม"
              value={reasonFor(fields.duplicate, register.matches)}
              onChange={e => set('duplicate', { codes: exactCodes(register.matches), reason: e.target.value })}
              className={inputClass}
            />
          </div>
        )}
      </VendorDuplicateNotice>
    </div>
  );
  /** The tax id / ID card number of a Thai vendor: 13 digits, no more can be typed. */
  const taxIdInput = (
    <>
      <input
        {...text('taxId')}
        inputMode="numeric"
        placeholder="13 หลัก"
        onChange={e => set('taxId', taxIdDigits(e.target.value))}
        // A whole number pasted replaces what is there: in a full box it would otherwise do nothing
        onPaste={e => {
          const pasted = taxIdDigits(e.clipboardData.getData('text'));
          if (pasted.length < 13) return;
          e.preventDefault();
          set('taxId', pasted);
        }}
        aria-describedby="vmr-taxId-count"
      />
      {taxCount > 0 && taxCount < 13 && (
        <p id="vmr-taxId-count" className="mt-1 text-amber-700">
          กรอกแล้ว {taxCount} จาก 13 หลัก
        </p>
      )}
    </>
  );

  const radio = <T extends string>(name: string, value: T, current: T, label: string, onPick: (v: T) => void) => (
    <label key={value} className="inline-flex items-center gap-1.5 text-sm text-slate-800 cursor-pointer">
      <input type="radio" name={name} checked={current === value} onChange={() => onPick(value)} className="w-4 h-4 accent-red-600" />
      {label}
    </label>
  );

  return (
    <div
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
            {!returned && <DraftNotice savedAt={draft.draft?.savedAt} />}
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

        <div ref={top} className="relative flex-1 overflow-y-auto overscroll-contain p-5 space-y-5 text-xs" inert={sending}>
          {returned && (
            <div className="p-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 space-y-2">
              <p>
                แก้ไขคำร้อง <strong>{returned.code}</strong> ที่ถูกตีกลับจากขั้น "{returnedStep?.stepTitle}"
              </p>
              {returnedStep?.comment && <p className="font-semibold">{returnedStep.comment}</p>}
              <div>
                <label htmlFor="vmr-note" className={labelClass}>
                  หมายเหตุถึงผู้อนุมัติ (ถ้ามี)
                </label>
                <input id="vmr-note" value={note} onChange={e => setNote(e.target.value)} className={inputClass} />
              </div>
            </div>
          )}
          <Section no="01" en="REQUEST INFORMATION" th="ข้อมูลคำขอ">
            <fieldset className="flex flex-wrap gap-x-5 gap-y-2" aria-label="ประเภทคำขอ">
              {VENDOR_ACTIONS.map(a => radio<VendorAction>('vmr-action', a.value, fields.action, a.label, v => set('action', v)))}
            </fieldset>
            {fields.action === 'create' && (
              <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-2" aria-label="ประเภทของคำขอ">
                <span className="font-semibold text-slate-700">
                  ประเภท (เลือก 1 ข้อ) <Required />
                </span>
                {VENDOR_PURCHASE_CATEGORIES.map(c =>
                  radio<VendorPurchaseCategory>('vmr-category', c.value, fields.purchaseCategory ?? ('' as VendorPurchaseCategory), c.label, v =>
                    set('purchaseCategory', v)
                  )
                )}
              </fieldset>
            )}
            {isChange && takenCode && takenCode === fields.oldVendorCode && (
              <p role="status" className="flex items-start gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-emerald-900">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  ดึงข้อมูลเดิมของ <strong>{takenCode}</strong> จากทะเบียนมาแล้ว ตรวจและแก้เฉพาะส่วนที่ต้องการเปลี่ยน
                  (ทะเบียนไม่มีข้อมูลธนาคารและผู้ติดต่อ)
                </span>
              </p>
            )}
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
              {needsOldCode && (
                <div>
                  <label htmlFor="vmr-oldVendorCode" className={labelClass}>
                    Vendor Code เดิม <Required />
                  </label>
                  <input {...text('oldVendorCode')} />
                </div>
              )}
              {needsPurpose && (
                <div>
                  <label htmlFor="vmr-purpose" className={labelClass}>
                    วัตถุประสงค์ / เหตุผลที่ขอ <Required />
                  </label>
                  <textarea rows={2} {...text('purpose')} />
                </div>
              )}
              {isChange && (
                <div>
                  <label htmlFor="vmr-changeDetail" className={labelClass}>
                    กรณีเปลี่ยนแปลง ระบุข้อมูลเดิมและข้อมูลใหม่ <Required />
                  </label>
                  <textarea rows={2} placeholder="เช่น เลขที่บัญชีเดิม ... → ใหม่ ..." {...text('changeDetail')} />
                </div>
              )}
            </div>
          </Section>

          <Section no="02" en="VENDOR INFORMATION" th="ข้อมูลผู้ขาย">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <span className="font-semibold text-slate-700">
                ประเภทผู้ขาย <Required />
              </span>
              {VENDOR_TYPES.map(t => radio<VendorKindType>('vmr-type', t.value, kind.type, t.label, pickType))}
            </div>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="ประเภทย่อยของผู้ขาย">
              {VENDOR_SUBTYPES.filter(sub => sub.type === kind.type).map(sub => (
                <button
                  key={sub.value}
                  type="button"
                  role="radio"
                  aria-checked={kind.subtype === sub.value}
                  onClick={() => set('vendorSubtype', sub.value)}
                  className={`px-3 h-9 rounded-full border text-sm font-semibold cursor-pointer transition-colors ${
                    kind.subtype === sub.value
                      ? 'bg-red-600 border-red-600 text-white'
                      : 'bg-white border-red-300 text-red-800 hover:bg-red-50'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
            {isPerson ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="vmr-nameTh" className={labelClass}>
                  ชื่อ-นามสกุล <Required />
                </label>
                <input {...text('nameTh')} />
              </div>
              <div>
                <label htmlFor="vmr-taxId" className={labelClass}>
                  เลขบัตรประชาชน <Required />
                </label>
                {taxIdInput}
              </div>
              {duplicateNotice}
              <div>
                <label htmlFor="vmr-address" className={labelClass}>
                  ที่อยู่ตามบัตรประชาชน
                </label>
                <textarea rows={2} {...text('address')} />
              </div>
              <div>
                <label htmlFor="vmr-contact" className={labelClass}>
                  ผู้ติดต่อ / โทรศัพท์
                </label>
                <textarea rows={2} {...text('contact')} />
              </div>
              <div>
                <label htmlFor="vmr-paymentTerm" className={labelClass}>
                  Payment Term / เงื่อนไขชำระเงิน
                </label>
                <input placeholder="เช่น 30 วัน" {...text('paymentTerm')} />
              </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <span className="font-semibold text-slate-700">VAT:</span>
                  {radio('vmr-vat', 'yes', fields.vatRegistered ? 'yes' : 'no', 'จดทะเบียน', () => set('vatRegistered', true))}
                  {radio('vmr-vat', 'no', fields.vatRegistered ? 'yes' : 'no', 'ไม่จดทะเบียน', () => set('vatRegistered', false))}
                  {fields.action === 'create' && fields.vatRegistered && !isForeign && (
                    <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      ต้องแนบเอกสาร บอจ.5
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="vmr-nameTh" className={labelClass}>
                  ชื่อภาษาไทย {!isForeign && <Required />}
                </label>
                <input {...text('nameTh')} />
              </div>
              <div>
                <label htmlFor="vmr-nameEn" className={labelClass}>
                  ชื่อภาษาอังกฤษ {isForeign && <Required />}
                </label>
                <input
                  {...text('nameEn')}
                  onChange={e => {
                    const value = englishOnly(e.target.value);
                    setEnglishHint(value !== e.target.value);
                    set('nameEn', value);
                  }}
                  onBlur={() => setEnglishHint(false)}
                />
                {englishHint && (
                  <p role="status" className="mt-1 text-xs text-red-700">
                    กรอกได้เฉพาะภาษาอังกฤษ ตัวเลข และสัญลักษณ์
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="vmr-taxId" className={labelClass}>
                  เลขประจำตัวผู้เสียภาษี {!isForeign && <Required />}
                </label>
                {isForeign ? <input placeholder="ถ้ามี" {...text('taxId')} /> : taxIdInput}
              </div>
              <div>
                <label htmlFor="vmr-branch" className={labelClass}>
                  สำนักงานใหญ่ / สาขา (ระบุรหัส)
                </label>
                <input {...text('branch')} />
              </div>
              {duplicateNotice}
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
                </div>
              </>
            )}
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
              {shownSlots.map((doc, i) => {
                const slotFiles = filesOf(doc);
                return (
                  <li key={doc} className="px-3 py-2.5 grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-x-3 gap-y-1.5 items-start">
                    <span className="flex items-center gap-1.5 min-h-[30px] text-sm text-slate-800">
                      {slotFiles.length > 0 ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Circle className="w-4 h-4 text-slate-300 shrink-0" />
                      )}
                      {vendorDocLabel(doc)}
                      {fields.action === 'create' && docSlots.some(d => d.name === doc && d.required) && <Required />}
                      {docSlots.find(d => d.name === doc)?.hint && (
                        <span className="text-slate-500">({docSlots.find(d => d.name === doc)?.hint})</span>
                      )}
                    </span>
                    <div className="space-y-1.5">
                      {doc === OTHER_SLOT && (
                        <input aria-label="ชื่อเอกสารอื่น ๆ" placeholder="ระบุชื่อเอกสาร" {...text('otherDocument')} />
                      )}
                      <FilePicker
                        compact
                        keepStored={sentFileIds}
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
        </div>

        {/* Above the buttons, outside the scrolling part: why it was not sent is always in view */}
        {error && (
          <p role="alert" className="px-5 py-2.5 border-t border-rose-200 bg-rose-50 flex items-center gap-1.5 text-sm text-rose-700 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </p>
        )}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 sm:px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            ยกเลิก
          </button>
          {!returned && !sending && <SaveDraftButton onClick={saveDraft} />}
          <button
            type="submit"
            disabled={sending}
            className="disabled:opacity-60 inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap bg-red-600 hover:bg-red-700 text-white shadow-xs cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            {sending ? 'กำลังส่ง…' : returned ? 'ส่งใหม่' : 'ส่งคำขอ'}
          </button>
        </div>
      </form>
    </div>
  );
};
