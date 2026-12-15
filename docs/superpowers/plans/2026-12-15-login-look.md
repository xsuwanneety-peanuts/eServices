# Login look Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the sign-in screen (email and OTP steps) to the approved slate-and-icons look, with a 6-box OTP input.

**Architecture:** Presentation only. `SignInScreen` in `src/components/AuthGate.tsx` keeps every handler and all state; its JSX moves into a new layout. A new `OtpBoxes` component renders six digit inputs over the existing `otp` string state.

**Tech Stack:** React 19, TypeScript, Tailwind v4, lucide-react.

**Spec:** `docs/superpowers/specs/2026-12-15-login-look-design.md`

## Global Constraints

- Copy fixed by the user: "JMI E-Service", "ระบบเอกสารภายในองค์กร", chips "เอกสารภายใน", "อนุมัติด้วยระบบ", "คลังความรู้", "ผู้ช่วย AI".
- No change to OTP behaviour: `sendCode`, `handleEmail`, `handleCode`, `changeEmail`, persistence, remembered email, messages.
- No new dependencies. Icons from `lucide-react`; logo `src/assets/company-logo.png`.
- The web app has no test runner (checks are `npm run lint` and `npm run build`). Behaviour of `OtpBoxes` is verified in the browser on dev.

## Review Focus

- Pasting "123456" (or " 123 456 ", or a code with text around it) into any box fills all six digits.
- Phone autofill (`autocomplete="one-time-code"`) delivering six digits into the first box fills all six.
- Backspace in an empty box moves to the previous box and clears it.
- Non-digits are ignored; a seventh digit never appears.
- On a 375×812 phone the email form and the OTP form fit without scrolling and no background icon covers the card.

---

### Task 1: OtpBoxes component

**Files:**
- Create: `src/components/OtpBoxes.tsx`

**Interfaces:**
- Produces: `OtpBoxes: React.FC<{ value: string; onChange: (value: string) => void; disabled?: boolean; id?: string }>`. `value` holds 0–6 digits; `onChange` is called with the new digits-only string (max 6).

- [ ] **Step 1:** Implement six `<input inputMode="numeric">` boxes. The first carries `id` and `autoComplete="one-time-code"` and is auto-focused. Typing a digit sets that position and focuses the next box. A multi-character input or paste anywhere takes its digits (max 6) and fills from box 1. Backspace on an empty box focuses the previous one and clears it. Each box has an `aria-label` of "หลักที่ N".
- [ ] **Step 2:** Run `npm run lint`. Expected: exit 0.

### Task 2: New sign-in layout

**Files:**
- Modify: `src/components/AuthGate.tsx` (`SignInScreen` JSX only, plus imports)

**Interfaces:**
- Consumes: `OtpBoxes` from Task 1, bound to `otp` / `setOtp`.

- [ ] **Step 1:** Background: full screen `bg-slate-100` with a faint dot pattern (CSS radial-gradient), decorative white rounded tiles holding red lucide icons, rotated and placed around the edges, `aria-hidden`. On small screens show only tiles that stay clear of the card.
- [ ] **Step 2:** Card: white, rounded-2xl, slate border, max-w-md. Logo (round, about 64px), title, subtitle, four chips with icons, then the step's form.
- [ ] **Step 3:** Email step as in the spec: email input with leading Mail icon, remember checkbox (same copy), primary button, IT line.
- [ ] **Step 4:** OTP step as in the spec: heading "ใส่รหัส OTP", sub-line, slate box with email and Ref, `OtpBoxes`, notice and error lines, confirm button, resend and change-email row, Junk/Spam hint last.
- [ ] **Step 5:** Run `npm run lint` and `npm run build`. Expected: both exit 0.
- [ ] **Step 6:** On dev (launch config "eservices-dev"), check desktop and 375×812: both steps render, nothing overlaps. Reaching the OTP step must not send a real email to anyone but the user. Use a saved pending code in sessionStorage/localStorage only if the app's own `savePending` format allows it; otherwise check the OTP step by asking the user to request a code.
- [ ] **Step 7:** Commit.
