# DeskOS server (PHP ใน Docker บนเซิร์ฟเวอร์ Linux)

แทน Cloudflare Workers เดิม 3 ตัว และ AI ของหน้า Assistance:

| ที่อยู่ | งาน | แทน |
|---|---|---|
| `POST /otp/request`, `POST /otp/verify` | เข้าสู่ระบบด้วย OTP ของ Backoffice แล้วออกบัตรผ่าน Firebase | `jmi-eservice-otp-dev`, `jmi-eservice-otp-uat` |
| `POST /teams` | บอท Teams (@น้องบอท) ตอบจาก Knowledge Base ด้วย Claude | `jmi-eservice-bot` |
| `POST /assist` | หน้า Knowledge › Assistance บนเว็บถาม Claude (Haiku) ผ่านเซิร์ฟเวอร์ ต้องล็อกอินแล้ว อ่านลิงก์ด้วย web fetch | Gemini ผ่าน Firebase AI Logic |
| `POST /api/otp/request`, `POST /api/otp/verify`, `POST /api/logout`, `GET /api/me` | เข้าสู่ระบบด้วย session ของเซิร์ฟเวอร์เอง (ใช้เมื่อ `AUTH_MODE=session` เท่านั้น) | บัตรผ่านของ Firebase |
| `GET /` | เช็กว่ายังทำงาน | |

PHP ล้วน ไม่ต้องลง Composer รันได้ตั้งแต่ PHP 5.6 ถึง 8.x (แนะนำ 8.x เพราะ 5.6 ไม่มีอัปเดตความปลอดภัยแล้ว)

## ติดตั้งด้วย Docker (เซิร์ฟเวอร์ Linux ของบริษัท)
ใช้ `Dockerfile` และ `docker-compose.yml` ที่รากของ repo ทำตามมาตรฐาน compose ของทีม dev
(ผู้ใช้ `10001` ไม่ใช่ root, `cap_drop: ALL`, จำกัด RAM 512m, เปิดพอร์ตเฉพาะ `127.0.0.1`, ข้อมูลลับใน `.env.prod`)
ใน container มี nginx (พอร์ต 8080) กับ PHP 8.3-FPM และ `sqlsrv` สำหรับ SQL Server

**ครั้งแรก** (ในโฟลเดอร์ที่ `git clone` ไว้บนเซิร์ฟเวอร์):
1. `cp .env.prod.example .env.prod` แล้วกรอกค่า และ `chmod 600 .env.prod`
2. วางกุญแจ service account ของ Firebase ที่ `secrets/firebase-service-account.json`
   แล้วให้ผู้ใช้ 10001 อ่านได้: `sudo chown 10001 secrets/firebase-service-account.json && chmod 400 secrets/firebase-service-account.json`
3. ตั้งพอร์ตที่ทีม dev ให้ (ค่าเริ่มต้น 8100): ใส่ `DESKOS_PORT=<พอร์ต>` ในไฟล์ `.env` ข้าง `docker-compose.yml`
4. ขอทีม dev เพิ่ม server block ใน nginx ของเครื่อง: `server_name deskos.jaymartinsurance.co.th` ส่งต่อไป
   `http://127.0.0.1:<พอร์ต>` พร้อม `proxy_read_timeout 60s;` และ `proxy_buffering off;` (บอทต้องตอบ Teams ก่อนแล้วทำงานต่อ)

**ทุกครั้งที่ขึ้นเวอร์ชันใหม่**:
```bash
git pull
DESKOS_IMAGE_TAG=<เวอร์ชัน> docker compose up -d --build
docker compose ps                                  # ต้องขึ้น healthy
docker compose exec app php /var/www/app/selftest.php   # ต้องขึ้น All checks passed.
```
ถ้ามีปัญหา สั่ง `DESKOS_IMAGE_TAG=<เวอร์ชันก่อนหน้า> docker compose up -d` (image เดิมยังอยู่บนเครื่อง)

ตอน build เซิร์ฟเวอร์ต้องออกไปที่ Docker Hub, `deb.debian.org`, `packages.microsoft.com` และ `pecl.php.net` ได้
ตอนรัน container ต้องออกไปที่ปลายทางในหัวข้อ "สิ่งที่เซิร์ฟเวอร์ต้องมี" ด้านล่าง

ใน container ไม่มี `config.php`: ค่าทั้งหมดมาจาก `.env.prod` ชื่อเดียวกับใน `config.example.php`
(ถ้ามี `config.php` ระบบจะใช้ไฟล์นั้นก่อน เช่นตอนรันบน IIS หรือบนเครื่องตัวเอง)

## ติดตั้งแบบเดิมบน IIS

