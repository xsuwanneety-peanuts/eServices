# สิทธิ์ดูคำร้อง และห้ามแก้ผลย้อนหลัง: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เซิร์ฟเวอร์ส่งคำร้องและไฟล์ให้เฉพาะคนที่เกี่ยวข้อง และเป็นผู้เขียนผลอนุมัติเองทั้งหมด แก้ย้อนหลังไม่ได้

**Architecture:** กฎอยู่ใน PHP สองไฟล์ที่ไม่มี I/O (`request_access.php` ใครเห็น, `request_flow.php` เดินขั้น) แล้ว `requests_api.php` เรียกใช้ เว็บส่งแค่การกระทำไปที่ `POST /api/requests/{id}/actions` และแสดงคำร้องที่เซิร์ฟเวอร์ตอบกลับ คำร้อง ประวัติ และแจ้งเตือนเขียนใน transaction เดียว

**Tech Stack:** PHP 8.3 ไม่มี Composer, SQLite (production) / SQL Server / memory (test), React 19 + TypeScript, Vitest

**Spec:** `docs/superpowers/specs/2026-12-28-request-access-design.md`

## Global Constraints

- ทำบน branch `feat/request-access` ห้าม commit ลง `main`; push, เปิด PR, merge และ deploy ต้องถามลูกพี่ก่อนทุกครั้ง
- ไม่แก้ข้อมูลพนักงาน แก้ใน `EmployeeDirectoryView.tsx` ได้แค่ข้อความอธิบาย role ผู้บริหาร
- PHP ใช้แบบเดียวกับไฟล์เดิม (`array()`, ฟังก์ชันธรรมดา); log ห้ามมีข้อมูล อีเมล หรือรหัส
- ใช้กับทุกฟอร์ม; VMR คือคำร้องที่มี `vendorMaster`
- "ทีม" = คนที่ `departmentId` ตรงกัน; เปรียบเทียบอีเมลด้วย `rule_email()`
- เวลาบนคำร้องเป็น `dd.mm.yyyy hh:mm` เวลาไทย จากนาฬิกาเซิร์ฟเวอร์
- คนที่ไม่เห็นคำร้อง ได้ 404 เสมอ ไม่ใช่ 403
- ไม่เพิ่ม dependency และ `package-lock.json` ต้องไม่เปลี่ยน

**คำสั่งทดสอบ** (Git Bash ที่ root ของ repo)

```bash
PHP="$HOME/tools/php/php.exe -c $HOME/tools/deskos-dev/php.ini"
$PHP server-php/tests/run.php     # T-PHP
npm test                          # T-WEB
npm run lint && npm run build     # T-BUILD
```

ก่อน Task 1 ให้รันทั้งสามและจดผลไว้ เครื่องนี้มี test ที่ตกอยู่แล้ว: `fileText.test.ts` 3 ข้อ (Node 22) และ OTP race 3 ข้อ (PHP บน Windows) "ผ่าน" ในแผนนี้หมายถึงไม่มีข้ออื่นตก ส่วน SQL Server ทดสอบบนเครื่องนี้ไม่ได้ เพราะไม่มี Docker

## Review Focus

1. **สวมฟอร์ม:** ส่งข้อมูล VMR แต่ใช้ workflow ที่ตัวเองสร้าง เพื่อข้าม Compliance → ต้องถูกปฏิเสธ (Task 5)
2. **แอบแนบไฟล์คนอื่น:** ใส่รหัสไฟล์ของคนอื่นในคำร้องตัวเอง → ต้องถูกปฏิเสธ (Task 5)
3. **สองคนในทีมกดพร้อมกัน หรือกดเบิ้ล:** ต้องมีผลเดียว ประวัติผลเดียว และแจ้งเตือนขั้นถัดไปครั้งเดียว (Task 6)
4. **admin อนุมัติแทน:** แผนกของ admin ต้องไม่ได้สิทธิ์เห็นคำร้องตามไปด้วย (Task 2)
5. **ย้ายแผนกขณะเปิดเว็บค้าง:** คำร้องของแผนกเดิมต้องหายจากหน้าจอโดยไม่ต้องรีเฟรช (Task 9)

## File Structure

| ไฟล์ | หน้าที่ |
|---|---|
| `server-php/lib/request_access.php` (ใหม่) | ใครเห็นคำร้อง, ช่อง `access` |
| `server-php/lib/request_flow.php` (ใหม่) | ผู้อนุมัติแต่ละขั้น, เดินขั้น, ใครทำอะไรได้ |
| `server-php/lib/requests_api.php` (ใหม่) | สร้างคำร้อง, การกระทำ, ประวัติ, แจ้งเตือน, แดชบอร์ด |
| `server-php/tools/upgrade-requests.php` (ใหม่) | ปรับคำร้องเดิม |
| `src/utils/requestActions.ts` (ใหม่) | เรียก API การกระทำ |
| `src/components/RequestHistory.tsx` (ใหม่) | "ประวัติทุกรอบ" |

---

### Task 1: ตารางประวัติ และเขียนหลายตารางพร้อมกัน

