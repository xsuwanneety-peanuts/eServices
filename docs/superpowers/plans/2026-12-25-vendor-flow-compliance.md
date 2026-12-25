# Vendor Master flow with Compliance — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Vendor Master Request goes requester → head → Compliance → accounting staff → head of accounting; after any send-back it restarts at the head and skips a Compliance that already passed.

**Architecture:** Two optional workflow fields (`resubmitFromFirstApprover` on the workflow, `checkOnce` on a step) read by new pure functions in `src/utils/stepFlow.ts`; `AppContext` approve/resubmit call them. Only the Vendor workflow sets them. The stored `wf-vendor-master` record is replaced once through a new seed marker (same mechanism as the built-in forms).

**Tech Stack:** React 19 + TypeScript, Vite, Vitest (`npm.cmd test`), `npm.cmd run lint` (tsc).

**Spec:** `docs/superpowers/specs/2026-12-25-vendor-flow-compliance-design.md`

## Global Constraints

- Work on branch `feat/vendor-flow-compliance` from `main` (`3b6fa7e`). No push, PR or deploy without asking the user.
- Workflow page (`WorkflowBuilderView.tsx`) is not changed; it already keeps unknown step/workflow fields (`{...step, ...patch}`).
- Flows that do not set the new fields behave exactly as today (resubmit goes to the returning step, approve goes to `current + 1`).
- Head of accounting: `approverType: 'employee'`, `approverEmployeeId: 'emp-1797905214162'` (มนวรรธน์ จันทร์ชั่ง, ผู้ช่วยผู้อำนวยการ).
- Compliance department id: `compliance_legal`. Accounting: `VENDOR_DEPARTMENT` (`accounting_tax`).
- Thai UI copy as given in the tasks below.
- On this laptop: `npm.cmd` (not `npm`), Node at `C:\Users\suwannee_to\tools\node` on PATH. `npm install` rewrites `package-lock.json`: never commit that.

## Review Focus