### สิ่งที่เซิร์ฟเวอร์ต้องมี
- IIS + **URL Rewrite** + PHP ผ่าน FastCGI
- PHP extension: `curl`, `openssl`, `mbstring`, `json` และ `curl.cainfo` ชี้ไปที่ `cacert.pem` ที่ใหม่
- เปิดให้เรียกจาก**อินเทอร์เน็ต**ด้วย **HTTPS** (ใบรับรองจริง) เพราะพนักงานเข้าระบบจากนอกออฟฟิศ และ Teams ต้องเรียกเข้ามา
- เรียกออกไปได้: `oauth2.googleapis.com`, `identitytoolkit.googleapis.com`, `firestore.googleapis.com`,
  `api.anthropic.com` (Claude), `backoffice.jaymartinsurance.co.th`, และ URL ของ Teams Workflow

### ติดตั้ง (ทำแยก dev และ UAT)
1. **วางไฟล์**: คัดลอกทั้งโฟลเดอร์ `server-php/` เป็นเว็บไซต์หรือแอปใน IIS เช่น `https://<เซิร์ฟเวอร์>/deskos-dev/`
2. **โฟลเดอร์ความลับ (นอกโฟลเดอร์เว็บ)** เช่น `C:\Secrets\deskos-dev\`
   - วางไฟล์กุญแจ service account ของ Firebase (โปรเจกต์ dev หรือ UAT ให้ตรงกัน) เป็น `firebase-service-account.json`
   - สร้างโฟลเดอร์ `data\`
   - ให้สิทธิ์ app pool อ่านกุญแจ และเขียน `data\` ได้ คนอื่นห้ามอ่าน:
     ```powershell
     icacls "C:\Secrets\deskos-dev" /inheritance:r /grant "Administrators:(OI)(CI)F" "IIS AppPool\<ชื่อ app pool>:(OI)(CI)M"
     ```
3. **ไฟล์ตั้งค่า**: คัดลอก `config.example.php` เป็น `config.php` ในโฟลเดอร์เว็บ แล้วกรอกค่า (ดูคำอธิบายในไฟล์)
   - dev: `ALLOWED_ORIGINS` = `http://localhost:3000` และเว้นส่วนบอทว่าง
   - UAT: `ALLOWED_ORIGINS` = `https://xsuwanneety-peanuts.github.io` และกรอกส่วนบอท
   - AI ที่ตอบคือ Claude: ใส่ `ANTHROPIC_API_KEY` (Claude Console > API keys ของบัญชีบริษัท ต้องมีเครดิต) บอทใช้ `claude-opus-5-5`
     (เปลี่ยนได้ที่ `CLAUDE_MODEL`) หน้า Assistance ใช้ `claude-haiku-5-5` (เปลี่ยนได้ที่ `ASSIST_MODEL`)
4. **IIS สำหรับบอท** (UAT): บอทต้องตอบ Teams ก่อนแล้วทำงานต่อเบื้องหลัง
   - ตั้ง `responseBufferLimit` ของ PHP handler ของเว็บนี้เป็น 0 (IIS Manager > Handler Mappings > PHP > Edit
     หรือแก้ใน `applicationHost.config` ของเว็บนี้)
   - FastCGI `activityTimeout` และ `requestTimeout` อย่างน้อย 60 วินาที
   - ถ้าตั้งไม่ได้ ให้เว้น `TEAMS_WORKFLOW_URL` ว่าง บอทจะตอบในเธรดภายใน 4.5 วินาทีแทน (คำถามยากมักตอบไม่ทัน)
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
7. เปิด `https://<เซิร์ฟเวอร์>/deskos-dev/` ต้องเห็น `{"ok":true,...}` และเปิด `/lib/http.php`, `/config.php`, `/data/knowledge.json` ต้องได้ 404

## สลับระบบ (Cloudflare ยังเปิดไว้จนกว่าตัวใหม่ใช้ได้)
1. **OTP dev**: แก้ `VITE_OTP_API_URL` ใน `.env.development.local` (ไฟล์บนเครื่องตัวเอง ไม่เข้า git) เป็น `https://<เซิร์ฟเวอร์>/deskos-dev` แล้วลองเข้าระบบ dev จริง
   ลองกรณีผิดด้วย: อีเมลที่ไม่มีในระบบ, รหัสผิด, ขอรหัสซ้ำภายใน 1 นาที
2. **OTP UAT**: แก้ `.env.production` แล้ว merge เข้า main (GitHub Actions deploy ให้) ลองเข้าระบบ UAT จริง
3. **บอท**: ใน Teams > ⋯ ของทีม > Manage team > Apps > Outgoing webhook เดิม > แก้ Callback URL เป็น
   `https://<เซิร์ฟเวอร์>/deskos-uat/teams` แล้วถามจริง 1 คำถาม
   ต้องเห็น "รับคำถามแล้วค่ะ…" ในเธรด และการ์ดคำตอบในแชนเนล
4. ใช้ได้ครบ 1–2 วัน: ลบ Worker 3 ตัวใน Cloudflare, ลบโฟลเดอร์ `otp-worker/` และ `bot/` ใน repo