**Files:** Modify `server-php/lib/db.php`, `server-php/sql/001_schema.sql` · Test `server-php/tests/db_test.php`

**Interfaces:** Produces
- `$store->atomic(callable $fn)` บนทั้ง 3 store: คืนค่าของ `$fn`; ถ้า throw ทุกการเขียนข้างในถูกยกเลิก; ซ้อนกันได้
- ตาราง `request_history` คอลัมน์ `request_id` (field `requestId`, text)

- [ ] **Step 1: เขียน test** ในชุดที่รันกับทุก store (`$t(...)`)

```php
$t('atomic keeps all writes or none', function ($s) {
    try {
        $s->atomic(function () use ($s) {
            $s->put('requests', array('id' => 'r1', 'data' => array('title' => 'x')));
            $s->put('request_history', array('id' => 'h1', 'data' => array('requestId' => 'r1')));
            throw new RuntimeException('stop');
        });
    } catch (RuntimeException $e) {
    }
    eq($s->get('requests', 'r1'), null);
    eq($s->find('request_history', 'request_id', 'r1'), array());
});
$t('atomic nests and returns the value', function ($s) {
    eq($s->atomic(function () use ($s) {
        return $s->atomic(function () use ($s) { return $s->next_number('VMR', 2026); });
    }), 1);
});
```

- [ ] **Step 2:** รัน T-PHP คาดว่า 2 ข้อนี้ FAIL เพราะไม่มี `atomic`
- [ ] **Step 3: เขียนโค้ด** SQLite: เรียก `transaction()` เดิมที่นับ depth อยู่แล้ว · SQL Server: เพิ่มตัวนับ depth แบบเดียวกัน · memory: เก็บสำเนา `tables, clocks, numbers` แล้วคืนเมื่อ throw · เพิ่ม `request_history` ใน `store_column_map()` และใน `001_schema.sql` (index บน `request_id`, แถวใน `write_clock`) · ไม่ใส่ใน `data_collections()` จึงไม่มี API เขียนหรืออ่านตรง
- [ ] **Step 4:** รัน T-PHP คาดว่าผ่าน
- [ ] **Step 5:** `git commit -m "feat(server): request history table and atomic writes"`

### Task 2: กฎใครเห็นคำร้องและแจ้งเตือน

**Files:** Create `server-php/lib/request_access.php`, `server-php/tests/request_access_test.php` · Modify `data_rules.php`, `data_api.php`, `tests/data_rules_test.php`, `tests/data_api_test.php`

**Interfaces:** Produces
- `request_is_vendor($data): bool`
- `request_access_after($before, $after, $actingInPlace = ''): array` → `{emails, departments}` = ของเดิมใน `$before` + ผู้ถือและแผนกของทุกขั้นตั้งแต่ขั้น 1 ที่ `status` ไม่ใช่ `waiting` + `forwards[].fromEmail`; ไม่เพิ่ม `$actingInPlace` (อีเมล admin ที่ทำแทน); ตัวเล็ก ไม่ซ้ำ เรียงแล้ว
- `request_can_see($data, $user, $deptByEmail): bool`
- `departments_by_email($store): array`
- `access_key($store, $user): string` = sha1 ของ isAdmin, role, departmentId และ `updated_at` ล่าสุดของ employees
- `data_can_read($table, $data, $user, $deptByEmail = array())`
- `GET /api/data/changes` เพิ่ม `accessKey`

- [ ] **Step 1: เขียน test** คำร้องตัวอย่าง: ผู้ยื่น `req@` (hr), ขั้น 1 `head@` (sales) approved, ขั้น 2 แผนก `compliance_legal` pending, ขั้น 3 แผนก `accounting_tax` waiting

| ผู้ใช้ | VMR | Memo |
|---|---|---|
| `req@` | เห็น | เห็น |
| `head@` | เห็น | เห็น |
| คนอื่นใน sales | **ไม่เห็น** | เห็น |
| คนใน compliance_legal | เห็น | เห็น |
| คนใน accounting_tax | ไม่เห็น | ไม่เห็น |
| เพื่อนแผนก hr ของผู้ยื่น | ไม่เห็น | ไม่เห็น |
| `director`, `admin` (role เก่า) แผนกอื่น | ไม่เห็น | ไม่เห็น |
| `isAdmin` | เห็น | เห็น |

เขียนเป็นตารางวนลูป `eq(request_can_see($data, $user, $dept), $expected, $label)` แล้วเพิ่ม

```php
test('access: only grows, so an earlier signer keeps seeing a new round', function () {
    $after = ra_request(); $after['steps'][1]['status'] = 'waiting';
    ok(in_array('head@x.co', request_access_after(ra_request_with_access(), $after)['emails'], true));
});
test('access: an admin acting in place brings nobody along', function () {
    $r = ra_request(); $r['steps'][1]['approverEmail'] = 'boss@x.co';
    ok(!in_array('boss@x.co', request_access_after(null, $r, 'boss@x.co')['emails'], true));
});
test('access: a request with no access field is for its requester and admins', function () { /* head@ → false, req@ → true, admin → true */ });
test('rules: a notification is for its recipient and admins', function () { /* recipientEmail b@ : a → false, b → true, admin → true */ });
test('data: a hidden request arrives as deleted, and access is never sent', function () { /* data_handle ผ่าน da_changes */ });
test('data: accessKey changes when the user moves department', function () { /* ต่างกันก่อน/หลังแก้ departmentId ใน store */ });
```