1. Send-back by **Compliance** must make Compliance check again (its step is `rejected`, not `approved`, so it is not skipped) — test in Task 1.
2. Send-back by the **head of accounting** restarts at head, skips Compliance, and re-opens accounting staff with fresh department fields (not the old signer only) — test in Task 1.
3. A flow without the new fields resubmits to the returning step with its approver kept (today's behaviour) — test in Task 1.
4. The same person cannot sign accounting staff (step 3) and head of accounting (step 4) — test in Task 3 (`vendorDutyConflict`).
5. The requester sees no Vendor Code until the request is approved; accounting and the head do — test in Task 3 (`vendorCodeVisible`).

---

### Task 1: Step-flow engine (pure functions)

**Files:**
- Create: `src/utils/stepFlow.ts`
- Create: `src/utils/stepFlow.test.ts`
- Modify: `src/types.ts` (`ApprovalStepConfig.checkOnce?: boolean` — "ตรวจครั้งเดียว: skipped when it already has an approved signature"; `WorkflowDefinition.resubmitFromFirstApprover?: boolean` — "after a send-back, the fixed request starts again at step 1")

**Interfaces:**
- Produces:
  - `nextStepIndex(steps: ApprovalAuditEntry[], config: ApprovalStepConfig[] | undefined, from: number): number` — first `i > from` that is not (`config?.[i]?.checkOnce && steps[i].status === 'approved'`); `steps.length` when none (= final).
  - `resubmitStartIndex(workflow: Pick<WorkflowDefinition, 'resubmitFromFirstApprover'> | undefined, returnedAt: number): number` — `1` when the flag is set, else `returnedAt`.
  - `stepsForResubmit(steps: ApprovalAuditEntry[], config: ApprovalStepConfig[] | undefined, start: number, returnedAt: number, fresh: (idx: number) => Partial<ApprovalAuditEntry>): ApprovalAuditEntry[]` — leaves step 0 and steps after `returnedAt` untouched. When `start === returnedAt`: that step becomes `pending`, `timestamp`/`digitalSignatureHash` cleared, comment `ตีกลับครั้งก่อน: <reason>` (reason = old comment without leading `ตีกลับ: `), approver fields kept (today's behaviour, moved from AppContext). When `start < returnedAt`: step `start` → `pending` + `fresh(start)`, comment cleared; steps between → kept if `checkOnce` and `approved`, else `waiting` + `fresh(idx)`, signature and comment cleared; step `returnedAt` → `waiting` + `fresh(returnedAt)` + the `ตีกลับครั้งก่อน:` comment.

- [ ] **Step 1: Write the failing tests** in `src/utils/stepFlow.test.ts` with a 5-step fixture (0 requester approved, 1 head, 2 compliance `checkOnce`, 3 staff, 4 head of accounting):
  - `nextStepIndex` from 1 skips approved compliance → `3`; from 1 with compliance `rejected` → `2`; from 4 → `5`; with `config` undefined → `from + 1`.
  - `resubmitStartIndex({ resubmitFromFirstApprover: true }, 4)` → `1`; `(undefined, 3)` → `3`.
  - Returned at 4 (status `rejected`, comment `ตีกลับ: เลขบัญชีผิด`), start 1: step 1 `pending`; step 2 unchanged (still `approved` with its signature); step 3 `waiting` with `fresh(3)` fields and no `timestamp`; step 4 `waiting`, comment `ตีกลับครั้งก่อน: เลขบัญชีผิด`.
  - Returned at 2 (compliance rejected), start 1: step 2 `waiting` (not skipped).
  - Old behaviour: start = returnedAt = 3 → step 3 `pending`, `approverEmail` unchanged, comment `ตีกลับครั้งก่อน: …`; `fresh` not called.
- [ ] **Step 2: Run** `npm.cmd test -- src/utils/stepFlow.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the three functions and the two type fields.
- [ ] **Step 4: Run** `npm.cmd test -- src/utils/stepFlow.test.ts` and `npm.cmd run lint` — Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `git add src/utils/stepFlow.ts src/utils/stepFlow.test.ts src/types.ts && git commit -m "feat(flow): check-once steps and resubmit from the first approver"`

### Task 2: Use the engine in approve and resubmit

**Files:**
- Modify: `src/context/AppContext.tsx` (`approveRequest` ~line 1145, `resubmitRequest` ~line 1383)

**Interfaces:**
- Consumes: Task 1 functions; existing `approverFields(step, requestorId, employees)`.

- [ ] **Step 1: `approveRequest`:** `const wfSteps = workflows.find(w => w.id === req.workflowId)?.steps; const next = nextStepIndex(req.steps, wfSteps, currentStep); const isFinalStep = next >= totalSteps;` — set `updatedSteps[next]` to `pending` (instead of `currentStep + 1`), email the approver of `next`, `currentStepIndex: isFinalStep ? currentStep : next`. `nextStepConfig` = `wfSteps?.[next]`.
- [ ] **Step 2: `resubmitRequest`:** `const wf = workflows.find(w => w.id === req.workflowId); const start = resubmitStartIndex(wf, returnedAt);` steps = `stepsForResubmit(r.steps, wf?.steps, start, returnedAt, idx => wf?.steps[idx]?.approverType === 'requester_picks' ? {} : approverFields(wf?.steps[idx], r.requestorId, employees))`, then step 0 gets the resubmit note as today; `currentStepIndex: start`; the "ส่งใหม่หลังแก้ไข" email goes to `steps[start]` (skip when its `approverEmail` is empty, as today).
- [ ] **Step 3: Run** `npm.cmd test` and `npm.cmd run lint` — Expected: all PASS.
- [ ] **Step 4: Commit** `git commit -am "feat(flow): approve and resubmit follow the workflow's step options"`

### Task 3: Vendor workflow, Compliance data and helpers

**Files:**
- Modify: `src/types.ts` (`StepTask` + `'vendor_compliance'` with doc line "Compliance records whether the vendor is related to the company"; `VendorMasterData.compliance?: { related: boolean; detail: string }`)
- Modify: `src/utils/vendorMaster.ts`
- Modify: `src/context/AppContext.tsx` (seed chain ~line 595)
- Create: `src/utils/vendorMaster.test.ts`

**Interfaces:**
- Produces:
  - `VENDOR_WORKFLOW` (same id `wf-vendor-master`): `resubmitFromFirstApprover: true`; description `ผู้ขอ → หัวหน้าแผนก → Compliance → เจ้าหน้าที่บัญชี → หัวหน้าบัญชี`; steps (all `sendEmailNotification: true`, `slaHours: 24` except step 0 `0`):
    0 `wf-vendor-master-requester` ผู้ขอ / requester ·
    1 `wf-vendor-master-head` หัวหน้าแผนก / `reports_to` ·
    2 `wf-vendor-master-compliance` `Compliance / ตรวจความเกี่ยวข้อง`, roleName `Compliance`, `department` `compliance_legal`, task `vendor_compliance`, `checkOnce: true` ·
    3 `wf-vendor-master-review` `เจ้าหน้าที่บัญชี / Checked by & Maker`, roleName `เจ้าหน้าที่บัญชี`, `department` `accounting_tax`, task `vendor_review` ·
    4 `wf-vendor-master-approve` `หัวหน้าบัญชี / Approved by`, roleName `หัวหน้าบัญชี`, `employee` `emp-1797905214162`, task `vendor_approve`.
  - `VENDOR_FLOW_V2_MARKER = 'seed-vendor-flow-compliance'`; AppContext adds after the `VENDOR_SEED_MARKER` call: `seedCollectionsOnce({ workflows: [VENDOR_WORKFLOW] }, VENDOR_FLOW_V2_MARKER, 1500)` (overwrites the stored record once, on the next admin sign-in).
  - `vendorSigners(steps)` gains `compliance: steps.find(s => s.task === 'vendor_compliance')`.
  - `vendorCodeVisible(request: Pick<DocumentRequest, 'status' | 'requestorEmail'>, viewerEmail: string): boolean` — `status === 'approved'` or viewer (case-insensitive) is not the requester.
  - `vendorAnswers(data, withCode = true)` — omits the `Vendor Code` row when `withCode` is false.
  - `complianceLabel(c?: VendorMasterData['compliance']): string` — `ไม่เกี่ยวข้องกับบริษัท`, or `เกี่ยวข้องกับบริษัท: <detail>`, `''` when unset.
  - Update the file's header comment and `VENDOR_FOOTNOTE` keeps its meaning (staff may not approve their own entry).

- [ ] **Step 1: Write the failing tests** in `src/utils/vendorMaster.test.ts`: `VENDOR_WORKFLOW.steps.map(s => s.task)` equals `[undefined, undefined, 'vendor_compliance', 'vendor_review', 'vendor_approve']`; step 2 `checkOnce` true and `approverDepartmentId` `compliance_legal`; step 4 `approverEmployeeId` `emp-1797905214162`; `resubmitFromFirstApprover` true; `vendorDutyConflict('vendor_approve', steps, '<staff email>')` non-empty when that email approved `vendor_review`, `''` for another email; `vendorCodeVisible` false for the requester while `in_review`, true for the requester when `approved`, true for another viewer while `in_review`; `vendorAnswers(data, false)` has no `Vendor Code` label; `complianceLabel` both cases.
- [ ] **Step 2: Run** `npm.cmd test -- src/utils/vendorMaster.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the types, workflow, helpers and the seed call.
- [ ] **Step 4: Run** `npm.cmd test` and `npm.cmd run lint` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -am "feat(vendor): Compliance step and two accounting steps in the Vendor flow"` (add the new test file first).

### Task 4: Vendor screens and printed form

**Files:**
- Modify: `src/components/VendorStepPanel.tsx`
- Modify: `src/components/VendorMasterDocument.tsx`, `src/components/PrintSlipModal.tsx` (pass viewer)
- Modify: `src/utils/requestDetails.ts`, `src/components/RequestDetails.tsx` (pass viewer)
- Modify: `src/context/AppContext.tsx` (`approveRequest`: `vendorAnswers(vendorMaster, isFinalStep)`; completion notification `stepTitle` for a vendor request = `อนุมัติเรียบร้อย · Vendor Code: <code>` when a code exists)

**Interfaces:**
- Consumes: Task 3 helpers, `approveRequest(id, comment, undefined, vendorRecord)`.

- [ ] **Step 1: `ComplianceForm`** (task `vendor_compliance`), panel title `Compliance: ความเกี่ยวข้องกับบริษัท`: radio `ไม่เกี่ยวข้อง` / `เกี่ยวข้อง`; when เกี่ยวข้อง a required textarea `เกี่ยวข้องอย่างไร`; errors `กรุณาเลือกว่าเกี่ยวข้องกับบริษัทหรือไม่` / `กรุณาระบุว่าเกี่ยวข้องอย่างไร`; buttons `ผ่าน ส่งต่อฝ่ายบัญชี` → `approveRequest(id, complianceLabel(c), undefined, { compliance: c })` and `ส่งกลับแก้ไข` → `onReturn`. Show the vendor summary the other panels show.
- [ ] **Step 2: `ReviewForm`:** require `setup.vendorCode` (`กรุณากรอก Vendor Code ที่บันทึกใน SunSystems`); comment `ตรวจสอบและบันทึก SunSystems แล้ว ส่งให้หัวหน้าบัญชี`. `ApproveForm` panel title `07 ผลการพิจารณา (หัวหน้าบัญชี / Approved by)`. Keep `MakerForm`/`CheckerForm` for requests made before this change.
- [ ] **Step 3: Document and details:** Compliance answer + signature shown (document: a line/cell before section 05; details: section `Compliance`); section 07 signatures `เจ้าหน้าที่บัญชี / Checked by & Maker` and `หัวหน้าบัญชี / Approved by`, the Maker/Checker pair only when those steps exist; "วันที่แจ้งผล / Vendor Code กลับต้นเรื่อง" uses the head-of-accounting approval date when there is no checker; every Vendor Code shown goes through `vendorCodeVisible(request, viewerEmail)` (blank or `-` when hidden). `requestDetailSections(request, viewerEmail = '')` and `VendorMasterDocument` prop `viewerEmail?: string`; callers pass `currentUser.email`.
- [ ] **Step 4: Run** `npm.cmd test`, `npm.cmd run lint`, `npm.cmd run build` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -am "feat(vendor): Compliance panel, five signatures, code shown to the requester once approved"`

### Task 5: Check on Dev

- [ ] **Step 1:** API (tab 0) and web (tab 1) running; sign in as admin on http://localhost:3000 so the new seed marker replaces `wf-vendor-master`; confirm 5 steps on the Workflow page.
- [ ] **Step 2:** As admin (acting for each step) submit a Vendor request and walk: head → Compliance (เกี่ยวข้อง + detail) → staff (Vendor Code) → head of accounting sends back → requester fixes → head → **Compliance skipped** → staff → head approves. Check: requester view hides the code until approved; printed form shows 5 signatures and the Compliance answer; completion notification carries the code.
- [ ] **Step 3:** Repeat one send-back from Compliance and confirm Compliance is asked again.
- [ ] **Step 4:** Report to the user; ask before push/PR/deploy.
