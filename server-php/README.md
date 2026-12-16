# JMI E-Service server (PHP บน IIS)

แทน Cloudflare Workers เดิม 3 ตัว:

| ที่อยู่ | งาน | แทน |
|---|---|---|
| `POST /otp/request`, `POST /otp/verify` | เข้าสู่ระบบด้วย OTP ของ Backoffice แล้วออกบัตรผ่าน Firebase | `jmi-eservice-otp-dev`, `jmi-eservice-otp-uat` |
| `POST /teams` | บอท Teams (@น้องบอท) ตอบจาก Knowledge Base ด้วย Gemini (เปลี่ยนเป็น Claude ได้) | `jmi-eservice-bot` |
| `GET /` | เช็กว่ายังทำงาน | |

PHP ล้วน ไม่ต้องลง Composer รันได้ตั้งแต่ PHP 5.6 ถึง 8.x (แนะนำ 8.x เพราะ 5.6 ไม่มีอัปเดตความปลอดภัยแล้ว)

## สิ่งที่เซิร์ฟเวอร์ต้องมี
- IIS + **URL Rewrite** + PHP ผ่าน FastCGI
- PHP extension: `curl`, `openssl`, `mbstring`, `json` และ `curl.cainfo` ชี้ไปที่ `cacert.pem` ที่ใหม่
- เปิดให้เรียกจาก**อินเทอร์เน็ต**ด้วย **HTTPS** (ใบรับรองจริง) เพราะพนักงานเข้าระบบจากนอกออฟฟิศ และ Teams ต้องเรียกเข้ามา
- เรียกออกไปได้: `oauth2.googleapis.com`, `identitytoolkit.googleapis.com`, `firestore.googleapis.com`,
  `generativelanguage.googleapis.com` (ถ้าใช้ Claude: `api.anthropic.com`), `backoffice.jaymartinsurance.co.th`, และ URL ของ Teams Workflow

## ติดตั้ง (ทำแยก dev และ UAT)
1. **วางไฟล์**: คัดลอกทั้งโฟลเดอร์ `server-php/` เป็นเว็บไซต์หรือแอปใน IIS เช่น `https://<เซิร์ฟเวอร์>/eservice-dev/`
2. **โฟลเดอร์ความลับ (นอกโฟลเดอร์เว็บ)** เช่น `C:\Secrets\eservice-dev\`
   - วางไฟล์กุญแจ service account ของ Firebase (โปรเจกต์ dev หรือ UAT ให้ตรงกัน) เป็น `firebase-service-account.json`
   - สร้างโฟลเดอร์ `data\`
   - ให้สิทธิ์ app pool อ่านกุญแจ และเขียน `data\` ได้ คนอื่นห้ามอ่าน:
     ```powershell
     icacls "C:\Secrets\eservice-dev" /inheritance:r /grant "Administrators:(OI)(CI)F" "IIS AppPool\<ชื่อ app pool>:(OI)(CI)M"
     ```
3. **ไฟล์ตั้งค่า**: คัดลอก `config.example.php` เป็น `config.php` ในโฟลเดอร์เว็บ แล้วกรอกค่า (ดูคำอธิบายในไฟล์)
   - dev: `ALLOWED_ORIGINS` = `http://localhost:3000` และเว้นส่วนบอทว่าง
   - UAT: `ALLOWED_ORIGINS` = `https://xsuwanneety-peanuts.github.io` และกรอกส่วนบอท
   - AI ที่ตอบ: ค่าเริ่มต้น `AI_PROVIDER` = `gemini` ใส่ `GEMINI_API_KEY` (Google AI Studio, free tier มีโควตาจำกัด)
   - **Claude (ร่างไว้ ยังไม่ใช้):** ถ้าทีมตัดสินใจใช้ ตั้ง `AI_PROVIDER` = `claude` และใส่ `ANTHROPIC_API_KEY` (Claude Console > API Keys บัญชีต้องเติมเครดิต และควรตั้งวงเงินต่อเดือน) ค่าเริ่มต้นเป็น `claude-opus-5-5` ถ้าอยากประหยัดใส่ `CLAUDE_MODEL` = `claude-haiku-5-5`