- [ ] **Step 2:** รัน T-PHP คาดว่า test ใหม่ FAIL
- [ ] **Step 3: เขียนโค้ด** ผู้ยื่นดูจาก `requestorEmail` หรือ `requestorId` = `employeeId` · กฎเพื่อนร่วมแผนก (ไม่ใช่ VMR): มีอีเมลใน `access.emails` ที่ `$deptByEmail` ตรงกับแผนกผู้ใช้ · `data_row_out` ตัด `access` ออก · สร้าง `$deptByEmail` ครั้งเดียวต่อ request
- [ ] **Step 4: แก้ test เดิมที่ยืนยันกฎเก่า** "requests anyone reads…" และ "notifications same as requests" ให้ตรงกฎใหม่ ข้ออื่นห้ามแก้ความหมาย
- [ ] **Step 5:** รัน T-PHP คาดว่าผ่าน แล้ว `git commit -m "feat(server): only the people involved receive a request"`

### Task 3: ไฟล์แนบตามสิทธิ์คำร้อง

**Files:** Modify `server-php/lib/files_api.php` · Test `server-php/tests/files_api_test.php`

**Interfaces:** Consumes `request_can_see`, `departments_by_email` · Produces
- `request_file_ids($data): array` (ทุก `id` ที่ขึ้นต้น `rqf-` ใน `attachments`)
- `request_link_files($store, $data, $requestId, $user): bool` ตั้ง `ownerId`; คืน false ถ้ามีไฟล์ที่ไม่ใช่ (อัปโหลดโดย `$user` และ `ownerId` ว่าง) หรือ (`ownerId` = `$requestId`) และไม่ผูกอะไรเลยในกรณีนั้น

- [ ] **Step 1: เขียน test**

| สถานการณ์ | ผล |
|---|---|
| ไฟล์ผูกกับ VMR: ผู้ยื่น, ผู้อนุมัติ, admin ดาวน์โหลด | 200 |
| ไฟล์เดียวกัน: เพื่อนแผนกของหัวหน้า, ผู้บริหาร | 404 |
| ไฟล์ยังไม่ผูก: คนอัปโหลด, admin / คนอื่น | 200 / 404 |
| อัปโหลดโดยส่ง `ownerId=r1` มาเอง (kind `request`) | เก็บ `ownerId` เป็น `''` |
| ลบไฟล์ที่ผูกแล้ว: ผู้ยื่น, admin | 403 ทั้งคู่ และไฟล์ยังอยู่ |
| ลบไฟล์ที่ยังไม่ผูก: คนอัปโหลด | 200 |
| `request_link_files` กับไฟล์ของคนอื่น | false และ `ownerId` ไม่เปลี่ยน |

- [ ] **Step 2:** รัน T-PHP คาดว่า FAIL → **Step 3:** เขียนโค้ด (ไฟล์ของบทความ KB คงเดิม) → **Step 4:** รัน T-PHP คาดว่าผ่าน
- [ ] **Step 5:** `git commit -m "feat(server): request files follow the request's access"`

### Task 4: กฎเดินขั้นใน PHP

**Files:** Create `server-php/lib/request_flow.php`, `server-php/tests/request_flow_test.php`, `server-php/tests/fixtures/flow.json` · Modify `src/utils/stepFlow.test.ts`

**Interfaces:** Produces
- `flow_matches($steps, $config): bool`, `flow_next($steps, $config, $from): int`, `flow_resubmit_start($workflow, $returnedAt): int`
- `flow_resubmit($steps, $config, $start, $returnedAt, callable $fresh): array`, `flow_return_to($steps, $from, $to, $reason): array`
- `flow_approver($step, $requestorId, $employees): array` → `approverName, approverRole, approverEmail` และ `approverDepartmentId`, `task` เมื่อมี
- `flow_may_act($request, $user): string` → `''` ทำได้ · `'closed'` ไม่ได้เปิดอยู่ · `'self'` VMR ของตัวเอง · `'duty'` คนบันทึกกับคนอนุมัติคนเดียวกัน · `'not_yours'`
- `flow_record_field($task, $action): ?array` → `[ฟอร์ม, ช่อง]` เช่น `['vendorMaster','review']`

