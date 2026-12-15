# เอา Cloudflare ออก: ย้าย OTP และบอท Teams ไป IIS/PHP ของบริษัท

## ทำไม
ตอนนี้ส่วนเข้าสู่ระบบด้วย OTP และบอท Teams รันบน Cloudflare Workers ในบัญชีที่ผูกกับ Gmail ส่วนตัว
อยากให้ทุกอย่างอยู่บนเซิร์ฟเวอร์ IIS ของบริษัทที่ IT ดูแล แล้วเลิกใช้ Cloudflare

## เป้าหมาย
1. **OTP**: PHP ทำงานแทน `otp-worker/` ได้ทุกอย่าง และตอบแบบเดียวกันเป๊ะ
   - `POST /otp/request` `{email, resend?}` → `{ref, proof}`
   - `POST /otp/verify` `{email, otp, ref, proof}` → `{token}`
   - ข้อผิดพลาด → `{error: "<ข้อความไทยเดิม>"}` พร้อม status เดิม (400, 401, 404, 429, 502)
   - หน้าเว็บไม่ต้องแก้โค้ด แค่เปลี่ยน `VITE_OTP_API_URL`
2. **บอท Teams**: PHP ทำงานแทนส่วน Teams ของ `bot/`
   - `POST /teams`: ตรวจลายเซ็น HMAC ของ Teams, ตอบในเธรดว่า "รับคำถามแล้ว" ภายใน 5 วินาที
     แล้วทำงานต่อเบื้องหลัง: อ่านบทความ "ทุกหน่วยงาน" จาก Firestore → เลือก 3 บทความที่ใกล้ที่สุด
     → ถาม Gemini (สลับโมเดลเมื่อไม่ว่างแบบเดิม) → ส่งการ์ดคำตอบเข้าแชนเนลผ่าน Teams Workflow
   - `GET /`: เช็กว่ายังทำงาน
   - คำสั่งของ AI, ข้อความช่วยเหลือ และท้ายคำตอบ ใช้ข้อความเดิมทุกตัวอักษร
   - เปลี่ยนที่อยู่ Callback ของ Outgoing Webhook ใน Teams เป็นที่อยู่ใหม่ (ไม่ต้องสร้าง webhook ใหม่)
3. ใช้ได้ทั้ง dev และ UAT สำหรับ OTP (บอทมีแค่ UAT เหมือนตอนนี้)
4. ใช้ได้จริงแล้ว ลบ Worker ทั้ง 3 ตัวใน Cloudflare และลบ `otp-worker/` กับ `bot/` ออกจาก repo

## ไม่ทำ
- ตัวรับเมล Email-to-Ticket (พักเรื่อง Microsoft 365 ไว้ก่อน): ไม่ย้าย และลบออกไปพร้อม `bot/`
  (เก็บไว้ในประวัติ git ถ้าวันหลังจะทำใหม่)
- `POST /ask` สำหรับระบบอื่น: ตอนนี้ปิดอยู่ ไม่ย้าย
- ไม่ใช้ session PHP และตาราง Users ใน MSSQL ตามสกิล php-otp-login
  เพราะการเข้าระบบอยู่ที่ Firebase และรายชื่อพนักงานอยู่ใน Firestore
- ไม่แก้หน้าเว็บส่วนอื่น (ตัวกรอง "อีเมล" และกล่อง Microsoft 365 ในตั้งค่าหน่วยงานยังอยู่)

## ห้ามเกิด
- กุญแจ service account, Gemini API key, รหัส HMAC ของ Teams หรือ URL ของ Workflow หลุดออกทางเว็บหรือเข้า repo
- บันทึกอีเมล รหัส OTP Ref token หรือคำถามของคนลง log
- คนนอกหน้าเว็บของเราเรียก OTP ได้ (CORS) หรือใครก็ได้เรียกบอทได้ (ต้องผ่านลายเซ็น HMAC)
- ช่วงสลับระบบมีเวลาที่เข้าสู่ระบบไม่ได้ (Worker เดิมเปิดไว้จนกว่าตัวใหม่ใช้ได้)

## วิธีที่พิจารณา
1. **PHP ล้วน ไม่มีไลบรารี (เลือก)**: cURL + OpenSSL ที่มากับ PHP รันได้ตั้งแต่ PHP 5.6 ถึง 8.x
   IT แค่วางไฟล์ ไม่ต้องลง Composer
