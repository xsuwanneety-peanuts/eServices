import { DocumentRequest } from '../types';
import {
  IT_RATING_LABELS,
  durationText,
  stampParts,
  thaiDateTime,
  workDuration,
} from './itRequest';
import { poDate } from './poRequest';
import { constructionLines, formatBaht, formatCount, quotationPeriod } from './quotation';
import {
  VENDOR_CHECKS,
  VENDOR_SETUP_FIELDS,
  actionLabel,
  checkResultLabel,
  thaiIsoDate,
  complianceLabel,
  headResultLabel,
  vendorDocumentRows,
  vendorHeadCheckItems,
  purchaseCategoryLabel,
  vendorCodeOf,
  vendorCodeVisible,
  vendorKind,
  vendorKindLabel,
} from './vendorMaster';

/** One labelled value of a request. Long or multi-line text takes the full width. */
export interface DetailField {
  label: string;
  value: string;
  wide?: boolean;
}

/** A titled group of fields in the request window. */
export interface DetailSection {
  title?: string;
  fields: DetailField[];
  /** Documents with their files, shown in place of the list of attachments. */
  documents?: { name: string; files: NonNullable<DocumentRequest['attachments']> }[];
}

const URGENCY_LABELS: Record<DocumentRequest['urgency'], string> = {
  low: 'ต่ำ',
  medium: 'ปานกลาง',
  high: 'สูง',
  critical: 'วิกฤต',
};
const IMPACT_LABELS: Record<NonNullable<DocumentRequest['impact']>, string> = {
  individual: 'รายบุคคล',
  department: 'ทั้งแผนก',
  organization: 'ทั้งองค์กร',
};

const isLong = (value: string) => value.includes('\n') || value.length > 60;
const field = (label: string, value: string | undefined, wide?: boolean): DetailField => ({
  label,
  value: value ?? '',
  wide: wide ?? isLong(value ?? ''),
});
/** Drops fields with nothing in them, and sections left with no fields. */
const clean = (sections: DetailSection[]): DetailSection[] =>
  sections
    .map(section => ({ ...section, fields: section.fields.filter(f => f.value.trim()) }))
    .filter(section => section.fields.length > 0 || !!section.documents?.length);

/**
 * What a request says, grouped for reading: every kind of form (memo, IT & Request Form,
 * department-built forms, the original IT forms) comes out as the same sections of fields.
 * `viewerEmail`: who is reading (a Vendor Code is hidden from the requester until approval).
 */