- [ ] **Step 1: สร้าง `flow.json`** จากทุกกรณีใน `stepFlow.test.ts` รูปแบบ `{name, fn, args, expected}` แล้วเพิ่ม vitest ที่วนไฟล์นี้กับฟังก์ชัน TypeScript เดิม รัน T-WEB คาดว่า**ผ่านทันที** (พิสูจน์ว่าไฟล์ตรงกับพฤติกรรมปัจจุบันก่อนย้าย)
- [ ] **Step 2: เขียน PHP test** วนไฟล์เดียวกัน `eq(...)` และเพิ่ม
  - `flow_approver`: `reports_to`, `reports_to_2` (ผ่านหัวหน้าที่ปิดบัญชี), `employee`, `department` (`ทีม <nameEn>`), หัวหน้าที่ปิดบัญชีหรือไม่ได้ตั้ง → `ยังไม่ได้กำหนดผู้อนุมัติ` และอีเมลว่าง
  - `flow_may_act`: คนที่ระบุ `''`; คนในแผนกของขั้น `''`; คนอื่น `'not_yours'`; `director` `'not_yours'`; admin `''`; admin ที่เป็นผู้ยื่น VMR `'self'`; ผู้ยื่นที่ขั้น `acceptance` ของฟอร์ม IT `''`; คนเซ็น `vendor_review` มาทำ `vendor_approve` `'duty'` รวมกรณีเป็น admin; `returned` / `approved` / `rejected` → `'closed'`
  - `flow_record_field`: ครบทุกแถวของตาราง "ช่องที่ record เขียนได้" ใน spec; `return` เขียนได้เฉพาะ `headCheck`; ขั้นที่ไม่มี task → null
- [ ] **Step 3:** รัน T-PHP คาดว่า FAIL → **Step 4:** ย้ายกฎจาก `stepFlow.ts`, `approvers.ts`, `approverFields`, `vendorDutyConflict`, `vendorSelfApproval` ชื่อแผนกภาษาอังกฤษเก็บในฟังก์ชัน `flow_department_names()` และมีชุดเดียวกันใน `flow.json` ให้ vitest เทียบกับ `CORPORATE_DEPARTMENTS`
- [ ] **Step 5:** รัน T-PHP และ T-WEB คาดว่าผ่าน แล้ว `git commit -m "feat(server): the approval flow rules in PHP"`

### Task 5: สร้างคำร้องที่เซิร์ฟเวอร์ และปิดทางแก้ตรง

**Files:** Create `server-php/lib/requests_api.php`, `server-php/tests/requests_create_test.php` · Modify `data_api.php`, `data_rules.php`, `tests/data_api_test.php`

**Interfaces:** Consumes Task 1–4 · Produces
- `request_create($store, $sent, $user, $nowMs): array` → `{request}` หรือ `{error, status}`
- `request_history_add($store, $request, $user, $action, $stepIndex, $comment, $record, $nowMs)` แถวมี `requestId, round, stepIndex, stepTitle, action, byEmail, byName, at, ms, comment, record`; `round` = 1 + จำนวน `resubmit` ก่อนหน้า
- `request_notify($store, $request, $kind, $toEmail, $toName, $senderName, $stepTitle, $nowMs)`; `kind`: `approval`, `completed`, `blocked`

- [ ] **Step 1: เขียน test** ผ่าน `data_handle('PUT', '/api/data/requests/…')`

| ส่งมา | ผล |
|---|---|
| คำร้องปกติ | 200; ผู้ยื่น = คนที่ล็อกอิน; ขั้น 0 `approved` เวลาเซิร์ฟเวอร์; ขั้น 1 `pending`; `currentStepIndex` 1; ประวัติ 1 แถว `submit`; แจ้งเตือนผู้อนุมัติ 1 รายการ |
| ปลอม `requestorEmail`, `access`, `status: approved`, ขั้น 1 เซ็นแล้ว, ผู้อนุมัติขั้น `reports_to` เป็นตัวเอง | 200 แต่ค่าปลอมหายหมด ผู้อนุมัติมาจาก workflow |
| `vendorMaster` มี `headCheck`, `compliance`, `review`, `maker`, `checker` หรือ `itRequest` มี `work`, `acceptance` | ช่องเหล่านี้ถูกตัด |
| ข้อมูล VMR กับ `workflowId` ที่ไม่ใช่ของฟอร์มนั้น หรือ `formId` ที่ไม่ใช่ template `vendor_master` | 400 `แบบฟอร์มกับขั้นตอนไม่ตรงกัน` |
| ขั้น `requester_picks` หรือขั้นที่เพิ่มเอง: พนักงานที่ใช้งาน / ปิดบัญชี / ไม่มีตัวตน | 200 / 400 / 400 |
| เพิ่มขั้นในฟอร์มที่ไม่มี `requesterAddsSteps` | 400 |
| แนบไฟล์ของคนอื่น | 400 `ไฟล์แนบไม่ถูกต้อง` ไม่มีคำร้อง ไม่มีเลขถูกใช้ |
| ขั้น 1 ปิด `sendEmailNotification` | ไม่มีแจ้งเตือน |
| PUT คำร้องที่มีอยู่แล้ว (รวม admin) | 403 `ระบบอัปเดตแล้ว กรุณารีเฟรชหน้า` |
| DELETE คำร้องที่จบแล้วโดย admin / ที่ยังเปิด | 403 / 200 |
| `seed` ที่มี `requests` หรือ `notifications` | 400 |
| PUT แจ้งเตือน: ผู้รับเปลี่ยน `read` / เปลี่ยนช่องอื่น / สร้างใหม่ / คนอื่น | 200 / 403 / 403 / 403 |