4. **IIS สำหรับบอท** (UAT): บอทต้องตอบ Teams ก่อนแล้วทำงานต่อเบื้องหลัง
   - ตั้ง `responseBufferLimit` ของ PHP handler ของเว็บนี้เป็น 0 (IIS Manager > Handler Mappings > PHP > Edit
     หรือแก้ใน `applicationHost.config` ของเว็บนี้)
   - FastCGI `activityTimeout` และ `requestTimeout` อย่างน้อย 60 วินาที
   - ถ้าตั้งไม่ได้ ให้เว้น `TEAMS_WORKFLOW_URL` ว่าง บอทจะตอบในเธรดภายใน 4.5 วินาทีแทน (คำถามยากอาจตอบไม่ทัน และถ้าใช้ Claude มักไม่ทัน)
5. **เช็กเครื่อง**: ในโฟลเดอร์เว็บ รัน
   ```powershell
   php selftest.php
   ```
   ต้องขึ้น `All checks passed.`
6. **รันเทสต์**:
   ```powershell
   php tests\run.php
   ```
   ต้องขึ้น `FAIL 0`
7. เปิด `https://<เซิร์ฟเวอร์>/eservice-dev/` ต้องเห็น `{"ok":true,...}` และเปิด `/lib/http.php`, `/config.php`, `/data/knowledge.json` ต้องได้ 404

## สลับระบบ (Cloudflare ยังเปิดไว้จนกว่าตัวใหม่ใช้ได้)
1. **OTP dev**: แก้ `VITE_OTP_API_URL` ใน `.env.development.local` (ไฟล์บนเครื่องตัวเอง ไม่เข้า git) เป็น `https://<เซิร์ฟเวอร์>/eservice-dev` แล้วลองเข้าระบบ dev จริง
   ลองกรณีผิดด้วย: อีเมลที่ไม่มีในระบบ, รหัสผิด, ขอรหัสซ้ำภายใน 1 นาที
2. **OTP UAT**: แก้ `.env.production` แล้ว merge เข้า main (GitHub Actions deploy ให้) ลองเข้าระบบ UAT จริง
3. **บอท**: ใน Teams > ⋯ ของทีม > Manage team > Apps > Outgoing webhook เดิม > แก้ Callback URL เป็น
   `https://<เซิร์ฟเวอร์>/eservice-uat/teams` แล้วถามจริง 1 คำถาม
   ต้องเห็น "รับคำถามแล้วค่ะ…" ในเธรด และการ์ดคำตอบในแชนเนล
4. ใช้ได้ครบ 1–2 วัน: ลบ Worker 3 ตัวใน Cloudflare, ลบโฟลเดอร์ `otp-worker/` และ `bot/` ใน repo

ช่วงสลับ คนที่ขอรหัสค้างไว้อาจต้องขอใหม่ 1 ครั้ง

## เมื่อแก้บทความที่มากับระบบ
บทความใน `src/data/knowledgeBase.ts` ต้องส่งออกให้บอทใหม่ทุกครั้ง:
```powershell
npm run export:knowledge
```
แล้ววาง `server-php/data/knowledge.json` ใหม่บนเซิร์ฟเวอร์ (บทความที่พนักงานเขียนในระบบ บอทอ่านจาก Firestore เอง)

## ความปลอดภัย
- `config.php`, กุญแจ และ `DATA_DIR` ห้ามเข้า git และห้ามอยู่ในโฟลเดอร์เว็บ (ยกเว้น `config.php` ที่ web.config ซ่อนไว้)
- log มีแค่ชื่อข้อผิดพลาดสั้นๆ ไม่มีอีเมล รหัส OTP Ref token คำถาม หรือความลับ
- `/otp/*` รับเฉพาะหน้าเว็บใน `ALLOWED_ORIGINS`, `/teams` รับเฉพาะคำขอที่มีลายเซ็น HMAC ของ Teams
- จำกัดต่ออีเมล: ขอรหัส 1 ครั้ง/นาที, ลองรหัส 5 ครั้ง/นาที
