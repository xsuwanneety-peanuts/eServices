# Vendor slide V.5 items — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use `- [ ]`.

**Goal:** items 2, 3, 4, 6, 7, 9 of `docs/superpowers/specs/2026-12-25-vendor-slide-v5-design.md`.
**Architecture:** pure helpers in `src/utils/vendorMaster.ts` / `src/utils/stepFlow.ts`, tested in `src/utils/vendorV5.test.ts` and `src/utils/stepFlow.test.ts`; panels in `VendorStepPanel.tsx`, form `VendorMasterModal.tsx`, print `VendorMasterDocument.tsx`, details `requestDetails.ts`, actions `AppContext.tsx`.
**Tech:** Vitest `npx vitest run --exclude src/utils/fileText.test.ts`, `npm run lint`, `npm run build` (PATH=/c/Users/suwannee_to/tools/node:$PATH).
**Spec:** `docs/superpowers/specs/2026-12-25-vendor-slide-v5-design.md`

## Global Constraints
- Branch `feat/vendor-flow-compliance`; no push / PR / deploy without asking.
- Old requests (no `purchaseCategory`, `headCheck`, `limitedCompany`, compliance `natures`) still display.
- Workflow change → new seed marker `seed-vendor-flow-head-check` replaces `wf-vendor-master` (step 1 gets `task: 'vendor_head_check'`).

## Review Focus
1. Head check: a document not required and not attached is ไม่เกี่ยวข้อง and does not block approve; a required one cannot be ไม่เกี่ยวข้อง.
2. Return to maker keeps the maker's email on step 3 (only that person or an admin can act) and step 4 goes back to waiting.
3. After return to maker, step 3 → 4 again goes through `vendorDutyConflict` (maker ≠ head of accounting).
4. Requester who is also in accounting/compliance cannot act on their own Vendor request at any step > 0.
5. Old 5-step requests (head step without task) keep plain rules (`stepsMatchFlow` false) and still print.

## Tasks
### Task 1: purchase category + limited company (items 2, 7)
Types `VendorPurchaseCategory = 'goods' | 'promotion' | 'commission'`, `purchaseCategory?`, `limitedCompany?`.
`VENDOR_PURCHASE_CATEGORIES` labels สินค้า / บริการ, ส่งเสริมการขาย, ค่านายหน้า. `vendorDocumentsFor(kind, vat, limited = false)` → บอจ.5 required only when limited; entries get `hint?` (หนังสือรับรองบริษัท: `อายุไม่เกิน 6 เดือน`, บอจ.5: `แบบบริษัทจำกัด`). `vendorRequestError`: create without category → `กรุณาเลือกประเภทของคำขอ`.
Tests: category required on create only; บอจ.5 required iff limited; hints present. Form: category radios on create; limited tick for juristic non-foreign; hints under slot names. Print/details/answers show the category.

### Task 2: head check (item 3)
`VendorHeadResult = 'complete' | 'incomplete' | 'na'`; `VendorMasterData.headCheck?: { results: Record<string, VendorHeadResult>; remark: string }`.
`vendorHeadCheckItems(data): { key: string; label: string; fixed?: 'na' }[]` per spec lists (documents as `doc:<name>` / `เอกสาร: <name>`; fixed na when not required and not in `data.documents`).
`vendorHeadCheckError(items, results): string` — missing choice → `กรุณาเลือก ครบ / ไม่ครบ ให้ทุกข้อ`; any incomplete → `มีข้อที่ไม่ครบ กรุณาส่งกลับแก้ไขพร้อมหมายเหตุ`.
Workflow step 1 `task: 'vendor_head_check'`, `vendorSigners.head` = that task or first untasked step; new marker. Panel `HeadCheckForm`: buttons อนุมัติ (ส่งต่อ Compliance) / ส่งกลับแก้ไข. Print + details show results.
Tests: items for person/juristic/foreign, fixed na, error messages, workflow step 1 task.

### Task 3: Compliance detail (item 4)
`compliance?: { related; natures?: string[]; otherNature?: string; persons?: string; detail: string }`; `VENDOR_COMPLIANCE_NATURES` (spec list, last = อื่น ๆ). `vendorComplianceError(c)` → `กรุณาเลือกว่าเกี่ยวข้องกับบริษัทหรือไม่` / `กรุณาเลือกลักษณะความเกี่ยวข้องอย่างน้อย 1 ข้อ` / `กรุณาระบุลักษณะ "อื่น ๆ"` / `กรุณาระบุชื่อ-นามสกุลบุคคลที่เกี่ยวข้อง`. `complianceLabel` lists natures and persons. Panel, print, details.
Tests: each error; label text.

### Task 4: return to maker (item 6)
`stepsForReturnToStep(steps, from, to, reason): ApprovalAuditEntry[]` — `to` → pending, signature/time cleared, approver kept; steps to+1..from → waiting, cleared; `from` comment `ส่งกลับผู้บันทึก: <reason>`. AppContext `returnToStep(requestId, toTask: StepTask, reason)` sets status in_review, current = that index, notifies its approver. ApproveForm: "ส่งกลับผู้บันทึกแก้ไข" with required remark replaces "ส่งกลับแก้ไข".
Tests in stepFlow.test.ts.

### Task 5: no self-approval (item 9 part)
`vendorSelfApproval(request, email): boolean` (Vendor request, current step > 0, email = requester). `canActOnRequest` returns false then. Test in vendorV5.test.ts.

### Task 6: Dev walk + whole-branch review.