- [ ] **Step 2:** รัน T-PHP คาดว่า FAIL
- [ ] **Step 3: เขียนโค้ด** สร้างคำร้องใหม่จากรายการช่องที่อนุญาต: `title, category, departmentId, itilCategory, itRequestCategory, subCategory, urgency, impact, priority, assignedTo, ticketCategory, details, amount, attachments, formId, workflowId, answers, memo, itRequest, poRequest, quotation, vendorMaster` · คนที่เลือกเองหาจาก `approverEmail` ของขั้นนั้นใน `steps` ที่ส่งมา ชื่อและตำแหน่งมาจาก employees · คำร้องไม่มี `formId` (หน้าต่าง IT แบบเก่า) ใช้ได้ถ้า workflow มีจริงและไม่มีข้อมูล template · ออกเลขด้วย `data_assign_code` + `data_code_copies` เดิม · ทุกอย่างอยู่ใน `atomic` · ลบโค้ดแก้เลขในแจ้งเตือนที่มาก่อนคำร้องใน `data_handle` เพราะเซิร์ฟเวอร์เป็นผู้สร้างแจ้งเตือนแล้ว
- [ ] **Step 4: ปรับ test เดิม** ใน `data_api_test.php` ที่สร้างคำร้องเปล่าหรือแก้คำร้องด้วย PUT: ใส่ workflow ใน `da_world` หรือเปลี่ยนไปใช้ `teamTasks` เมื่อเรื่องที่ทดสอบคือการชนกันหรือการลบ
- [ ] **Step 5:** รัน T-PHP คาดว่าผ่าน แล้ว `git commit -m "feat(server): the server builds a new request; no direct edits"`

### Task 6: การกระทำบนคำร้อง

**Files:** Modify `server-php/lib/requests_api.php`, `server-php/lib/data_api.php` (ย้ายการเรียก `vendors_on_approved`), `server-php/api.php` · Create `server-php/tests/requests_actions_test.php`

**Interfaces:** Produces `requests_handle($method, $path, $query, $rawBody, $ctx)` (`$ctx` แบบเดียวกับ `data_handle`)

```
POST /api/requests/{id}/actions
{ action, stepIndex, expectedUpdatedAt, comment?, record?, texts?: {title?, details, answers?},
  toEmployeeId?, form?, attachments?, workStatus?, text?, updateId? }
→ 200 {row} · 400 ข้อมูลไม่ครบ · 403 {error, reason} · 404 · 409 {error, reason: stale|decided, current}
```

- [ ] **Step 1: เขียน test ทางปกติ** VMR 5 ขั้นตั้งแต่ส่งจนจบ ตรวจหลังทุกขั้น: `status`, `currentStepIndex`, ผู้เซ็น, `access`, แจ้งเตือนที่เปิดอยู่, จำนวนประวัติ
  - จบแล้ว: `approved`, ทะเบียนผู้ค้ามีรหัสใหม่, แจ้งผู้ยื่น `อนุมัติเรียบร้อย · Vendor Code: …`
  - บัญชี `return` → ผู้ยื่น `resubmit` → เริ่มที่หัวหน้า และข้าม Compliance; `headCheck` และ `review` ถูกล้าง แต่ผลรอบแรกยังอยู่ในประวัติ `round` 1
  - `return_to_step` → กลับไปที่คนบันทึกคนเดิม ไม่ใช่ทั้งแผนก; `decline` → `rejected`
  - `forward` บนฟอร์มที่ส่งต่อได้ → ผู้รับเห็น ผู้ส่งยังเห็น; บน Memo → 400
- [ ] **Step 2: เขียน test ห้ามแก้** วนตาราง action × ผู้ใช้ × สถานะ ตามข้อ 4 และ 5 ของ spec แล้วเพิ่ม

```php
test('actions: two teammates approve at once: one result', function () {
    // ทั้งสองส่ง expectedUpdatedAt และ stepIndex เดียวกัน
    eq($first[0], 200); eq($second[0], 409); eq($second[1]['reason'], 'decided');
    eq(ra_history($w, 'r1', 'approve'), 1); eq(ra_notifications($w, 'r1', 'approval'), 1);
});
test('actions: progress after the end adds, never edits', function () {
    eq($add[0], 200); eq($edit[0], 403); eq($delete[0], 403); eq($asAdmin[0], 403);
});
test('actions: record outside the step is refused', function () { /* Compliance ส่ง record.review → 400 */ });
test('actions: a refused try is recorded and the head of accounting is told once', function () {
    // คนนอกกด approve VMR สองครั้ง → 404 ทั้งคู่, แจ้งเตือน kind 'blocked' 1 รายการ, คำร้องไม่เปลี่ยน
});
test('actions: the same click twice within a minute alerts nobody', function () { /* คนเดิม ขั้นเดิม 409 decided, blocked 0 รายการ */ });
test('actions: a stale copy is 409 stale and not an attempt', function () { /* progress_add คั่นก่อน approve → stale, ไม่มีแถว refused */ });
```

