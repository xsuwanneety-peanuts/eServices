# Vendor Master: section 02 by vendor type (design)

2026-12-25 · short design, approved by the user · same branch and PR as the Compliance flow

## Why

The agreed process (slide "แยกเส้นทางตามประเภทคู่ค้า"): the requester picks the vendor type first, and
the form asks only for that type's data and documents, so Accounting gets a complete request the
first time.

## Types

| Type | Subtypes |
|---|---|
| บุคคลธรรมดา (`individual`) | บุคคลทั่วไป, ตัวแทน (Agent), พนักงานบริษัท |
| นิติบุคคล (`juristic`) | โบรกเกอร์, คู่ค้าทั่วไป, ต่างประเทศ |

Both are required choices. ต่างประเทศ (was a third type) is now a juristic subtype; old requests
stored as `vendorType: 'foreign'` read as นิติบุคคล · ต่างประเทศ.

## Data asked

- บุคคลธรรมดา (all three subtypes alike): ชื่อ-นามสกุล (required), เลขบัตรประชาชน (required, 13 digits,
  Thai ID check digit), ที่อยู่ตามบัตร, ผู้ติดต่อ / โทรศัพท์, เลขที่ใบแจ้งหนี้ / ใบเสนอราคา. Not asked:
  VAT, branch, English name, payment term.
- นิติบุคคล (โบรกเกอร์, คู่ค้าทั่วไป): today's fields (ชื่อไทย/อังกฤษ, เลขผู้เสียภาษี 13 digits, สำนักงานใหญ่/สาขา,
  ที่อยู่, ผู้ติดต่อ/โทรศัพท์/Email, เงื่อนไขชำระเงิน, VAT) + เลขที่ใบแจ้งหนี้ / ใบเสนอราคา.
- นิติบุคคล · ต่างประเทศ: the juristic fields, tax id optional and not 13-digit; SWIFT required on create,
  IBAN optional (as today).
- Section 03 (bank) unchanged.

## Documents (section 04)

| Type | Documents (required on "สร้างใหม่") |
|---|---|
| บุคคลธรรมดา | บัตรประชาชน, ใบแจ้งหนี้ / ใบเสนอราคา, หน้าบัญชีธนาคาร |
| นิติบุคคล | หนังสือรับรองบริษัท, ภ.พ.20 (required only when VAT registered), บอจ.5, ใบแจ้งหนี้ / ใบเสนอราคา, หน้าบัญชีธนาคาร |
| นิติบุคคล · ต่างประเทศ | หนังสือรับรองบริษัท (optional), ใบแจ้งหนี้ / ใบเสนอราคา, หน้าบัญชีธนาคาร |

Only the selected type's slots are shown; "อื่น ๆ" stays for every type. Change / suspend /
reactivate: no document is required.

## Shown to others

Printed form, request details and Accounting's panels show "<type> · <subtype>" and tick the type's
own document list (plus any old document names a request already has).

## Approaches

One sensible way: a type + subtype on the request and one table (in `vendorMaster.ts`) that gives
each subtype's fields, labels and documents, read by the form, the printed form and the details.
Spreading conditions through each screen was set aside: the screens would drift apart.

## Left to the builder

Field names, where validation lives (a pure function so it can be tested), how old requests map.
