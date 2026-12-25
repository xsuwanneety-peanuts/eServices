# Vendor section 02 by vendor type — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Vendor Master form asks for a type and subtype, then only that type's fields and documents; printed form and details follow.

**Architecture:** One table in `src/utils/vendorMaster.ts` (subtypes, labels, documents) plus pure helpers (`vendorKind`, `vendorDocumentsFor`, `vendorRequestError`) used by `VendorMasterModal`, `VendorMasterDocument` and `requestDetails`.

**Tech Stack:** React 19 + TypeScript, Vitest (`npx vitest run --exclude src/utils/fileText.test.ts`), `npm run lint`, `npm run build` (PATH=/c/Users/suwannee_to/tools/node:$PATH).

**Spec:** `docs/superpowers/specs/2026-12-25-vendor-types-design.md`

## Global Constraints

- Branch `feat/vendor-flow-compliance` (same PR as the Compliance flow). No push / PR / deploy without asking.
- Old requests (`vendorType: 'foreign'`, no subtype, old document names) must still display.
- Thai labels exactly as in the spec tables.

## Review Focus

1. A request saved before this change (`vendorType 'foreign'`, old `documents` names such as `หนังสือรับรองนิติบุคคล`) shows its type and its ticked documents — test in Task 1 (`vendorKind`, `vendorDocumentBoxes`).
2. A draft restored from before this change (no `vendorSubtype`) must make the requester pick a subtype before sending — test in Task 1 (`vendorRequestError`).
3. Switching type in the form must not send fields or files of the other type (e.g. VAT true, branch, a ภ.พ.20 file) — Task 2 clears hidden fields on submit; `vendorRequestError` ignores hidden slots.
4. Thai ID with a wrong check digit is refused; with dashes/spaces is accepted — test in Task 1.
5. Change / suspend / reactivate send without documents — test in Task 1.

---

### Task 1: Types table and pure helpers

**Files:** Modify `src/types.ts`, `src/utils/vendorMaster.ts`; Test `src/utils/vendorMaster.test.ts`

**Interfaces (produces):**
- `VendorType = 'juristic' | 'individual' | 'foreign'` (`'foreign'` kept only for old data); `VendorSubtype = 'person' | 'agent' | 'employee' | 'broker' | 'partner' | 'foreign'`; `VendorMasterData.vendorSubtype?: VendorSubtype`.
- `VENDOR_TYPES` = juristic, individual only (form choices). `VENDOR_SUBTYPES: { value; label; type: 'juristic' | 'individual' }[]` labels: บุคคลทั่วไป, ตัวแทน (Agent), พนักงานบริษัท, โบรกเกอร์, คู่ค้าทั่วไป, ต่างประเทศ.
- `vendorKind(data: Pick<VendorMasterData,'vendorType'|'vendorSubtype'>): { type: 'juristic' | 'individual'; subtype?: VendorSubtype }` — `'foreign'` → juristic/foreign.
- `vendorKindLabel(data): string` — e.g. `บุคคลธรรมดา · ตัวแทน (Agent)`; type only when no subtype.
- `vendorDocumentsFor(kind, vatRegistered: boolean): { name: string; required: boolean }[]` per spec table (names: `บัตรประชาชน`, `ใบแจ้งหนี้ / ใบเสนอราคา`, `หน้าบัญชีธนาคาร`, `หนังสือรับรองบริษัท`, `ภ.พ.20 (ถ้าจด VAT)`, `บอจ.5`).
- `vendorDocumentBoxes(data): string[]` — the kind's list, then any name in `data.documents` not in it (old requests).
- `validThaiId(id: string): boolean` — digits only after removing dashes/spaces, 13 digits, check digit `(11 - Σ d[i]·(13-i) mod 11) mod 10`.
- `vendorRequestError(fields: VendorRequestFields, attached: string[]): string` — `''` when OK. Moves today's checks out of the modal (old code, change detail, purpose, name, tax id, bank on create, SWIFT) and adds: subtype required (`กรุณาเลือกประเภทผู้ขาย`); individual: name (`กรุณากรอกชื่อ-นามสกุล`), `validThaiId` (`เลขบัตรประชาชนไม่ถูกต้อง`); juristic non-foreign: 13-digit tax id (today's message); foreign: SWIFT rules as today; on `create`, each required document of the kind not in `attached` → `กรุณาแนบ "<name>"`. `VendorRequestFields` = the modal's `Fields` type, exported from vendorMaster.ts.
- `vendorTypeLabel` stays (old callers) but uses `vendorKindLabel` where data is available.