- [ ] **Step 3:** รัน T-PHP คาดว่า FAIL
- [ ] **Step 4: เขียนโค้ด** ลำดับการตรวจ
  1. ไม่มีคำร้อง → 404
  2. การตัดสิน (`approve, return, return_to_step, decline, forward`) ที่ `stepIndex` ไม่ใช่ขั้นปัจจุบัน หรือขั้นนั้นไม่ `pending` → `decided` บันทึกว่าถูกปฏิเสธและแจ้งฝ่ายบัญชีถ้าเป็น VMR (spec ข้อ 3 "ส่งผลซ้ำ") ยกเว้นกดเบิ้ล
  3. `flow_may_act` ไม่ผ่าน → บันทึกว่าถูกปฏิเสธ และแจ้งแบบเดียวกัน แล้วตอบ 403 หรือ 404 ถ้าคนนั้นไม่เห็นคำร้อง (คนที่ไม่เห็นคำร้องได้ 404 ในข้อ 2 ด้วย)
  4. `expectedUpdatedAt` ไม่ตรง → `stale`
  5. เขียนใน `atomic`: คำร้อง + ประวัติ + ปิดแจ้งเตือนเดิม + แจ้งเตือนใหม่ + ทะเบียนผู้ค้า

  การบันทึกความพยายามอยู่นอก transaction ที่ถูกยกเลิก: แถวประวัติ `action: 'refused'` id = `x-` + sha1(คำร้อง, ขั้น, อีเมล, action, นาที); แจ้งเตือน id = `blocked-` + sha1(คำร้อง, ขั้น, อีเมล) มีอยู่แล้วไม่สร้างซ้ำ ผู้รับคือ `approverEmail` ของขั้นสุดท้าย ข้อยกเว้นกดเบิ้ล: มีประวัติของคนเดิม ขั้นเดิม action เดิม ภายใน 60,000 ms · ทะเบียนผู้ค้าพลาดต้องไม่ทำให้การอนุมัติล้ม (try/catch + log ชื่อ class เหมือนเดิม) · `resubmit` รับช่องของฟอร์มแบบเดียวกับตอนสร้าง คงเลขและวันที่เดิม และเรียก `request_link_files`
- [ ] **Step 5:** เพิ่ม route `/api/requests/` ใน `api.php` แบบเดียวกับ `/api/vendors/`
- [ ] **Step 6:** รัน T-PHP คาดว่าผ่าน แล้ว `git commit -m "feat(server): decisions are written by the server, with history"`

### Task 7: อ่านประวัติ และแดชบอร์ด

**Files:** Modify `server-php/lib/requests_api.php`, `server-php/api.php` · Test `server-php/tests/requests_read_test.php`

**Interfaces:** Produces
- `GET /api/requests/{id}/history` → `{rows}` เก่าไปใหม่; แถว `refused` เฉพาะ admin
- `GET /api/dashboard` → `{requests: [{id, code, title, status, step, departmentId, createdAt, stepSince, ticketCategory}]}` เฉพาะที่ยังเปิด สำหรับ `director`, `admin` (role เก่า), `isAdmin`; คนอื่น 403

เว็บคำนวณจำนวนวันและเกินกำหนดจาก `createdAt`, `stepSince`, `ticketCategory` ด้วยสูตรเดิม จึงไม่ต้องย้ายตาราง SLA ไป PHP (ต่างจาก spec ที่ให้เซิร์ฟเวอร์ส่งจำนวนวัน ข้อมูลที่เห็นเท่ากัน)

- [ ] **Step 1: เขียน test** ผู้ยื่นได้ประวัติทุกรอบแต่ไม่มี `refused`; admin ได้ `refused`; คนนอก 404; ผู้บริหารได้แดชบอร์ดครบทุกใบที่เปิด และ `eq(array_keys($row), array('id','code','title','status','step','departmentId','createdAt','stepSince','ticketCategory'))`; พนักงาน 403
- [ ] **Step 2:** T-PHP คาดว่า FAIL → **Step 3:** เขียนโค้ด (`ticketCategory` ใช้ `ticketCategory` หรือ `email.category`) → **Step 4:** T-PHP คาดว่าผ่าน
- [ ] **Step 5:** `git commit -m "feat(server): request history and dashboard endpoints"`

### Task 8: เครื่องมือปรับคำร้องเดิม

**Files:** Create `server-php/tools/upgrade-requests.php` · Modify `server-php/lib/requests_api.php` · Test `server-php/tests/requests_upgrade_test.php`

**Interfaces:** Produces `requests_upgrade($store): array` → `{requests, files, skipped}`

