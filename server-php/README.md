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

## ติดตั้งด้วย Docker (เซิร์ฟเวอร์ 192.168.30.41 ที่ใช้ร่วมกับ LeaveOS และ Daily Dashboard)
ใช้ `Dockerfile` และ `docker-compose.yml` ที่รากของ repo ทำตามมาตรฐาน compose ของทีม dev
(ผู้ใช้ `10001` ไม่ใช่ root, `cap_drop: ALL`, จำกัด RAM 512m, เปิดพอร์ตเฉพาะ `127.0.0.1`, ข้อมูลลับใน `.env.prod`)
ใน container มี nginx (พอร์ต 8080) กับ PHP 8.3-FPM และ `sqlsrv` สำหรับ SQL Server
และหน้าเว็บ React ที่ build ตอนสร้าง image (ค่าเดียวกับ `.env.production` แต่ OTP เรียกเซิร์ฟเวอร์เดียวกัน)
`/` คือหน้าเว็บ · `/health` ตรวจ PHP · `/otp/*`, `/api/*`, `/assist`, `/teams` ไป PHP
ต้องมีโดเมนของหน้าเว็บใน `ALLOWED_ORIGINS` ไม่อย่างนั้นการขอ OTP จะได้ 403

เครื่องนี้มีระบบที่พนักงานใช้ทุกวันรันอยู่ **ทำอะไรต้องไม่กระทบระบบเดิม** ชื่อของ DeskOS บนเครื่อง:
โฟลเดอร์ `/root/deskos` · container `deskos-app` · image `deskos:<วันที่>-<commit>` (ห้าม `latest`) ·
พอร์ต `127.0.0.1:8001` · nginx `sites-available/deskos.conf` · deploy key `~/.ssh/deskos_deploy` + `Host github-deskos`

**ห้ามเด็ดขาดบนเครื่องนี้:** `docker system prune` / `docker image prune -a` (ลบ image สำรองของทุกระบบ),
`docker compose down` หรือแตะ container ของระบบอื่น, `git clean` / `git checkout -f` (ลบ `.env.prod`),
`git config --global`, `systemctl restart nginx` หรือ `reboot` โดยไม่แจ้งเจ้าของระบบอื่น