2. PHP + Composer (`firebase/php-jwt`, `google/auth`): โค้ดสั้นกว่า แต่ต้องใช้ PHP 7.4+ และลง Composer บนเซิร์ฟเวอร์
3. Firebase Cloud Functions: ไม่ต้องพึ่ง IT แต่ต้องเปลี่ยนเป็นแผน Blaze (ผูกบัตร) และไม่ได้อยู่ในมือ IT

## ที่ตัดสินแล้ว
- โฟลเดอร์เดียว `server-php/` ใน repo วางเป็นแอปเดียวบน IIS:
  - `otp/request.php`, `otp/verify.php`, `teams.php`, `index.php` (เช็กว่ายังทำงาน)
  - `lib/`: Google (OAuth, ค้นบัญชี, ค้นพนักงาน, สร้างบัญชี, custom token, เข้าระบบเป็นบัญชีบอท,
    อ่าน Firestore), Backoffice OTP, proof, จำกัดครั้ง, CORS, Teams (ลายเซ็น, ตอบ, Workflow), Gemini,
    เลือกบทความ
  - `data/knowledge.json`: บทความที่มากับระบบ สร้างจาก `src/data/knowledgeBase.ts`
    ด้วยสคริปต์ `npm run export:knowledge` (รันใหม่ทุกครั้งที่แก้บทความในโค้ด)
  - `web.config`: IIS URL Rewrite (`/otp/request`, `/otp/verify`, `/teams`), ห้ามเปิด `lib/` และ `data/`,
    ปิดการพักข้อมูลก่อนส่ง (responseBufferLimit=0) เพื่อให้บอทตอบ Teams ก่อนแล้วทำงานต่อได้
  - `config.example.php`: ตัวอย่างไฟล์ตั้งค่า (ไม่มีความลับ)
  - `selftest.php`: IT รันด้วย `php selftest.php` เช็ก extension, อ่านกุญแจได้, ขอ token จาก Google ได้,
    เรียก Gemini ได้
  - `README.md`: คู่มือวางไฟล์และตั้งค่า IIS สำหรับ IT