- [ ] **Step 1: เขียน test** คำร้องเก่า 2 ใบ ไฟล์ 2 ไฟล์: รันครั้งแรก `eq($r, array('requests' => 2, 'files' => 2, 'skipped' => 0))`; รันซ้ำได้ 0 ทั้งหมด; ไฟล์ที่ผู้อัปโหลดไม่ใช่ผู้ยื่นถูกนับใน `skipped` และไม่ผูก; ขั้นที่เซ็นแล้วไม่เปลี่ยน
- [ ] **Step 2:** T-PHP คาดว่า FAIL → **Step 3:** เขียนโค้ด CLI แบบเดียวกับ `import-vendors.php` พิมพ์เฉพาะจำนวน → **Step 4:** T-PHP คาดว่าผ่าน
- [ ] **Step 5:** `git commit -m "feat(server): bring existing requests under the access rules"`

### Task 9: ชั้นข้อมูลของเว็บ

**Files:** Modify `src/utils/dataCollection.ts` · Create `src/utils/requestActions.ts`, `src/utils/dataCollection.test.ts`

**Interfaces:** Produces
- `rowVersion(name: string, id: string): number | undefined`
- `applyServerRow(name: string, row: ChangeRow): void`
- `whenSaved<T>(name: string, id: string): Promise<T | undefined>` รอการเขียนของรายการนั้น; undefined ถ้าเซิร์ฟเวอร์ปฏิเสธ
- `requestAction(id: string, body: RequestActionBody): Promise<DocumentRequest>`; 409 ที่มี `current` จะแสดงข้อมูลล่าสุดแล้ว throw

- [ ] **Step 1: เขียน test** จำลอง `serverJson`

```ts
it('reads everything again when accessKey changes', async () => {
  // poll 1: accessKey A + คำร้อง r1; poll 2: accessKey B; poll 3 ต้องส่ง since ทุก collection = 0 และ r1 มาเป็น deleted
  expect(sinceOf(thirdCall)).toEqual({ requests: 0 });
  expect(idsOf('requests')).toEqual([]);
});
it('whenSaved gives the number the server chose', async () => {
  expect((await whenSaved<{ code: string }>('requests', 'r1'))?.code).toBe('VMR-2026-00007');
});
it('requestAction sends the version on screen and shows the current row on 409', async () => { /* expectedUpdatedAt = rowVersion; แถวใหม่อยู่ใน cache */ });
```

- [ ] **Step 2:** T-WEB คาดว่า FAIL → **Step 3:** เขียนโค้ด (`accessKey` ครั้งแรกแค่จำไว้) → **Step 4:** T-WEB คาดว่าผ่าน
- [ ] **Step 5:** `git commit -m "feat(web): action calls and refresh when access changes"`

### Task 10: เว็บส่งการกระทำแทนการเขียนคำร้อง

**Files:** Modify `src/context/AppContext.tsx`, `src/utils/stepFlow.ts`, `src/utils/stepFlow.test.ts`, `RequestDetailModal.tsx`, `VendorStepPanel.tsx`, `ItStepPanel.tsx`, `ForwardPanel.tsx`, `VendorMasterModal.tsx`, `ProgressThread.tsx` (เฉพาะที่เรียกฟังก์ชันด้านล่าง)

**Interfaces:** Consumes Task 9 · Produces: `approveRequest, rejectRequest, returnToStep, declineRequest, forwardRequest, resubmitRequest, setWorkStatus, addRequestUpdate` รับ argument เดิม แต่คืน `Promise<boolean>` (true = บันทึกแล้ว)

- [ ] **Step 1:** เปลี่ยนทุกฟังก์ชันให้เรียก `requestAction` ส่ง `texts` เฉพาะตอนมี `record` หรือ `resubmit`; toast สำเร็จแสดงหลังเซิร์ฟเวอร์ตอบ; 409 `decided` → `ขั้นนี้มีผลแล้ว หน้าจอแสดงข้อมูลล่าสุดแล้ว`; 403 → ข้อความจากเซิร์ฟเวอร์
- [ ] **Step 2:** ปุ่มตัดสินถูกปิดระหว่างรอ และหน้าต่างหรือช่องกรอกปิดเมื่อได้ true เท่านั้น ถ้าไม่สำเร็จ สิ่งที่พิมพ์ไว้ต้องไม่หาย
- [ ] **Step 3:** ลบการสร้างและปิดแจ้งเตือนในเว็บ (`closeOpenNotifications`, `setEmailNotifications` ที่สร้างรายการ) และลบ `canViewRequest`
- [ ] **Step 4:** `createNewRequest` แสดง toast หลัง `whenSaved` ด้วยเลขจริง; ถ้าถูกปฏิเสธไม่แสดงว่าสำเร็จ
- [ ] **Step 5:** `isMine`, `canMoveWork`, `canUpdateProgress` ใช้ `isAdminLogin` แทน `isSystemAdmin`; `changeProgressUpdate` ของคำร้องใช้ได้เฉพาะใบที่ยังเปิด
- [ ] **Step 6:** ลบฟังก์ชันใน `stepFlow.ts` ที่ไม่มีใคร import แล้ว พร้อม test ของมัน (`flow.json` ยังทดสอบฝั่ง PHP)
- [ ] **Step 7:** `grep -n "setRequests(" src/context/AppContext.tsx` ต้องเหลือจุดเดียว คือการสร้างคำร้อง แล้วรัน T-WEB และ T-BUILD คาดว่าผ่าน
- [ ] **Step 8:** `git commit -m "feat(web): decisions go through the server"`