export const requestDetailSections = (request: DocumentRequest, viewerEmail = ''): DetailSection[] => {
  const { memo, itRequest } = request;

  if (memo) {
    return clean([
      {
        fields: [
          field('ที่', memo.docNo),
          field('วันที่', memo.date),
          field('เรียน', memo.to),
          field('จาก', request.requestorName),
          field('เรื่อง', request.title, true),
        ],
      },
      { title: 'สรุปความเป็นมา', fields: [field('', memo.background, true)] },
      { title: 'สรุปสาระสำคัญ', fields: [field('', memo.summary, true)] },
    ]);
  }

  if (itRequest) {
    const { work, acceptance } = itRequest;
    const issued = stampParts(request.createdAt);
    return clean([
      {
        title: '1. ผู้ออกใบสั่งงาน',
        fields: [
          field('ชื่อผู้ร้องขอ', request.requestorName),
          field('ฝ่าย / แผนก', request.requestorDepartment, false),
          field('E-mail', itRequest.userLogin, false),
          field('วันที่ออกใบสั่งงาน', `${issued.date} ${issued.time}`.trim()),
          field('เบอร์โทร', itRequest.phone),
          field('สถานที่', itRequest.location),
          field('ผู้ครอบครองทรัพย์สิน', itRequest.assetHolder),
        ],
      },
      {
        title: 'รายการ',
        fields: [
          ...itRequest.items.map(item =>
            field(item.type, [item.assetNo && `เลขทะเบียน ${item.assetNo}`, item.detail].filter(Boolean).join(' · ') || '✓', true)
          ),
          field('สาเหตุ / อาการ', itRequest.symptom, true),
        ],
      },
      ...(work
        ? [
            {
              title: '2. ผู้รับใบสั่งงาน IT',
              fields: [
                field(
                  'การวินิจฉัย',
                  [work.urgency === 'urgent' ? 'ด่วน' : `รอได้ ${work.waitDays ?? 0} วัน`, ...work.impacts].join(', '),
                  false
                ),
                field('ประมาณการเวลา', durationText(work.estimate)),
                field('การดำเนินการ', [...work.actions, ...work.kinds].join(', '), false),
                field('รวมเวลาดำเนินการเสร็จจริง', durationText(workDuration(work))),
                field('วันที่เริ่ม', thaiDateTime(work.startAt)),
                field('วันที่สิ้นสุด', thaiDateTime(work.endAt)),
                field('สาเหตุ / แนวทางแก้ไข / การดำเนินการ', work.solution, true),
              ],
            },
            {
              title: '3. การส่งมอบงาน',
              fields: [
                field('ค่าใช้จ่าย', work.cost > 0 ? `${work.cost.toLocaleString()} บาท` : 'ไม่มีค่าใช้จ่าย'),
                field('อุปกรณ์ที่ใช้', work.equipmentUsed.join(', '), false),
                field('อ้างอิงใบเบิกเลขที่', work.requisitionNo),
                field('วันที่ใบเบิก', work.requisitionDate ? thaiDateTime(`${work.requisitionDate}T00:00`).split(' ')[0] : ''),
                field('รหัสทรัพย์สินที่ตัดทำลาย', work.disposedAssetNo),
                field('รหัสทรัพย์สินที่ต้องโอนย้าย', work.transferredAssetNo),
              ],
            },
          ]
        : []),
      ...(acceptance
        ? [
            {
              title: 'ประเมินความพึงพอใจ',
              fields: [
                ...IT_RATING_LABELS.map(r => field(r.label, `${acceptance.ratings[r.key]} / 5`, false)),
                field('หมายเหตุ / ข้อเสนอแนะ', acceptance.remark, true),
              ],
            },
          ]
        : []),
    ]);
  }

  if (request.poRequest) {
    const po = request.poRequest;
    return clean([
      {
        fields: [
          field("Client's Reference Number", po.refNo, false),
          field('Date Of Request', po.requestDate, false),
          field('Requested Form (Client Name)', po.clientName),
          field("Requested By (Person's Name)", request.requestorName),
          field('Expected Date Of Completion', poDate(po.expectedDate), false),
          field('Attention To', po.attentionTo, false),
        ],
      },
      {
        title: 'Description Of Request',
        fields: [field('เรียน', po.to, false), field('', po.description, true)],
      },
    ]);
  }

  if (request.quotation) {
    const q = request.quotation;
    return clean([
      {
        fields: [
          field('เลขที่', q.docNo, false),
          field('วันที่', q.date, false),
          field('ประเภท', q.insuranceType, false),
          field('ผู้เอาประกันภัย', q.insured, false),
          field('โครงการ', q.project, false),
          field('จำนวนผู้เข้าร่วม', q.participants ? `${formatCount(q.participants)} ราย` : '', false),
        ],
      },
      {
        title: 'ทรัพย์สินและระยะเวลา',
        fields: [
          field('สถานที่ตั้งทรัพย์สิน', q.location),
          field('ลักษณะสิ่งปลูกสร้าง', constructionLines(q).join('\n'), true),
          field('สถานที่ใช้เป็น', q.occupancy),
          field('ระยะเวลาเอาประกันภัย', quotationPeriod(q)),
          field('ทรัพย์สินที่เอาประกันภัย', q.propertyInsured),
        ],
      },
      {
        title: 'ความคุ้มครองและเบี้ยประกันภัย',
        fields: [
          field('ความคุ้มครอง', q.coverage, true),
          field('จำกัดวงเงินความรับผิด', `${formatBaht(q.liabilityLimit)} บาท ต่อครั้งและตลอดระยะเวลาเอาประกันภัย`),
          field('ทุนประกันภัย', `${formatBaht(q.sumInsured)} บาท ต่อราย`, false),
          field('เบี้ยประกันภัยรวม', `${formatBaht(q.premium)} บาท`, false),
          field('ข้อยกเว้น', q.exclusions.map((e, i) => `${i + 1}. ${e}`).join('\n'), true),
          field('ข้อเสนอมีผลภายใน', q.validityDays ? `${q.validityDays} วัน` : '', false),
        ],
      },
    ]);
  }

  if (request.vendorMaster) {
    const v = request.vendorMaster;
    const review = v.review;
    const code = vendorCodeVisible(request, viewerEmail) ? vendorCodeOf(v) : '';
    const isPerson = vendorKind(v).type === 'individual';
    return clean([
      {
        title: '01 ข้อมูลคำขอ',
        fields: [
          field('ประเภทคำขอ', actionLabel(v.action), false),
          field('ประเภท', purchaseCategoryLabel(v.purchaseCategory), false),
          field('ฝ่ายงาน', v.department, false),
          field('ผู้ร้องขอ', v.requestedBy, false),
          field('Vendor Code เดิม', v.oldVendorCode, false),
          field('วันที่ต้องการใช้งาน', thaiIsoDate(v.neededBy), false),
          field('ประเภทสินค้า / บริการ', v.goodsServices),
          field('วัตถุประสงค์ / เหตุผลที่ขอ', v.purpose, true),
          field('ข้อมูลเดิมและข้อมูลใหม่', v.changeDetail, true),
        ],
      },
      {
        title: '02 ข้อมูลผู้ขาย',
        fields: [
          ...(isPerson
            ? [
                field('ประเภทผู้ขาย', vendorKindLabel(v), false),
                field('ชื่อ-นามสกุล', v.nameTh),
                field('เลขบัตรประชาชน', v.taxId, false),
                field('ที่อยู่ตามบัตรประชาชน', v.address, true),
                field('ผู้ติดต่อ / โทรศัพท์', v.contact),
                field('Payment Term', v.paymentTerm, false),
              ]
            : [
                field('ประเภทผู้ขาย', `${vendorKindLabel(v)} · VAT ${v.vatRegistered ? 'จดทะเบียน' : 'ไม่จดทะเบียน'}`, false),
                field('ชื่อภาษาไทย', v.nameTh),
                field('ชื่อภาษาอังกฤษ', v.nameEn),
                field('เลขประจำตัวผู้เสียภาษี', v.taxId, false),
                field('สำนักงานใหญ่ / สาขา', v.branch, false),
                field('ที่อยู่ตามเอกสารภาษี', v.address, true),
                field('ผู้ติดต่อ / โทรศัพท์ / Email', v.contact),
                field('Payment Term', v.paymentTerm, false),
              ]),
          field('เลขที่ใบแจ้งหนี้ / ใบเสนอราคา', v.quotationRef, false),
          field(
            'มีในทะเบียนผู้ค้าแล้ว',
            v.duplicate ? `${v.duplicate.codes.join(', ')} · เหตุผลที่สร้างใหม่: ${v.duplicate.reason}` : '',
            true
          ),
        ],
      },
      {
        title: '03 ข้อมูลบัญชีธนาคาร',
        fields: [
          field('ธนาคาร / สาขา', v.bankName),
          field('ชื่อบัญชีธนาคาร', v.bankAccountName),
          field('เลขที่บัญชีธนาคาร', v.bankAccountNo, false),
          field('สกุลเงิน', v.currency, false),
          field('SWIFT / BIC Code', v.swiftCode, false),
          field('IBAN', v.iban, false),
        ],
      },
      {
        title: '04 เอกสารประกอบ',
        fields: [],
        documents: vendorDocumentRows(v, request.attachments ?? []),
      },
      ...(v.headCheck
        ? [
            {
              title: 'ผู้อนุมัติตรวจ (หัวหน้าแผนก)',
              fields: [
                ...vendorHeadCheckItems(v).map(item =>
                  field(item.label, headResultLabel(v.headCheck?.results[item.key] ?? (item.fixed ? 'na' : undefined)), false)
                ),
                field('หมายเหตุ', v.headCheck.remark, true),
              ],
            },
          ]
        : []),
      ...(v.compliance
        ? [{ title: 'Compliance: ความเกี่ยวข้องกับบริษัท', fields: [
                field('ผลการตรวจ', complianceLabel(v.compliance), true),
                field('อธิบายเพิ่มเติม', v.compliance.natures?.length ? v.compliance.detail : '', true),
              ],
            },
          ]
        : []),
      ...(review
        ? [
            {
              title: '05 การตรวจสอบข้อมูล (ฝ่ายบัญชี)',
              fields: [
                ...VENDOR_CHECKS.map(c => field(c.label, checkResultLabel(review.checks?.[c.key]), true)),
                field('หลักฐาน / วิธีการยืนยันบัญชีธนาคาร', review.bankEvidence, true),
                field('หมายเหตุ / รายการที่ต้องแก้ไข', review.remark, true),
              ],
            },
            {
              title: '06 ข้อมูลสำหรับบันทึกใน SunSystems',
              fields: VENDOR_SETUP_FIELDS.map(f =>
                field(
                  f.label,
                  f.key === 'vendorCode' ? code : f.type === 'date' ? thaiIsoDate(review.setup[f.key]) : review.setup[f.key],
                  false
                )
              ),
            },
          ]
        : []),
      ...(v.maker || v.checker
        ? [
            {
              title: '07 การบันทึกข้อมูล',
              fields: [
                field('หมายเหตุผู้บันทึก (Maker)', v.maker?.note),
                field('วันที่แจ้งผล / Vendor Code กลับต้นเรื่อง', thaiIsoDate(v.checker?.notifiedDate), false),
                field('หมายเหตุผู้ตรวจสอบหลังบันทึก (Checker)', v.checker?.note),
              ],
            },
          ]
        : []),
    ]);
  }

  // A department-built form keeps what was typed as labelled answers
  if (request.answers?.length) {
    return clean([{ fields: request.answers.map(a => field(a.label, a.value)) }]);
  }

  // The original IT forms: a few service-desk fields and free text
  return clean([
    {
      fields: [
        field('ประเภทย่อย', request.subCategory, false),
        ...(request.impact
          ? [
              field('ความเร่งด่วน', URGENCY_LABELS[request.urgency]),
              field('ขอบเขตผลกระทบ', IMPACT_LABELS[request.impact]),
            ]
          : []),
        field('ผู้รับผิดชอบ', request.assignedTo, false),
      ],
    },
    { fields: [field('', request.details, true)] },
  ]);
};
