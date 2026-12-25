# Vendor Master: new approval flow with Compliance (design)

2026-12-25 · short design (approved approach: ข)

## Why

The company agreed a new process for Vendor Master Request Form (slide "ผู้เกี่ยวข้องและหน้าที่"):
requester → head of department → Compliance → Accounting. Compliance checks every vendor once;
a request sent back later must not go through Compliance again.

## The flow

| Step | Who | Does |
|---|---|---|
| 0 ผู้ขอ | requester | fills the form, attaches documents, fixes it when sent back, gets the Vendor Code at the end |
| 1 หัวหน้าแผนก | `reports_to` of the requester | checks data and documents are complete: approve or send back |
| 2 Compliance | anyone in department `compliance_legal` | records whether the vendor is related to the company (ไม่เกี่ยวข้อง / เกี่ยวข้อง + how, required when related): pass or send back |
| 3 เจ้าหน้าที่บัญชี | anyone in department `accounting_tax` | takes the request, checks again, keys it into SunSystems and issues the Vendor Code (today's section 06 data + Vendor Code): pass on, or send back |
| 4 หัวหน้าบัญชี | employee `emp-1797905214162` มนวรรธน์ จันทร์ชั่ง (ผู้ช่วยผู้อำนวยการ), set by the user 2026-12-25 | approves (completes the request), declines, or sends back. Only now does the requester get the result and the Vendor Code by mail |

- Accounting's old 4 steps (review → approve → maker → checker) become these two steps.
- Segregation of duties: step 4 may not be signed by the person who signed step 3.
- The requester does not see the Vendor Code before step 4 approves.
- The printed document and request details show 5 signature boxes and the Compliance answer.
- The head of accounting can later be changed in the Workflow page like any `employee` step.

## Resubmission rule

After any send-back, the fixed request goes to **step 1 (head)**, not to the step that sent it back.
Moving forward, a step marked "check once" that already has an approved signature is skipped
(its signature is kept).

| Sent back by | Then |
|---|---|
| Accounting staff or head of accounting | requester → head → (Compliance skipped) → accounting staff → head of accounting |
| Compliance | requester → head → Compliance again (it never passed) |
| Head | requester → head |

## Approaches

- ก. Options in the Workflow page (admin can set them): most work, reusable, editable. Not chosen.
- **ข. Engine supports the two options for every flow; only the Vendor flow turns them on, in code;
  Workflow page unchanged. Chosen**: only Vendor needs it now, settings stay under control,
  can be exposed in the Workflow page later.
- ค. Hard-coded "if vendor, skip Compliance": fastest, but a special case in the engine. Not chosen.

## Decided

- Two optional fields: on the workflow, resubmit from the first approver (step 1) instead of the
  returning step; on a step, "check once". Set only in the Vendor workflow definition. The Workflow
  page does not show them and must keep them when a workflow is saved.
- On .41 the existing `wf-vendor-master` record is replaced on deploy (no Vendor requests exist there).

## Left to the builder

Field names, the Compliance panel's look, how the replacement of the stored workflow is triggered
(a new seed marker like the existing ones), and what the old review/maker/checker data fields become.