### Task 11: หน้าจอตามสิทธิ์ใหม่

**Files:** Create `src/components/RequestHistory.tsx` · Modify `RequestDetailModal.tsx`, `BottleneckDashboardView.tsx`, `src/utils/dashboardStats.ts` (+ test ใหม่ `dashboardStats.test.ts`), `DashboardView.tsx`, `DepartmentWorkspaceView.tsx`, `Navbar.tsx`, `EmailSimulatorModal.tsx`, `EmployeeDirectoryView.tsx`, `src/types.ts`

**Interfaces:** Consumes Task 7 · Produces `DashboardRequest` (ช่องตาม `/api/dashboard`), `bottleneckStats(requests: DashboardRequest[], teamTasks, now?)`

- [ ] **Step 1: เขียน test** `bottleneckStats` กับ 3 แถว: นับตามแผนก, เกินกำหนดขึ้นก่อน, `departmentId` ว่างไปที่ `UNKNOWN_DEPT` → T-WEB คาดว่า FAIL → แก้โค้ด → ผ่าน
- [ ] **Step 2:** แดชบอร์ดโหลดจาก `/api/dashboard` ตอนเปิดหน้าและทุก 60 วินาที โหลดไม่ได้แสดง `โหลดแดชบอร์ดไม่สำเร็จ` พร้อมปุ่ม `ลองใหม่`
- [ ] **Step 3:** `RequestHistory`: ปุ่ม `ประวัติทุกรอบ` ในหน้าคำร้อง กดแล้วจึงโหลด จัดกลุ่ม `รอบที่ N` แสดงขั้น ผล ชื่อ เวลา เหตุผล; แถวที่ถูกปฏิเสธขึ้น `ถูกปฏิเสธ`
- [ ] **Step 4:** `DashboardView`: หัวรายการ `คำร้องทั้งหมด` เฉพาะ admin ระบบ ผู้บริหารเห็น `คำร้องของฉัน` ตามกฎเดียวกับพนักงาน
- [ ] **Step 5:** หน้าหน่วยงาน: ถ้าไม่ใช่ admin และไม่ใช่แผนกตัวเอง แสดง `แสดงเฉพาะคำร้องที่คุณเกี่ยวข้อง`
- [ ] **Step 6:** แจ้งเตือน `kind: 'blocked'` แสดงในกระดิ่งและหน้าอีเมลเป็นข้อมูล ไม่มีปุ่มอนุมัติ และไม่นับเป็นงานรออนุมัติ
- [ ] **Step 7:** ข้อความ role ใน `EmployeeDirectoryView.tsx:604` เป็น `ผู้บริหารเห็นแดชบอร์ดของทั้งบริษัท และคำร้องที่ตัวเองเกี่ยวข้อง อนุมัติได้เฉพาะขั้นที่ระบุชื่อตัวเอง` (ข้อความส่วนผู้ดูแลระบบคงเดิม)
- [ ] **Step 8:** T-WEB และ T-BUILD คาดว่าผ่าน แล้ว `git commit -m "feat(web): dashboard, history and texts follow the access rules"`

---

## ตรวจก่อนส่งมอบ

- [ ] T-PHP, T-WEB, T-BUILD: ไม่มีข้อที่ตกเพิ่มจากที่จดไว้ก่อน Task 1 และ `git diff main -- package-lock.json` ว่าง
- [ ] สำรองข้อมูล Dev แล้วรัน `upgrade-requests.php` กับ VMR ทดสอบ 4 ใบ รันสองครั้ง ครั้งที่สองได้ 0
- [ ] เดินบน Dev ผ่านหน้าจอ: VMR ใหม่ครบ 5 ขั้น รวมบัญชีตีกลับ 1 รอบ และหัวหน้าบัญชีส่งกลับผู้บันทึก 1 รอบ แล้วเปิด "ประวัติทุกรอบ" เห็นครบ
- [ ] เปิดด้วย 4 บัญชี: เพื่อนแผนกของหัวหน้า, ผู้บริหาร, คนนอก, admin ตรวจทั้งหน้าจอ คำตอบของ `/api/data/changes` และลิงก์ไฟล์แนบโดยตรง (Dev "ใช้งานแทน" เปลี่ยนแค่หน้าจอ จึงต้องล็อกอินจริงด้วย OTP ของ Dev)
- [ ] Memo, Ticket Request (ส่งต่อ), IT Form (บันทึกงานและรับงาน), JRF, Quotation อย่างละ 1 ใบจนจบ
- [ ] ให้ผู้ตรวจอิสระ 1 รอบตรวจทั้ง branch พร้อม Review Focus

การขึ้น .41 อยู่นอกแผนนี้ ทำตามข้อ 6 ของ spec หลังลูกพี่อนุมัติแยก
