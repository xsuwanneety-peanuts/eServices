# แดชบอร์ด Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "แดชบอร์ด" page for directors/admins showing which department open requests wait at, with each department's requests and unfinished projects.

**Architecture:** Pure stats functions over data AppContext already loads (requests, teamTasks, employees); one view component; a tab gated by `isSystemAdmin`.

**Tech Stack:** React 19, TypeScript, Tailwind v4, lucide-react. No test runner in the repo (only `tsc --noEmit`), so checks are type-check + build + the page on localhost dev.

**Spec:** `docs/superpowers/specs/2026-12-04-dashboard-design.md`

## Global Constraints
- No person's name or email on the page.
- Menu label and page title: "แดชบอร์ด".
- Who: `isSystemAdmin` (roles admin, director, system_admin). No Firestore rules change.
- Thai copy as in the mockup: ค้างทั้งหมด, เกินกำหนด, รอเฉลี่ย, คอขวดอันดับ 1, คำร้อง, งานโปรเจกต์ (Team Tasks), ไม่มีโปรเจกต์ที่ยังไม่จบ.

## Review Focus
- No open requests at all → KPI zeros, "ไม่มีคำร้องค้าง" instead of the list, no crash on `Math.max()` of nothing.
- A current step with no department and no known email → counted under "ไม่ระบุหน่วยงาน", not dropped.
- A department with open projects but no open requests → still reachable? (No: list is driven by requests; spec accepts this.)
- Bad/missing timestamps → wait 0, not NaN.
- A plain employee typing the tab (state) → page not rendered.

---

### Task 1: Stats (`src/utils/dashboardStats.ts`)
**Produces:**
- `type DeptRequestRow = { code: string; id: string; title: string; step: string; days: number; overdue: boolean }`
- `type DeptProjectRow = { name: string; open: number; overdue: number; percent: number; nextDue?: string; late: boolean }`
- `type DeptStat = { deptId: DepartmentId | 'unknown'; name: string; open: number; overdue: number; avgDays: number; maxDays: number; requests: DeptRequestRow[]; projects: DeptProjectRow[] }`
- `bottleneckStats(requests, teamTasks, employees, now = new Date()): { total: number; overdue: number; avgDays: number; rows: DeptStat[] }` — rows sorted by `open` desc; requests within a row by days desc; wait start = `steps[currentStepIndex-1].timestamp ?? createdAt` via `parseStamp`; overdue = `ageOf(r, now).overdue`; projects from that dept's unfinished teamTasks grouped by `project ?? 'ไม่มีโปรเจกต์'`, percent averages all tasks of the project (done = 100), nextDue = earliest dueDate among unfinished, late = nextDue < today.
- [ ] Implement; `npm run lint` passes.

### Task 2: View + tab + menu
**Files:** create `src/components/BottleneckDashboardView.tsx`; modify `src/context/AppContext.tsx` (export `DASHBOARD_TAB = 'dashboard'`; `canAccessTab` returns `isSystemAdmin` for it), `src/App.tsx` (render when `activeTab === DASHBOARD_TAB && canAccessTab(DASHBOARD_TAB)`), `src/components/Navbar.tsx` (top link + mobile item with `LayoutDashboard`, breadcrumb "แดชบอร์ด", only when `canAccessTab(DASHBOARD_TAB)`).
- [ ] Build the view as in the approved mockup v3 (KPI row, legend, department rows with hatched overdue bar, selected-department card with คำร้อง and งานโปรเจกต์ sections).
- [ ] `npm run lint` and `npm run build` pass.
- [ ] localhost dev as admin: menu shows, numbers match the department pages, card switches on click, phone width 375 px has no overflow.
- [ ] As a plain employee (or by role check): menu hidden.
- [ ] Commit, push, open PR.
