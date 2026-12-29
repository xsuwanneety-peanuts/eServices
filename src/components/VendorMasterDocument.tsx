import React, { forwardRef } from 'react';
import { useApp } from '../context/AppContext';
import { ApprovalAuditEntry, DocumentRequest } from '../types';
import { stampParts } from '../utils/itRequest';
import {
  VENDOR_ACTIONS,
  VENDOR_PURCHASE_CATEGORIES,
  VENDOR_CHECKS,
  VENDOR_CHECK_RESULTS,
  VENDOR_FOOTNOTE,
  VENDOR_SETUP_FIELDS,
  VENDOR_SUBTYPES,
  VENDOR_TYPES,
  complianceLabel,
  maskAccount,
  thaiIsoDate,
  vendorCodeOf,
  vendorCodeVisible,
  vendorDocumentBoxes,
  vendorHeadCheckItems,
  vendorKind,
  vendorNeedsPurpose,
  vendorSigners,
} from '../utils/vendorMaster';
import companyLogo from '../assets/company-logo.png';

// A4 at 96 dpi: the PDF cuts the image every 1123 px, so each page is exactly that tall
const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;
const RED = '#b5121b';
// Same spacing everywhere: a row of tick boxes, and a table of cells
const ROW = 'mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1';
const GRID = 'grid grid-cols-2 pl-px pt-px mt-1.5';

interface VendorMasterDocumentProps {
  request: DocumentRequest;
  /** Lay out at full A4 size regardless of the screen (used for the PDF copy). */
  forExport?: boolean;
  /** Who is looking (default: the signed-in person): the requester sees no Vendor Code until approval. */
  viewerEmail?: string;
}

const Box: React.FC<{ on?: boolean; children: React.ReactNode }> = ({ on, children }) => (
  <span className="inline-flex items-center gap-1 whitespace-nowrap">
    <span className="inline-flex items-center justify-center w-3 h-3 border border-slate-900 text-[9px] leading-none font-bold">
      {on ? '✓' : ''}
    </span>
    {children}
  </span>
);

const Bar: React.FC<{ no: string; en: string; th: string }> = ({ no, en, th }) => (
  <div className="mt-4 px-2 py-1 text-white font-bold text-[12px]" style={{ backgroundColor: RED }}>
    {no} {en} | <span className="text-[10px]">{th}</span>
  </div>
);

/** One bordered cell: a small label and the value under it. */
const Cell: React.FC<{ label: string; value?: string; full?: boolean }> = ({ label, value, full }) => (
  <div className={`border border-slate-900 -mt-px -ml-px px-2 py-1 min-h-[42px] ${full ? 'col-span-2' : ''}`}>
    <p className="text-[9px] text-slate-600">{label}</p>
    <p className="font-semibold whitespace-pre-line break-words">{value || ' '}</p>
  </div>
);

type Signer = { label: string; step?: ApprovalAuditEntry };
const signedName = (s: Signer) => (s.step?.status === 'approved' ? `✓ ${s.step.approverName}` : '');
const signedAt = (s: Signer, withTime?: boolean) => {
  if (s.step?.status !== 'approved') return '';
  const at = stampParts(s.step.timestamp);
  return withTime ? `${at.date} ${at.time} น.` : at.date;
};

/** Two signatures side by side, as on the paper form: names on one row, dates under them. */
const SignPair: React.FC<{ left: Signer; right: Signer; withTime?: boolean }> = ({ left, right, withTime }) => {
  const dateLabel = withTime ? 'วันที่ / เวลา' : 'วันที่';
  return (
    <>
      <Cell label={left.label} value={signedName(left)} />
      <Cell label={right.label} value={signedName(right)} />
      <Cell label={dateLabel} value={signedAt(left, withTime)} />
      <Cell label={dateLabel} value={signedAt(right, withTime)} />
    </>
  );
};

