# เข้าสู่ระบบด้วย OTP ของบริษัท — Design

วันที่: 2026-12-14 · สถานะ: รออนุมัติ

## ทำไม

ให้ JMI E-Service เข้าสู่ระบบแบบเดียวกับระบบอื่นของบริษัท: กรอกอีเมล รับรหัส OTP ทางอีเมลจาก
Backoffice OTP API แล้วกรอกรหัส ไม่ต้องจำรหัสผ่านอีกต่อไป (แนวทางเดียวกับสกิล `php-otp-login`)

## เป้าหมาย / ไม่ใช่เป้าหมาย / สิ่งที่ห้ามเกิด

- **เป้าหมาย**
  - พนักงานเข้าสู่ระบบด้วยอีเมล + OTP 6 หลักเท่านั้น (OTP only: ไม่มีทางเข้าด้วยรหัสผ่านบนหน้าเว็บ)
  - เข้าบัญชี Firebase เดิมของอีเมลนั้น สิทธิ์ แผนก คำร้อง ฉบับร่าง ใช้ต่อได้ทั้งหมด
- **ไม่ใช่เป้าหมาย**
  - ย้ายข้อมูลออกจาก Firebase หรือแก้ `firestore.rules`
  - เปลี่ยนวิธีที่ Teams bot เข้าระบบ (bot ใช้รหัสผ่านผ่าน REST ต่อไป)
  - สมัครบัญชีเองจากหน้า login (ผู้ดูแลยังเป็นคนสร้างบัญชีในหน้าจัดการระบบเหมือนเดิม)
- **ห้ามเกิด**
  - กุญแจ service account หลุดเข้า repo, หน้าเว็บ หรือ log
  - เข้าระบบได้โดยไม่ผ่านการตรวจ OTP ที่ฝั่งเซิร์ฟเวอร์
  - เก็บ OTP ไว้ที่ไหนก็ตาม (Backoffice จัดการเองทั้งหมด)

## ข้อจำกัด

- เว็บเป็น static (GitHub Pages) จึงตรวจ OTP ในเบราว์เซอร์ไม่ได้ ต้องมีตัวกลางฝั่งเซิร์ฟเวอร์
- Backoffice OTP API: `POST https://backoffice.jaymartinsurance.co.th/page/login/service/getOTP.php`
  แบบ `application/x-www-form-urlencoded`
  - ขอ OTP: `Email=<email>` → `{"status":200,"data":{"ref":"XXXXXX"}}`
  - ขอใหม่: `Email=<email>&OtpAgain=Y` → ref ใหม่
  - ตรวจ: `Email=<email>&otp=<6 หลัก>&ref=<ref>` → สำเร็จเมื่อ `status == 200` และ `message == "success"`
- `firestore.rules` อ้างอิง `request.auth.token.email` ทุกจุด: ผู้ใช้ต้องเข้าบัญชีที่มีอีเมลในบัญชี
- มี 2 สภาพแวดล้อม: dev (`e-service-mockup`, localhost:3000) และ UAT (`e-service-uat-e8402`, GitHub Pages)
- repo เป็น public: secret ทุกตัวตั้งด้วย `wrangler secret put` โดยผู้ใช้เอง

## แนวทางที่พิจารณา

| แนวทาง | ข้อดี | ข้อเสีย |
|---|---|---|
| **ก. Cloudflare Worker ตัวใหม่ออก Firebase custom token** (เลือก) | ข้อมูลอยู่ Firebase เหมือนเดิม, rules ไม่ต้องแก้, ใช้ Cloudflare ที่มีอยู่แล้ว (แบบ bot), ไม่มีค่าใช้จ่ายเพิ่ม | ต้องดูแลกุญแจ service account บน Cloudflare |
| ข. ใส่ใน Worker ของ Teams bot | ไม่ต้องมี Worker เพิ่ม | กุญแจที่ออกบัตรเข้าระบบได้ทุกบัญชีไปอยู่รวมกับ bot ที่รับข้อความจากภายนอก |
| ค. Firebase Cloud Functions | อยู่ใน Firebase ที่เดียว | ต้องเปลี่ยนเป็นแผน Blaze (เสียเงิน) |
| ง. เลิก Firebase ทั้งหมด ใช้ PHP + MSSQL | ตรงสกิลบริษัททุกอย่าง | เขียนฝั่งเซิร์ฟเวอร์ใหม่ทั้งระบบ — ผู้ใช้ตัดสินใจไม่ทำ (2026-12-14) |

ผู้ใช้เลือก: เปลี่ยนแค่ login, ข้อมูลอยู่ Firebase, ใช้ตัวกลางแบบ Cloudflare Worker, **OTP only**

## สิ่งที่ผู้ใช้จะเห็น