- [ ] Step 1: failing tests — `vendorKind({vendorType:'foreign'})` → `{type:'juristic', subtype:'foreign'}`; `vendorKindLabel` both forms; `vendorDocumentsFor` for individual (3, all required), juristic VAT false (ภ.พ.20 not required) / true (required), foreign (หนังสือรับรองบริษัท not required, no ภ.พ.20/บอจ.5); `vendorDocumentBoxes` keeps an old name; `validThaiId('1-1017-00230-70-8')` per a known valid number and false for a changed last digit; `vendorRequestError`: missing subtype, bad Thai ID, missing required doc on create, OK on change without docs, OK full individual, foreign without SWIFT on create.
- [ ] Step 2: run → FAIL. Step 3: implement. Step 4: run tests + lint → PASS. Step 5: commit `feat(vendor): vendor types, subtypes and their documents`.

### Task 2: The requester's form

**Files:** Modify `src/components/VendorMasterModal.tsx`

- [ ] Step 1: section 02: type radios (2), subtype buttons for the chosen type (switching type clears the subtype); individual shows ชื่อ-นามสกุล (nameTh), เลขบัตรประชาชน (taxId), ที่อยู่ตามบัตร (address), ผู้ติดต่อ / โทรศัพท์ (contact), เลขที่ใบแจ้งหนี้ / ใบเสนอราคา (quotationRef); juristic shows today's fields with VAT, quotationRef label `เลขที่ใบแจ้งหนี้ / ใบเสนอราคา`; SWIFT/IBAN block when subtype is foreign.
- [ ] Step 2: section 04 slots = `vendorDocumentsFor(kind, vatRegistered)` + อื่น ๆ, `*` on required ones when action is create.
- [ ] Step 3: submit uses `vendorRequestError(fields, attachedLabels)`; sends only the kind's fields (individual: vatRegistered false, nameEn/branch/paymentTerm ''), `vendorType` = kind.type, `vendorSubtype`, files only of shown slots + อื่น ๆ, `documents` = shown slots with a file.
- [ ] Step 4: lint + build + tests PASS. Step 5: commit `feat(vendor): form asks by vendor type`.

### Task 3: Printed form and details

**Files:** Modify `src/components/VendorMasterDocument.tsx`, `src/utils/requestDetails.ts`, `vendorAnswers` in `src/utils/vendorMaster.ts`

- [ ] Step 1: printed 02: tick boxes of the two types + the subtype label; individual: cells ชื่อ-นามสกุล, เลขบัตรประชาชน, ที่อยู่ตามบัตร, ผู้ติดต่อ / โทรศัพท์, เลขที่ใบแจ้งหนี้ / ใบเสนอราคา (no VAT row); juristic: today's cells, quotation label renamed. 04: `vendorDocumentBoxes(v)`.
- [ ] Step 2: details section 02 and `vendorAnswers` use `vendorKindLabel` and the type's labels (test: `vendorAnswers` of an individual says `บุคคลธรรมดา · …` and has no VAT row).
- [ ] Step 3: tests + lint + build PASS. Step 4: commit `feat(vendor): printed form and details by vendor type`.

### Task 4: Check on Dev

- [ ] Submit one บุคคลธรรมดา · ตัวแทน and one นิติบุคคล · ต่างประเทศ request on Dev (act-as requester): required-document and Thai-ID errors appear; printed form and details show the right fields; VMR-2026-00001 (old shape) still renders.