const Page: React.FC<{ forExport: boolean; part: string; docNo: string; date: string; children: React.ReactNode }> = ({
  forExport,
  part,
  docNo,
  date,
  children,
}) => (
  <div
    className={`${forExport ? 'px-12 py-10' : 'p-4 sm:p-10'} relative bg-white flex flex-col`}
    style={forExport ? { width: A4_WIDTH_PX, height: A4_HEIGHT_PX } : undefined}
  >
    <div className="flex items-center gap-3">
      <img src={companyLogo} alt="Jaymart Insurance" className="w-14 h-14 object-contain" />
      <div>
        <p className="text-[26px] font-extrabold leading-none" style={{ color: RED }}>
          JMI
        </p>
        <p className="text-[18px] font-extrabold tracking-wide" style={{ color: RED }}>
          VENDOR MASTER REQUEST FORM
        </p>
      </div>
    </div>
    <p className="mt-1 font-semibold">แบบฟอร์มขอสร้างและเปลี่ยนแปลงข้อมูลผู้ขาย | {part}</p>
    <p className="mt-1">
      เลขที่คำขอ: <span className="font-semibold border-b border-dotted border-slate-500 px-1">{docNo || ' '}</span>
      <span className="ml-6">
        วันที่: <span className="font-semibold border-b border-dotted border-slate-500 px-1">{date || ' '}</span>
      </span>
    </p>
    {children}
    <p className={`${forExport ? 'absolute bottom-8 right-12' : 'mt-6 text-right'} text-[10px]`} style={{ color: RED }}>
      JMI | Accounting Department • Internal Use
    </p>
  </div>
);