```
┌──────── JMI E-Service ────────┐      ┌──────── JMI E-Service ────────┐
│ อีเมล                          │      │ ส่งรหัส OTP ไปที่               │
│ [ name@jaymart.co.th       ]  │  →   │ name@jaymart.co.th            │
│ [x] จดจำการเข้าสู่ระบบ           │      │ รหัสอ้างอิง (Ref): AB12CD       │
│ [      ขอรหัส OTP      ]       │      │ [ _ _ _ _ _ _ ]               │
└───────────────────────────────┘      │ [        ยืนยัน         ]       │
                                       │ ส่งรหัสอีกครั้ง (59 วิ) · เปลี่ยนอีเมล │
                                       └───────────────────────────────┘
```

- ขั้น 1: ช่องอีเมล, "จดจำการเข้าสู่ระบบ" (เดิมมีอยู่แล้ว ใช้ต่อ), ปุ่ม "ขอรหัส OTP"
- ขั้น 2: แสดงอีเมลและ Ref (ให้ผู้ใช้จับคู่กับอีเมลที่ได้รับ), ช่อง OTP ตัวเลข 6 หลัก (`inputmode="numeric"`,
  `autocomplete="one-time-code"`), ปุ่ม "ยืนยัน", "ส่งรหัสอีกครั้ง" กดได้หลังนับถอยหลัง 60 วินาที, "เปลี่ยนอีเมล"
- เอา "ลืมรหัสผ่าน?" และช่องรหัสผ่านออกจากหน้า login
- ข้อความผิดพลาด (ภาษาไทย):
  - อีเมลไม่ถูกรูปแบบ → "กรุณาระบุอีเมลให้ถูกต้อง"
  - ไม่มีบัญชี / บัญชีถูกปิด → "ไม่พบอีเมลนี้ในระบบ กรุณาติดต่อผู้ดูแลระบบ"
  - OTP ผิด/หมดอายุ → ข้อความจาก Backoffice ถ้ามี ไม่งั้น "รหัส OTP ไม่ถูกต้องหรือหมดอายุ"
  - ติดต่อ Backoffice/ตัวกลางไม่ได้ → "ระบบส่งรหัส OTP ขัดข้อง กรุณาลองใหม่อีกครั้ง"

## การทำงาน

```
เบราว์เซอร์                 OTP Worker (ใหม่)                 Backoffice API     Firebase
  │ POST /otp/request {email, resend?}
  │ ───────────────────────▶ ตรวจรูปแบบอีเมล
  │                         หา user ด้วยอีเมล (Admin API) ─────────────────────▶ accounts:lookup
  │                         ไม่มี/ถูกปิด → 404
  │                         POST Email[,OtpAgain=Y] ───────▶ ส่ง OTP ทางอีเมล
  │ ◀─────────────────────── {ref}
  │ POST /otp/verify {email, otp, ref}
  │ ───────────────────────▶ POST Email,otp,ref ───────────▶ ตรวจ
  │                         ไม่ success → 401
  │                         หา uid ของอีเมล (ซ้ำ เพื่อเช็กว่ายังไม่ถูกปิด)
  │                         เซ็น custom token (uid เดิม)
  │ ◀─────────────────────── {token}
  │ signInWithCustomToken(token) ───────────────────────────────────────────────▶ ID token มี email ของบัญชี
```

### OTP Worker (`otp-worker/`, Cloudflare Worker ตัวใหม่)

- แยกจาก bot (แนวทาง ข.) เพื่อให้กุญแจที่ออกบัตรเข้าระบบได้อยู่ที่เดียว
- `POST /otp/request` body `{ email: string, resend?: boolean }` → `200 { ref }` | `400` | `404` | `502`
- `POST /otp/verify` body `{ email: string, otp: string, ref: string }` → `200 { token }` | `400` | `401` | `404` | `502`
- ทุกคำตอบผิดพลาดเป็น `{ error: "<ข้อความภาษาไทย>" }` ให้หน้าเว็บแสดงตรงๆ
- CORS: อนุญาตเฉพาะ origin ที่ตั้งใน `ALLOWED_ORIGINS` (dev: `http://localhost:3000`; UAT: `https://xsuwanneety-peanuts.github.io`)
  รองรับ `OPTIONS` preflight
- อีเมล: `trim().toLowerCase()` ก่อนใช้ทุกครั้ง; OTP ต้องเป็นตัวเลข 6 หลัก; ref ห้ามว่าง
- หาผู้ใช้: Identity Toolkit Admin `accounts:lookup` ด้วยอีเมล ใช้ OAuth access token ที่ได้จาก service account
  (JWT RS256 → `oauth2.googleapis.com/token`, scope `https://www.googleapis.com/auth/identitytoolkit`
  และ `https://www.googleapis.com/auth/cloud-platform`); cache access token ใน isolate จนใกล้หมดอายุ
- custom token: JWT RS256 เซ็นด้วย private key ของ service account ตามรูปแบบ Firebase
  (`iss`/`sub` = client_email, `aud` = `https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit`,
  `uid` = uid เดิม, อายุ 1 ชั่วโมง) ใช้ WebCrypto (`crypto.subtle`) ไม่ต้องลง library
