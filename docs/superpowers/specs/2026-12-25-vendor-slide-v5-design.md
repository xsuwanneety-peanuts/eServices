# Vendor Master: the rest of slide deck V.5 (design)

2026-12-25 · decided with the user item by item · same branch and PR as the Compliance flow and vendor types
Source: "ขั้นตอนการขอเปิด Master Data Supplier / Customer (สำหรับฝ่ายไอที) V.5" (16 slides).

Not changed (user's choice): approver = reports_to (item 1), SunSystems keeps its 9 fields and the 5
checks with "ไม่เกี่ยวข้อง" (item 5), no bank account type (item 8). File access / no edit after the
end (item 9 except self-approval) is separate work, not in this PR.

## Item 2 · purchase category (slide 9)
New required choice on "สร้างใหม่" only: สินค้า / บริการ, ส่งเสริมการขาย, ค่านายหน้า (`purchaseCategory`).
The free text "ประเภทสินค้า / บริการ" stays, optional. Shown in printed form, details, answers.

## Item 3 · head of department checks each item (slide 11)
Step 1 gets its own panel (task `vendor_head_check`). Items by type:
- บุคคลธรรมดา: ข้อมูลคำขอ (ประเภท / เหตุผล), ชื่อ-นามสกุล, เลขบัตรประจำตัวประชาชน, ที่อยู่ตามบัตรประชาชน,
  ชื่อผู้ติดต่อ / โทรศัพท์, ข้อมูลบัญชีธนาคาร, then "เอกสาร: <name>" for each of the type's documents.
- นิติบุคคล: ข้อมูลคำขอ (ประเภท / เหตุผล), ชื่อภาษาไทย / อังกฤษ, เลขประจำตัวผู้เสียภาษี, สำนักงานใหญ่ / สาขา,
  ที่อยู่ตามเอกสาร, ผู้ติดต่อ / โทรศัพท์ / Email, เงื่อนไขการชำระเงิน, ข้อมูลบัญชีธนาคาร, (ต่างประเทศ: SWIFT / IBAN),
  then the type's documents.
Each item: ครบ / ไม่ครบ. A document the request does not need (not required and no file) is set to
ไม่เกี่ยวข้อง by the system. Any ไม่ครบ → approve is disabled; send back needs a remark.
Approve = "อนุมัติ (ส่งต่อ Compliance)". The result is kept (`headCheck`) and printed.

## Item 4 · Compliance detail (slide 12)
เกี่ยวข้อง requires: at least one nature (12 listed + อื่น ๆ, which needs text) and the related
person's name. A free "อธิบายเพิ่มเติม" stays optional. ไม่เกี่ยวข้อง hides the rest.
Natures: มีผู้ถือหุ้นร่วมกัน, ผู้ถือหุ้น, บริษัทใหญ่ลำดับสูงสุด, บริษัทใหญ่, มีบริษัทใหญ่ร่วมกัน,
การร่วมค้าของบริษัทในกลุ่มเดียวกัน, การร่วมค้าของบริษัทใหญ่, มีบริษัทใหญ่ลำดับสูงสุดร่วมกัน,
บริษัทร่วมของบริษัทใหญ่ลำดับสูงสุด, การร่วมค้าของบริษัทใหญ่ลำดับสูงสุด, บริษัทในเครือของบริษัทใหญ่ลำดับสูงสุด, อื่น ๆ.

## Item 6 · head of accounting sends back to the maker (slide 14)
The head of accounting's "ส่งกลับแก้ไข" becomes "ส่งกลับผู้บันทึกแก้ไข" (remark required): the request goes
back to the accounting staff who signed step 3 (same person), then returns to the head of accounting.
"ไม่อนุมัติ" (close) stays. Accounting staff sending back still goes to the requester.

## Item 7 · limited company and document notes (slide 8)
Juristic (not foreign): a tick "เป็นบริษัทจำกัด"; ticked → บอจ.5 required on create, else optional, labelled
"(แบบบริษัทจำกัด)". หนังสือรับรองบริษัท shows "อายุไม่เกิน 6 เดือน". ภ.พ.20 stays required only when VAT registered.

## Item 9 (part) · requester cannot act on their own request (slide 16)
On a Vendor request the requester may not decide any later step, admin sign-in included.

## Approaches
One sensible way for each: keep everything in the Vendor helpers (`vendorMaster.ts`, `stepFlow.ts`) as
pure, tested functions, and the panels read them; the engine stays generic.