/** The Vendor Master Request Form as printed, in the layout of Accounting's paper form (2 pages). */
export const VendorMasterDocument = forwardRef<HTMLDivElement, VendorMasterDocumentProps>(
  ({ request, forExport = false, viewerEmail }, ref) => {
    const { currentUser } = useApp();
    const v = request.vendorMaster;
    if (!v) return null;
    const code = vendorCodeVisible(request, viewerEmail ?? currentUser.email) ? vendorCodeOf(v) : '';
    const review = v.review;
    const signers = vendorSigners(request.steps);
    const approved = signers.approvedBy?.status === 'approved';
    // The last signature: the Checker on requests made before 2026-12-25, else the head of accounting
    const finished = signers.checker?.status === 'approved' ? signers.checker : approved ? signers.approvedBy : undefined;
    const returned = request.status === 'returned';
    const declined = request.status === 'rejected';
    const docs = new Set(v.documents);
    const kind = vendorKind(v);
    const needsPurpose = vendorNeedsPurpose(v.action);
    const isPerson = kind.type === 'individual';

    return (
      <div
        ref={ref}
        className={`${forExport ? '' : 'overflow-y-auto'} font-sans bg-white text-slate-900 text-[11px] leading-snug`}
        style={forExport ? { width: A4_WIDTH_PX } : undefined}
      >
        {/* Page 1: the requesting department */}
        <Page forExport={forExport} part="สำหรับฝ่ายงานต้นเรื่อง" docNo={v.docNo} date={v.date}>
          <Bar no="01" en="REQUEST INFORMATION" th="ข้อมูลคำขอ" />
          <p className={ROW}>
            {VENDOR_ACTIONS.map(a => (
              <Box key={a.value} on={v.action === a.value}>
                {a.label}
              </Box>
            ))}
          </p>
          {v.action === 'create' && (
            <p className={ROW}>
              <span>ประเภท:</span>
              {VENDOR_PURCHASE_CATEGORIES.map(c => (
                <Box key={c.value} on={v.purchaseCategory === c.value}>
                  {c.label}
                </Box>
              ))}
            </p>
          )}
          <div className={GRID}>
            <Cell label="ฝ่ายงาน / Department" value={v.department} />
            <Cell label="ผู้ร้องขอ / Requested by" value={v.requestedBy} />
            {/* What the form no longer asks shows only on an older request that has it */}
            {(v.action !== 'create' || v.oldVendorCode) && <Cell label="Vendor Code เดิม" value={v.oldVendorCode} />}
            {v.neededBy && <Cell label="วันที่ต้องการใช้งาน" value={thaiIsoDate(v.neededBy)} />}
            {(needsPurpose || v.purpose) && <Cell label="วัตถุประสงค์ / เหตุผลที่ขอ" value={v.purpose} />}
            {v.goodsServices && <Cell label="ประเภทสินค้า / บริการ" value={v.goodsServices} />}
          </div>
          <p className="mt-1.5">
            กรณีเปลี่ยนแปลง ระบุข้อมูลเดิมและข้อมูลใหม่:{' '}
            <span className="font-semibold whitespace-pre-line">{v.changeDetail || '-'}</span>
          </p>

          <Bar no="02" en="VENDOR INFORMATION" th="ข้อมูลผู้ขาย" />
          <p className={ROW}>
            {VENDOR_TYPES.map(t => (
              <Box key={t.value} on={kind.type === t.value}>
                {t.label}
              </Box>
            ))}
            <span className="ml-2">ประเภทย่อย:</span>
            {VENDOR_SUBTYPES.filter(s => s.type === kind.type).map(s => (
              <Box key={s.value} on={kind.subtype === s.value}>
                {s.label}
              </Box>
            ))}
            {!isPerson && (
              <>
                <span className="ml-2">VAT:</span>
                <Box on={v.vatRegistered}>จดทะเบียน</Box>
                <Box on={!v.vatRegistered}>ไม่จดทะเบียน</Box>
                {kind.subtype !== 'foreign' && v.limitedCompany !== undefined && <Box on={v.limitedCompany}>บริษัทจำกัด</Box>}
              </>
            )}
          </p>
          {isPerson ? (
            <div className={GRID}>
              <Cell label="ชื่อ-นามสกุล" value={v.nameTh} />
              <Cell label="เลขบัตรประชาชน" value={v.taxId} />
              <Cell label="ที่อยู่ตามบัตรประชาชน" value={v.address} />
              <Cell label="ผู้ติดต่อ / โทรศัพท์" value={v.contact} />
              {v.quotationRef && <Cell label="เลขที่ใบแจ้งหนี้ / ใบเสนอราคา" value={v.quotationRef} full />}
            </div>
          ) : (
            <div className={GRID}>
              <Cell label="ชื่อภาษาไทย" value={v.nameTh} />
              <Cell label="ชื่อภาษาอังกฤษ" value={v.nameEn} />
              <Cell label="เลขประจำตัวผู้เสียภาษี" value={v.taxId} />
              <Cell label="สำนักงานใหญ่ / สาขา (ระบุรหัส)" value={v.branch} />
              <Cell label="ที่อยู่ตามเอกสารภาษี" value={v.address} />
              <Cell label="ชื่อผู้ติดต่อ / โทรศัพท์ / Email" value={v.contact} />
              <Cell label="Payment Term / เงื่อนไขชำระเงิน" value={v.paymentTerm} />
              {v.quotationRef && <Cell label="เลขที่ใบแจ้งหนี้ / ใบเสนอราคา" value={v.quotationRef} />}
            </div>
          )}

          <Bar no="03" en="BANK INFORMATION" th="ข้อมูลบัญชีธนาคาร" />
          <div className={GRID}>
            <Cell label="ธนาคาร / สาขา" value={v.bankName} />
            <Cell label="ชื่อบัญชีธนาคาร" value={v.bankAccountName} />
            <Cell label="เลขที่บัญชีธนาคาร" value={v.bankAccountNo} />
            <Cell label="สกุลเงิน / Currency" value={v.currency} />
            {(v.swiftCode || v.iban) && (
              <>
                <Cell label="SWIFT / BIC Code" value={v.swiftCode} />
                <Cell label="IBAN" value={v.iban} />
              </>
            )}
          </div>

          <Bar no="04" en="SUPPORTING DOCUMENTS" th="เอกสารประกอบ" />
          <p className={ROW}>
            {vendorDocumentBoxes(v).map(doc => (
              <Box key={doc} on={docs.has(doc)}>
                {doc}
              </Box>
            ))}
            <Box on={!!v.otherDocument}>อื่น ๆ {v.otherDocument && <strong>{v.otherDocument}</strong>}</Box>
          </p>
          <p className="mt-1.5">รับรองว่าข้อมูลและเอกสารที่นำส่งถูกต้องครบถ้วนตามที่ตรวจสอบได้</p>
          <div className={GRID}>
            <Cell
              label="ผู้ร้องขอ"
              value={signers.requester?.status === 'approved' ? `✓ ${signers.requester.approverName}` : ''}
            />
            <Cell label="หัวหน้าฝ่ายต้นเรื่อง" value={signers.head?.status === 'approved' ? `✓ ${signers.head.approverName}` : ''} />
            <Cell label="วันที่" value={stampParts(signers.requester?.timestamp).date} />
            <Cell label="วันที่" value={signers.head?.status === 'approved' ? stampParts(signers.head.timestamp).date : ''} />
          </div>
          {v.headCheck && (
            <>
              <Bar no="H" en="HEAD CHECK" th="ผู้อนุมัติตรวจ (หัวหน้าแผนก)" />
              {/* One line, so page 1 stays on one A4 sheet; each item is in the request details */}
              <p className="mt-1.5">
                {(() => {
                  const items = vendorHeadCheckItems(v);
                  const result = (key: string, fixed?: 'na') => v.headCheck?.results[key] ?? (fixed ? 'na' : undefined);
                  const missing = items.filter(i => result(i.key, i.fixed) === 'incomplete').map(i => i.label);
                  const done = items.filter(i => result(i.key, i.fixed) === 'complete').length;
                  const na = items.filter(i => result(i.key, i.fixed) === 'na').length;
                  return missing.length ? (
                    <>
                      ไม่ครบ: <strong>{missing.join(', ')}</strong>
                    </>
                  ) : (
                    <>
                      ผลตรวจ: <strong>ครบ {done} รายการ</strong>
                      {na > 0 && <> · ไม่เกี่ยวข้อง {na} รายการ</>}
                    </>
                  );
                })()}
              </p>
              {v.headCheck.remark && <p className="mt-1">หมายเหตุ: <strong>{v.headCheck.remark}</strong></p>}
            </>
          )}
        </Page>

        {/* Page 2: Accounting */}
        <Page forExport={forExport} part="สำหรับฝ่ายบัญชี" docNo={v.docNo} date={v.date}>
          <Bar no="C" en="COMPLIANCE" th="ความเกี่ยวข้องกับบริษัท" />
          <div className={GRID}>
            <Cell
              label="ผลการตรวจ"
              value={[complianceLabel(v.compliance), v.compliance?.natures?.length ? v.compliance.detail : ''].filter(Boolean).join('\n')}
            />
            <Cell
              label="Compliance / วันที่"
              value={[signedName({ label: '', step: signers.compliance }), signedAt({ label: '', step: signers.compliance })]
                .filter(Boolean)
                .join(' · ')}
            />
          </div>

          <Bar no="05" en="ACCOUNTING REVIEW" th="การตรวจสอบข้อมูล" />
          <div className="mt-1.5 space-y-1.5">
            <div className="grid grid-cols-[auto_auto_auto_1fr] gap-x-4 gap-y-1.5 items-center">
              {VENDOR_CHECKS.map(c => (
                <React.Fragment key={c.key}>
                  {VENDOR_CHECK_RESULTS.map(r => (
                    <Box key={r.value} on={review?.checks[c.key] === r.value}>
                      {r.label}
                    </Box>
                  ))}
                  <span>{c.label}</span>
                </React.Fragment>
              ))}
            </div>
            <p>
              หลักฐาน / วิธีการยืนยันบัญชีธนาคาร: <strong>{review?.bankEvidence || '-'}</strong>
            </p>
            <p>
              หมายเหตุ / รายการที่ต้องแก้ไข: <strong>{review?.remark || '-'}</strong>
            </p>
          </div>

          <Bar no="06" en="MASTER DATA SETUP" th="ข้อมูลสำหรับบันทึกใน SunSystems" />
          <div className={GRID}>
            {VENDOR_SETUP_FIELDS.filter(f => f.key !== 'effectiveDate').map(f => (
              <Cell
                key={f.key}
                label={f.key === 'status' ? 'สถานะ Vendor / Effective Date' : f.label}
                value={
                  !review
                    ? ''
                    : f.key === 'vendorCode'
                      ? code
                      : f.key === 'status'
                        ? [review.setup.status, thaiIsoDate(review.setup.effectiveDate)].filter(Boolean).join(' / ')
                        : review.setup[f.key]
                }
              />
            ))}
          </div>

          <Bar no="07" en="APPROVAL & SYSTEM CONTROL" th="การอนุมัติและบันทึกข้อมูล" />
          <p className={ROW}>
            <span>ผลการพิจารณา:</span>
            <Box on={approved}>อนุมัติ</Box>
            <Box on={declined}>ไม่อนุมัติ</Box>
            <Box on={returned}>ส่งกลับแก้ไข</Box>
          </p>
          <div className={GRID}>
            <SignPair
              left={{ label: 'เจ้าหน้าที่บัญชี / Checked by & Maker', step: signers.checkedBy }}
              right={{ label: 'หัวหน้าบัญชี / Approved by', step: signers.approvedBy }}
            />
            {/* Requests made before 2026-12-25 had separate Maker and Checker steps */}
            {(signers.maker || signers.checker) && (
              <SignPair
                withTime
                left={{ label: 'ผู้บันทึก / Maker', step: signers.maker }}
                right={{ label: 'ผู้ตรวจสอบหลังบันทึก / Checker', step: signers.checker }}
              />
            )}
          </div>
          <p className="mt-1.5">
            วันที่แจ้งผล / Vendor Code กลับต้นเรื่อง:{' '}
            <strong>
              {(v.checker
                ? [thaiIsoDate(v.checker.notifiedDate), code]
                : approved
                  ? [stampParts(signers.approvedBy?.timestamp).date, code]
                  : []
              )
                .filter(Boolean)
                .join(' / ') || '-'}
            </strong>
          </p>
          <p className="mt-1.5 text-[9px] text-slate-600">{VENDOR_FOOTNOTE}</p>

          {/* Once every step is done: the result to pass on to the requester and the vendor */}
          {request.status === 'approved' && (
            <div className="mt-3 border-2 border-emerald-600 rounded-md overflow-hidden">
              <div className="px-2 py-1 bg-emerald-600 text-white font-bold text-[12px] flex justify-between">
                <span>✓ อนุมัติแล้ว | สรุปข้อมูลผู้ขายสำหรับแจ้งต้นเรื่อง / ผู้ขาย</span>
                <span className="font-semibold text-[10px]">
                  {finished && `บันทึกเสร็จ ${stampParts(finished.timestamp).date}`}
                </span>
              </div>
              <div className="px-3 py-2 grid grid-cols-[130px_1fr] gap-x-2 gap-y-0.5">
                <span className="text-slate-600">Vendor Code</span>
                <strong className="text-[14px] tracking-wide">{code || '-'}</strong>
                <span className="text-slate-600">ชื่อผู้ขาย</span>
                <strong>{[v.nameTh, v.nameEn].filter(Boolean).join(' / ')}</strong>
                <span className="text-slate-600">เลขผู้เสียภาษี / สาขา</span>
                <strong>{[v.taxId, v.branch].filter(Boolean).join(' / ') || '-'}</strong>
                <span className="text-slate-600">Payment Term</span>
                <strong>{review?.setup.paymentTerm || v.paymentTerm || '-'}</strong>
                <span className="text-slate-600">บัญชีรับชำระเงิน</span>
                <strong>
                  {[v.bankName, v.bankAccountNo && maskAccount(v.bankAccountNo), v.currency].filter(Boolean).join(' · ') || '-'}
                </strong>
                <span className="text-slate-600">สถานะ / มีผลตั้งแต่</span>
                <strong>
                  {[review?.setup.status, thaiIsoDate(review?.setup.effectiveDate)].filter(Boolean).join(' / ') || '-'}
                </strong>
              </div>
            </div>
          )}
        </Page>
      </div>
    );
  }
);
VendorMasterDocument.displayName = 'VendorMasterDocument';