- ห้าม log อีเมล, OTP, ref, token; log ได้แค่ชนิดข้อผิดพลาดและ status code
- Secret: `FIREBASE_SERVICE_ACCOUNT` (JSON ทั้งก้อน) — ผู้ใช้ตั้งเองด้วย `wrangler secret put` แยก dev/UAT
- Vars (`wrangler.toml`, ใช้ `[env.dev]` / `[env.uat]`): `ALLOWED_ORIGINS`, `OTP_API_URL`
- โครงไฟล์ตามแบบ `bot/` (`wrangler.toml`, `src/index.ts`, `src/env.ts`, `README.md` อธิบายการตั้งค่า)

### หน้าเว็บ

- `src/components/AuthGate.tsx`: เปลี่ยนฟอร์มเป็น 2 ขั้นตามด้านบน; `setPersistence` ตาม "จดจำ" ก่อน
  `signInWithCustomToken`; เก็บอีเมลที่จดจำไว้เหมือนเดิม
- ฟังก์ชันเรียก Worker แยกไฟล์ (เช่น `src/utils/otpLogin.ts`): `requestOtp(email, resend)` และ `verifyOtp(email, otp, ref)`
- ที่อยู่ Worker: `VITE_OTP_API_URL` ใน `.env.development.local` (dev) และ `.env.production` (UAT)
- ระหว่างรอขั้น 2 เก็บ `{email, ref, sentAt}` ใน `sessionStorage` เพื่อรีเฟรชหน้าแล้วไม่หลุด
- `src/utils/loginAccounts.ts`: การสร้างบัญชีใช้ต่อ (รหัสผ่านสุ่มที่ไม่มีใครใช้); ปุ่ม/ข้อความเรื่อง "ส่งอีเมลตั้งรหัสผ่าน"
  ในหน้าจัดการระบบซ่อนหรือเอาออก เพราะไม่มีที่ให้ใช้รหัสผ่านแล้ว

### Firebase

- ไม่ต้องแก้ `firestore.rules`
- ต้องเปิด Email/Password provider ไว้ต่อ เพราะ bot ใช้
- service account ต้องมีสิทธิ์อ่านผู้ใช้และสร้าง custom token (role "Firebase Authentication Admin" หรือ
  service account ที่ Firebase สร้างให้ `firebase-adminsdk-...`)

## สิ่งที่ต้องทำก่อนเริ่ม (นอกโค้ด)

1. ถามเจ้าของ Backoffice OTP API ว่ายอมให้ E-Service เรียกจาก Cloudflare ได้ไหม (ถ้าจำกัด IP จะเรียกไม่ได้)
   และมีการจำกัดจำนวนครั้งขอ OTP ต่ออีเมลอยู่แล้วหรือไม่
2. ผู้ใช้สร้างกุญแจ service account ของ dev และ UAT แล้วตั้งเป็น secret ของ Worker เอง

## ผลที่ยอมรับแล้วจากการเลือก OTP only

- Backoffice API ล่ม = ไม่มีใครเข้าระบบได้ จนกว่าจะกลับมา
- บัญชีที่ไม่มีกล่องเมลจริง (เช่น `test.account@jmi.local`) เข้าทางหน้าเว็บไม่ได้
- ผู้ใช้ที่เข้าอยู่แล้วไม่หลุดตอนเปลี่ยน (session เดิมของ Firebase ยังใช้ได้จนออกจากระบบ)

## การตรวจสอบ

- `npm run lint` และ `npm run build` ผ่าน; Worker ผ่าน `tsc` และ `wrangler deploy --dry-run`
- บน dev: ขอ OTP ด้วยอีเมลที่มีบัญชีจริง → ได้อีเมล → ยืนยัน → เข้าระบบ เห็นข้อมูลเดิมและสิทธิ์เดิม
- อีเมลไม่มีบัญชี → ข้อความ "ไม่พบอีเมลนี้ในระบบ…"; OTP ผิด → ข้อความผิดพลาด ไม่เข้าระบบ
- ส่งรหัสอีกครั้ง: ปุ่มกดไม่ได้ก่อน 60 วินาที, หลังกดได้ Ref ใหม่ และ OTP เก่าใช้ไม่ได้
- เรียก Worker จาก origin อื่น → ถูกปฏิเสธ (CORS)
- Teams bot ยังตอบคำถามได้ตามปกติ

## ปล่อยให้ผู้สร้างตัดสินใจ

- หน้าตาละเอียดของหน้า login (ใช้สไตล์เดิมของ `AuthGate`)
- โครงไฟล์ภายใน `otp-worker/src`
- จะ cache ผลจาก `accounts:lookup` หรือไม่ (ถ้า cache ต้องสั้นมาก เพื่อให้การปิดบัญชีมีผลทันที)