- ไฟล์ตั้งค่าจริง `config.php` อยู่บนเซิร์ฟเวอร์เท่านั้น ไม่เข้า repo:
  `OTP_API_URL`, `ALLOWED_ORIGINS`, `SERVICE_ACCOUNT_FILE` (นอกโฟลเดอร์เว็บ), `DATA_DIR` (นอกโฟลเดอร์เว็บ),
  `FIREBASE_API_KEY`, `BOT_EMAIL`, `AI_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `ANTHROPIC_API_KEY`, `CLAUDE_MODEL`, `TEAMS_HMAC_SECRET`, `TEAMS_WORKFLOW_URL`
- จำกัดครั้งต่ออีเมลเท่าเดิม: ขอรหัส 1 ครั้ง/60 วินาที, ลองรหัส 5 ครั้ง/60 วินาที
  เก็บเป็นไฟล์เล็กๆ ใน `DATA_DIR` ชื่อไฟล์เป็น hash ของอีเมล ไม่ใช้ฐานข้อมูล
- token ของ Google เก็บใน `DATA_DIR` ใช้ซ้ำจนใกล้หมดอายุ
- proof ใช้สูตรเดิม (HMAC-SHA256 ของ `email|ref|expiry` อายุ 10 นาที)
  ตอนสลับ ใครที่ขอรหัสค้างไว้อาจต้องขอใหม่ 1 ครั้ง
- กฎว่าใครเข้าได้เหมือนเดิม: บัญชีหรือพนักงานที่ถูกปิด → 404,
  พนักงานที่ยังไม่มีบัญชี → สร้างให้ตอนขอรหัส, เช็กซ้ำหลังยืนยันรหัสก่อนออก token
- บอทอ่าน Firestore ในนามบัญชี `teams-bot@jmi.local` (เข้าด้วย custom token เหมือนเดิม) กฎ Firestore จึงยังคุมว่าอ่านอะไรได้
- ถ้า IIS ตั้งให้ตอบก่อนแล้วทำงานต่อไม่ได้ บอทจะตอบในเธรดภายใน 4.5 วินาทีแทน (แบบที่ Worker ทำเมื่อไม่มี Workflow)

## ที่ปล่อยให้คนเขียนตัดสิน
- แบ่งไฟล์ใน `lib/` ยังไง
- ข้อความใน `selftest.php` และคู่มือ

## การทดสอบ
- เครื่องนี้ไม่มี PHP: ทดสอบจริงบนเซิร์ฟเวอร์ของ IT
- OTP: `selftest.php` → dev ขอรหัส → ยืนยันรหัส → เข้าระบบ dev ได้
  กรณีผิด: อีเมลไม่มีในระบบ, รหัสผิด, ขอรหัสถี่, เรียกจากที่อยู่ที่ไม่อนุญาต
  แล้วค่อยเปลี่ยน `.env.production` ไป UAT
- บอท: เรียก `/teams` โดยไม่มีลายเซ็น → 401, แล้วเปลี่ยน Callback ใน Teams → ถามจริง 1 คำถาม
  → เห็น "รับคำถามแล้ว" ในเธรดและการ์ดคำตอบในแชนเนล

## ลำดับสลับระบบ
1. วางไฟล์บน IIS, `selftest.php` ผ่าน
2. OTP dev → OTP UAT (merge `.env.production`)
3. บอท: เปลี่ยน Callback URL ใน Teams
4. ใช้ได้ครบ 1–2 วัน → ลบ Worker 3 ตัวใน Cloudflare, ลบ `otp-worker/` และ `bot/`, แก้คู่มือที่อ้างถึง Cloudflare

## รอจาก IT
เซิร์ฟเวอร์ไหน, เปิดออกอินเทอร์เน็ตด้วย HTTPS ได้ไหม, PHP เวอร์ชันอะไร,
เปิด curl/openssl และ URL Rewrite หรือยัง, ยอมให้ web.config ตั้ง responseBufferLimit และเวลาทำงานต่อครั้งได้ราว 40 วินาทีไหม,
เรียกออกไป Google (`*.googleapis.com`), Backoffice OTP API และ Teams Workflow (`*.logic.azure.com` / `*.powerplatform.com`) ได้ไหม,
ใครวางไฟล์และไฟล์ความลับ

## เปลี่ยนแปลง 2026-12-15: บอทใช้ Claude แทน Gemini

ผู้ใช้ขอให้บอท Teams บนเซิร์ฟเวอร์ PHP ถาม Claude แทน Gemini (ฟีเจอร์ Assistance ในเว็บยังใช้ Gemini เหมือนเดิม)
- เรียก `POST https://api.anthropic.com/v1/messages` ตรงด้วย curl (`anthropic-version: 2026-10-21`) ไม่ใช้ PHP SDK เพราะต้องใช้ Composer และ PHP ใหม่กว่า 5.6
- โมเดลเริ่มต้น `claude-opus-5-5`, effort `low` (คำถามแชต), `max_tokens` 4096, เปิด `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`) ถ้าคำถามถูกปฏิเสธโดยตัวกรองความปลอดภัย
- ถามซ้ำ 1 ครั้งเมื่อได้ 429/500/503/529 ภายในเวลาที่เหลือ; 400/401/402/403/404 ตอบข้อความขอโทษทันที; `stop_reason: refusal` ตอบข้อความสุภาพ
- ตั้งค่า: `AI_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` (ไม่บังคับ) แทน `GEMINI_API_KEY`, `GEMINI_MODEL`; เรียกออกไปที่ `api.anthropic.com` แทน `generativelanguage.googleapis.com`

### อัปเดต: กลับไปใช้ Gemini ก่อน, Claude เก็บเป็นร่าง

ลองกับ Claude จริงแล้วติดที่บัญชีไม่มีเครดิต ทีมขอหารือก่อนว่าจะใช้เงินใคร จึงตั้ง Gemini เป็นค่าเริ่มต้น (`AI_PROVIDER` = `gemini`, ทำงานเหมือนบอทเดิมทุกอย่าง) และเก็บโค้ด Claude ไว้ เปิดใช้ได้ด้วย `AI_PROVIDER` = `claude` โดยไม่ต้องแก้โค้ด
- Claude: ส่ง `fallbacks` เฉพาะรุ่นที่รองรับ (Opus 5.5, Opus 5, Sonnet 5.5, Fable 5.1/5.2) — Haiku 5.5 ไม่รองรับ
- ข้อผิดพลาดจาก Claude แสดงเหตุผลของ API (เช่น "credit balance is too low") ใน selftest เพื่อให้ IT รู้สาเหตุ