**ครั้งแรก** (เป็น root)
1. ตรวจของที่มีอยู่: `docker ps`, `ss -ltnp` (พอร์ต 8001 ต้องว่าง), `free -h`, `df -h /`
2. deploy key (อ่านอย่างเดียว) แล้วเพิ่ม public key ใน GitHub ที่ repo > Settings > Deploy keys (**ไม่ติ๊ก** Allow write access):
   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/deskos_deploy -N "" -C "deskos-deploy@192.168.30.41"
   cat ~/.ssh/deskos_deploy.pub
   cat >> ~/.ssh/config <<'EOF'

   Host github-deskos
     HostName github.com
     HostKeyAlias github.com
     User git
     IdentityFile ~/.ssh/deskos_deploy
     IdentitiesOnly yes
   EOF
   ssh -T git@github-deskos           # ต้องเห็น successfully authenticated
   git clone git@github-deskos:xsuwanneety-peanuts/eServices.git /root/deskos
   ```
   (ต้องต่อท้าย `~/.ssh/config` เท่านั้น `Host github.com` เป็นของ LeaveOS)
3. ข้อมูลลับ เขียนด้วย heredoc (ห้ามใช้ nano บนเครื่องนี้):
   ```bash
   cd /root/deskos
   cp .env.prod.example .env.prod && chmod 600 .env.prod    # แล้วกรอกค่าจริง
   printf 'DESKOS_PORT=8001\nDESKOS_SUBNET=<วง IP ที่ IT ยืนยันว่าว่าง เช่น 10.x.y.0/24>\n' > .env
   printf '.env.prod\n.env\nsecrets/\ndeploy.log\n.deploy-confirmed\n' >> .git/info/exclude
   mkdir -p secrets                                         # วางกุญแจ Firebase เป็น secrets/firebase-service-account.json
   chown 10001 secrets/firebase-service-account.json && chmod 400 secrets/firebase-service-account.json
   ```
4. **ห้าม build บนเครื่องนี้** (2 CPU / แรม 3.8 GB ใช้ร่วมกับระบบอื่น) build บน PC ใน WSL แล้วส่ง image ขึ้นมา
   (WSL ต้อง ssh เข้าเครื่องนี้ได้ด้วยชื่อ `deskos` ใน `~/.ssh/config` ของ WSL):
   ```bash
   bash scripts/ship-image.sh            # บน PC: build deskos:<วันที่>-<commit> แล้ว docker load บนเซิร์ฟเวอร์
   ```
5. ขึ้นระบบบนเซิร์ฟเวอร์: `cd /root/deskos && bash scripts/deploy.sh`
   - ไม่ยอมขึ้นถ้า `DESKOS_SUBNET` ไม่ได้ตั้ง หรือชนกับวงของบริษัท (Wi-Fi 172.20, VPN 10.212.134, 192.168)
     เส้นทางของเครื่อง หรือเครือข่าย Docker ของระบบอื่น (`scripts/check-subnet.sh`)
   - ขึ้นแล้ว healthy จะ **ถอยเองภายใน 3 นาที** ถ้าไม่มีใครยืนยัน ให้ยืนยันจาก **PC ที่ต่อ Wi-Fi ออฟฟิศ** (ไม่ใช่ VPN) หลังเปิด
     LeaveOS และ Daily Dashboard ได้: `ssh deskos bash /root/deskos/scripts/confirm-deploy.sh`
     (ถ้าการ deploy ตัดเครื่องจาก Wi-Fi แบบวันที่ 17 ธ.ค. 2026 จะไม่มีใครยืนยันได้ ระบบจึงถอยเอง)
6. ตรวจ: `ss -ltnp | grep 8001` ต้องเป็น `127.0.0.1:8001` และ `docker ps` ระบบอื่นต้องยัง "Up X days"
7. nginx ของเครื่อง (เมื่อได้โดเมน `deskos.jaymartinsurance.co.th` ชี้มาที่ 192.168.30.41 แล้ว):
   ```bash
   cp /root/deskos/docker/host-nginx-deskos.conf /etc/nginx/sites-available/deskos.conf
   ln -s /etc/nginx/sites-available/deskos.conf /etc/nginx/sites-enabled/deskos.conf
   nginx -t && systemctl reload nginx                       # reload เท่านั้น ห้าม restart
   curl -sS -I --resolve deskos.jaymartinsurance.co.th:443:127.0.0.1 https://deskos.jaymartinsurance.co.th
   curl -sS -I --resolve deskos.jaymartinsurance.co.th:8443:127.0.0.1 https://deskos.jaymartinsurance.co.th:8443
   curl -sk --resolve leaveos.jaymartinsurance.co.th:8443:127.0.0.1 https://leaveos.jaymartinsurance.co.th:8443  # ต้องล้ม (handshake ถูกปฏิเสธ)
   ```
   ห้ามใส่ `default_server` หรือ `http2` (LeaveOS ใช้อยู่) และใช้ใบรับรอง wildcard ตัวเดียวกับระบบอื่น

   **ทางเข้าจากอินเทอร์เน็ต:** ไฟล์นี้ฟังพอร์ต **8443** ให้ DeskOS อย่างเดียว ให้ IT ตั้ง firewall บริษัท
   `IP สาธารณะ:443 → 192.168.30.41:8443` และ DNS สาธารณะ `deskos.jaymartinsurance.co.th → IP สาธารณะ`
   ชื่ออื่นที่เข้ามาทาง 8443 (เช่น LeaveOS) ถูกปฏิเสธตั้งแต่ TLS handshake และจำกัด 10 request/วินาทีต่อ IP
   ส่วนพอร์ต 443 ยังเป็นทางเข้าภายใน (Wi-Fi และ VPN) ตาม DNS ภายใน

**ทุกครั้งที่ขึ้นเวอร์ชันใหม่:** บน PC `bash scripts/ship-image.sh` → บนเซิร์ฟเวอร์ `bash scripts/deploy.sh` → ยืนยันจาก Wi-Fi ภายใน 3 นาที (บันทึกลง `deploy.log`)
**ย้อนเวอร์ชัน:** `docker image ls deskos` แล้ว `DESKOS_IMAGE_TAG=<tag ก่อนหน้า> docker compose up -d --no-deps app`
เก็บ image ที่รันอยู่ + 2 tag ก่อนหน้า ลบทีละ tag ด้วย `docker rmi deskos:<tag>` เท่านั้น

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
  - "จดจำการเข้าสู่ระบบ" อยู่ได้ `REMEMBER_DAYS` วัน (ค่าเริ่มต้น 30) ถ้าไม่จดจำ หมดเมื่อปิดเบราว์เซอร์ และไม่เกิน 8 ชั่วโมง
  - ปิดบัญชีพนักงานแล้ว session ของคนนั้นหมดทันทีในคำขอถัดไป

## OTP แบบใหม่ (มาตรฐาน "Login ด้วย OTP ทางอีเมล" ของบริษัท)
DeskOS สร้างรหัสเอง เก็บแค่ HMAC-SHA256 แล้วส่งเมลผ่าน JMI Core Email Service แทน `getOTP.php` ของ Backoffice
ใช้ได้ทั้ง `AUTH_MODE=firebase` (ได้บัตรผ่าน Firebase) และ `session`

- เปิดใช้: `OTP_FLOW=core` ใน `.env.prod` **และ** ship image ด้วย `OTP_FLOW=core bash scripts/ship-image.sh`
  (หน้าเว็บต้องตรงกับเซิร์ฟเวอร์ ถ้าเปิดฝั่งเดียว login ไม่ได้) ปิด: กลับเป็น `backoffice` ทั้งสองฝั่ง
  พอเปิด `core` แล้ว `/otp/*` (OTP ของ Backoffice) ตอบ 404 ทุกคนต้องเข้าทางใหม่ตามคู่มือ
- ต้องรันใน Docker (PHP-FPM): ส่งคำตอบก่อนแล้วค่อยส่งเมล (`fastcgi_finish_request`) ถ้าเซิร์ฟเวอร์ไม่มีฟังก์ชันนี้ (เช่น IIS)
  `/api/auth/*` ตอบ 503 แทน เพราะเวลาตอบจะบอกได้ว่าอีเมลมีในระบบไหม
- IP ของผู้ใช้: เชื่อ `X-Forwarded-For` เฉพาะคำขอที่มาจาก `TRUSTED_PROXIES` (docker compose ตั้งให้เป็น `DESKOS_SUBNET` เอง)
- เส้นทาง: `POST /api/auth/send-otp` `{email}`, `POST /api/auth/verify-otp` `{email, code, remember?}`, `POST /api/auth/logout`
- ข้อมูล: ไฟล์ SQLite `DATA_DIR/otp.sqlite` (ตาราง `otp_requests`, `otp_verifies`, `login_otps`, `otp_users`, `audit_log`)
  ลบแถวเก่ากว่า 1 วันเองทุกครั้งที่มีคนขอรหัส ย้ายไป SQL Server ทีหลังได้
- ค่าที่ต้องตั้ง (ดู `.env.prod.example`): `ALLOWED_EMAIL_DOMAIN`, `OTP_HMAC_SECRET` (≥ 32 ตัว คนละตัวกับ `APP_SECRET`),
  `CORE_EMAIL_URL`, `CORE_EMAIL_TOKEN`, `CORE_EMAIL_SERVICE_NAME` (ขอจากทีม IT ที่ดูแล Core Email; token ตั้งด้วย `secrets/set-secret.sh`)
- เพดาน (ค่าเริ่มต้นตามคู่มือ): ขอรหัส 5 ครั้ง/ชม./อีเมล, รอ 60 วินาทีระหว่างครั้ง, 20 ครั้ง/ชม./IP,
  ยืนยัน 60 ครั้ง/ชม./IP, ผิด 5 ครั้งล็อก 15 นาที ถ้าทั้งออฟฟิศออกเน็ตด้วย IP เดียว ให้เพิ่ม `OTP_MAX_PER_HOUR_PER_IP`
- `APP_ENV`: ตั้ง `development`, `uat` หรือ `test` บนเครื่องทดสอบ ค่าอื่นทั้งหมด (รวมค่าว่าง) ถือเป็น production:
  ไม่ใช้ `MAIL_REDIRECT` และ `MAIL_MODE=outbox` แม้จะตั้งไว้ และถ้า `OTP_FLOW=core` แต่ขาดค่าข้างบน
  (หรือ `CORE_EMAIL_URL` ไม่ใช่ https) container จะไม่ขึ้น (`tools/check-config.php` บอกชื่อค่าที่ขาด) และ `/api/auth/*` ตอบ 503
- dev / UAT: `MAIL_REDIRECT=อีเมลเรา` ส่งเมลทุกฉบับมาที่เรา, `MAIL_MODE=outbox` ไม่ส่งจริง เขียนเมลไว้ที่ `DATA_DIR/outbox/`
- ดูว่าส่งเมลไม่สำเร็จไหม: ตาราง `audit_log` แถว `send_failed` (ช่อง `reason` เช่น `status_500`, `network`) ไม่มีรหัสหรือ token ในตารางนี้

## พัฒนาบนเครื่องตัวเอง (localhost ไม่ใช้ Cloudflare)
1. ดาวน์โหลด key ของ Firebase dev (e-service-mockup → Project settings → Service accounts → Generate new private key)
   บันทึกเป็น `secrets/dev-firebase-service-account.json` (ไม่ขึ้น git)
2. `.env.development.local` ใส่ `VITE_OTP_FLOW=core`
3. เปิด 2 terminal: `npm run dev:api` (PHP ใน Docker ที่ `127.0.0.1:8091` ปิดหน้าต่างนี้ไม่ได้) และ `npm run dev`
4. ขอรหัสที่ http://localhost:3000 แล้วดูรหัสด้วย `npm run dev:otp` (ไม่ส่งเมลจริง: `MAIL_MODE=outbox`)
- แก้ PHP ใน `server-php/` เห็นผลทันที (mount เข้า container) ค่าตั้งอยู่ใน `.env.dev-api` (สร้างเองครั้งแรก ไม่ขึ้น git)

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
