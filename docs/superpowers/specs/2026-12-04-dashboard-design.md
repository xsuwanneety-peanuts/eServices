# แดชบอร์ด: where open work is stuck, by department (2026-12-04)

## Why
Directors want to find bottlenecks: which department open work is waiting on. Team level only, no person's name anywhere.

## Goals
- Top-level menu "แดชบอร์ด", visible to ผู้บริหาร (role director/admin) and ผู้ดูแลระบบ only (`isSystemAdmin` in AppContext). Others do not see the menu and cannot open the tab.
- KPI row: ค้างทั้งหมด, เกินกำหนด, Task โปรเจกต์ค้าง, คอขวดอันดับ 1. No day counts anywhere (user, 2026-12-04).
- One row per department with open requests or unfinished Team Tasks: bar (not overdue / overdue, hatched red), คำร้องค้าง, เกินกำหนด, Task ค้าง (overdue in red); sorted by open requests, most first.
- Click a department: one card with its name, then
  - คำร้อง: code, title, current step title, badge เกินกำหนด / ตามกำหนด; overdue first.
  - งานโปรเจกต์ (Team Tasks): each project with unfinished tasks: open tasks (overdue in red), average progress bar, nearest due date (red when past). Empty → "ไม่มีโปรเจกต์ที่ยังไม่จบ".

## Non-goals
Opening a request from the list, time filters, history charts, any per-person numbers.

## Decisions
- Approaches considered: (A) compute in the browser from `requests`, `teamTasks`, `employees` already loaded in AppContext; (B) precomputed stats documents written by a function. Picked A: data is already there and readable by every signed-in user, no rules change, no backend.
- A request "waits at" the department of its current step: `approverDepartmentId`, else the department of `approverEmail` (same rule as `handledBy` in workBoard.ts). No department found → bucket "ไม่ระบุหน่วยงาน".
- Wait time = since the request reached its current step (previous step's timestamp, else createdAt) — the same start time notifications use.
- Overdue = `ageOf(r).overdue` (category SLA, default 48 h), so it matches the red marks on the department page. (Claude's call; the mockup text said 3 days for non-tickets.)
- Task overdue = dueDate before today and not done. Project progress = average of its tasks (done = 100).
- Code: pure stats in `src/utils/dashboardStats.ts`, view in `src/components/BottleneckDashboardView.tsx`, tab id `dashboard`.