ช่วงสลับ คนที่ขอรหัสค้างไว้อาจต้องขอใหม่ 1 ครั้ง

## ฐานข้อมูล SQL Server (ตั้งแต่ Task 1)
ตารางทั้งหมดอยู่ใน `sql/001_schema.sql` (ต้องใช้ SQL Server 2016 ขึ้นไป) โค้ดอ่านเขียนผ่าน `lib/db.php` เท่านั้น
ระบบละ 1 ฐานข้อมูล: `DeskOS_Dev` และ `DeskOS_UAT`

**บนเซิร์ฟเวอร์** (เมื่อทีม dev ให้ SQL Server แล้ว):
1. ขอทีม dev สร้าง SQL login สำหรับระบบนี้โดยเฉพาะ (ไม่ใช้ `sa`) ที่สร้างฐานข้อมูลและตารางได้
2. กรอก `DB_SERVER` (`host,port`), `DB_NAME`, `DB_USER`, `DB_PASS` ใน `.env.prod` แล้ว `docker compose up -d`
3. สร้างฐานข้อมูลและตาราง (รันซ้ำได้ ไม่ลบข้อมูลเดิม): `docker compose exec app php tools/schema.php`
4. `docker compose exec app php selftest.php` ต้องขึ้น `[OK] all tables there`

ถ้า `DB_SERVER` ว่าง selftest จะข้ามการตรวจฐานข้อมูล (ระบบขั้นที่ 1 ยังไม่ใช้ฐานข้อมูล)

**บนเครื่องนักพัฒนา** (SQL Server ใน Docker ไม่ต้องติดตั้งเอง):
1. สร้างไฟล์ `.env.dev-db` ที่รากของ repo (ไม่เข้า git) มีบรรทัดเดียว
   `MSSQL_SA_PASSWORD=<รหัสยาว มีตัวใหญ่ ตัวเล็ก ตัวเลข และสัญลักษณ์>`
2. `docker compose -f docker-compose.dev-db.yml --env-file .env.dev-db up -d --wait`
3. `npm run test:php:db` รันชุดทดสอบกับ SQL Server จริงด้วย (เปิดฐานข้อมูลให้เองถ้ายังไม่เปิด)
   ใช้ฐานข้อมูล `DeskOS_Test` และล้างข้อมูลในนั้นทุกครั้ง ไม่แตะ `DeskOS_Dev`

## เข้าสู่ระบบด้วย session (ตั้งแต่ Task 2)
- `AUTH_MODE=firebase` (ค่าเริ่มต้น ขั้นที่ 1): เว็บเข้าสู่ระบบผ่าน `/otp/*` แล้วได้บัตรผ่าน Firebase เหมือนเดิม ส่วน `/api/*` ตอบ 404 ทั้งหมด
- `AUTH_MODE=session`: เว็บเข้าสู่ระบบผ่าน `/api/otp/*` เซิร์ฟเวอร์เปิด session เก็บในตาราง `sessions`
  (เก็บแค่ SHA-256 ของรหัสในคุกกี้) คุกกี้ `deskos_session` เป็น `HttpOnly; Secure; SameSite=Lax`
  - ต้องมี `DB_*` และ `APP_SECRET` (สุ่มยาวๆ เช่น `openssl rand -hex 32`) ใน `.env.prod`
  - ใครเข้าได้: พนักงานในตาราง `employees` ที่ไม่ถูกปิดบัญชี และอีเมลใน `ADMIN_EMAILS` (เข้าได้แม้ยังไม่มีในตาราง)
  - "จดจำการเข้าสู่ระบบ" อยู่ได้ `REMEMBER_DAYS` วัน (ค่าเริ่มต้น 30) ถ้าไม่จดจำ หมดเมื่อปิดเบราว์เซอร์ และไม่เกิน 12 ชั่วโมง
  - ปิดบัญชีพนักงานแล้ว session ของคนนั้นหมดทันทีในคำขอถัดไป

## รันชุดทดสอบ
ชุดทดสอบรันใน Docker image ของระบบเอง (PHP 8.3 พร้อม `sqlsrv` เหมือนบนเซิร์ฟเวอร์) ไม่ต้องติดตั้ง PHP บนเครื่อง
ต้องมี Docker (บน Windows คือ Docker ใน WSL) จากรากของ repo:
```powershell
npm run test:php       # ทุกชุด ใช้ store แบบหน่วยความจำ
npm run test:php:db    # และเทสต์กับ SQL Server ใน Docker ด้วย (ต้องมี .env.dev-db)
```
ครั้งแรกจะ build image นานหน่อย ครั้งต่อไปใช้ของเดิม ต้องผ่านทั้งสองคำสั่งกับ `npm run lint` ก่อนเปิด Pull Request
(บน Linux หรือ Mac สั่ง `bash scripts/test-php.sh` หรือ `bash scripts/test-php.sh db` ได้เลย)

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
