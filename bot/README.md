# น้องบอท JMI E-Service สำหรับ Microsoft Teams

บอทใน Teams ที่ตอบคำถามจาก Knowledge Base ของ JMI E-Service แบบเดียวกับหน้า **Knowledge › Assistance**
ทำงานบน **Cloudflare Workers แผนฟรี** (ไม่ต้องผูกบัตร) และเรียก **Claude** (Claude API บัญชีบริษัท)

```
คนใน Teams พิมพ์  @น้องบอท ลาป่วยต้องทำยังไง
        │  (Teams Outgoing Webhook, ลงลายเซ็น HMAC)
        ▼
Cloudflare Worker  ── ตรวจลายเซ็น
   (bot/src)        ── อ่านบทความ "ทุกหน่วยงาน" จาก Firestore (ล็อกอินด้วยบัญชีบอท)
                    ── ถาม Claude ด้วยกฎของบอท
                    ── ตอบกลับเข้า channel
```

## บอทตอบจากอะไร
- บทความใน Knowledge Base ที่ตั้งเป็น **ทุกหน่วยงาน** และบทความที่มากับระบบ (ส่งให้ AI เฉพาะ 3 บทความที่ใกล้คำถามที่สุด)
- ถ้าไม่มีบทความที่ตอบได้ บอทจะตอบจาก **ความรู้ทั่วไป** โดยขึ้นต้นว่า "ℹ️ ไม่พบเรื่องนี้ใน Knowledge Base ของบริษัท…" และจะไม่แต่งว่าเป็นระเบียบของบริษัท (กฎของบอทอยู่ที่ `BOT_INSTRUCTION` ใน `bot/src/index.ts` แยกจากหน้า Assistance ที่ยังตอบจาก Knowledge Base อย่างเดียว)
- **ไม่ใช้บทความ "เฉพาะหน่วยงาน"** เพราะ Outgoing Webhook ไม่ได้บอกว่าใครถาม ข้อมูลเฉพาะหน่วยงานจึงไม่หลุดเข้า channel
- ใช้ได้ใน channel ของทีมที่สร้าง webhook และต้อง @mention บอท

## สิ่งที่ต้องเตรียม (ครั้งเดียว)

### 1. Claude API key (บัญชีบริษัท)
1. เปิด <https://platform.claude.com> เมนู **API keys** > **Create key** ด้วยบัญชีบริษัทที่มีเครดิต
2. คัดลอก key ไว้ใช้ในข้อ 5 (อย่าใส่ใน repo หรือส่งในแชท) ระบบแสดง key ให้ดูครั้งเดียว

### 2. บัญชีบอทใน Firebase (ใช้อ่าน Knowledge Base)
1. Firebase Console > โปรเจกต์ **e-service-uat-e8402** > Authentication > Users > **Add user**
2. อีเมล เช่น `teams-bot@jmi.local` และตั้งรหัสผ่านยาวๆ
3. ไม่ต้องเพิ่มใน Employee Directory บัญชีนี้อ่านได้เฉพาะบทความ "ทุกหน่วยงาน" ตามกฎ Firestore

### 3. Deploy Worker ขึ้น Cloudflare
```bash
cd bot
npm install
npx wrangler login      # เปิดเบราว์เซอร์ให้ล็อกอิน / สมัคร Cloudflare (ฟรี)
npx wrangler deploy
```
จะได้ URL เช่น `https://jmi-eservice-bot.<ชื่อบัญชี>.workers.dev` เปิดดูแล้วต้องขึ้น `{"ok":true,...}`

### 4. สร้าง Outgoing Webhook ใน Teams
1. ในทีมที่ต้องการ กด **⋯ > Manage team > Apps** แล้วเลือก **Create an outgoing webhook** (มุมขวาล่าง)
2. Name: `น้องบอท`
3. Callback URL: `https://jmi-eservice-bot.<ชื่อบัญชี>.workers.dev/teams`
4. Description: `ถามเรื่องระเบียบและขั้นตอนจาก Knowledge Base ของ JMI E-Service`
5. Profile picture: ใช้รูป `src/assets/assistant-avatar.png`
6. กด **Create** แล้วคัดลอก **Security token** ที่ขึ้นมา (แสดงครั้งเดียว)

ถ้าไม่มีปุ่มนี้ แปลว่าผู้ดูแล Teams ของบริษัทปิด Outgoing Webhook ไว้ ต้องขอให้เปิดก่อน

### 5. ใส่ความลับให้ Worker
รันทีละคำสั่ง แล้ววางค่าเมื่อระบบถาม (ค่าไม่แสดงบนหน้าจอและไม่เก็บใน repo)
```bash
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put TEAMS_HMAC_SECRET
npx wrangler secret put BOT_EMAIL
```

กุญแจ service account ของ Firebase project เดียวกับใน `wrangler.toml` (Project settings > Service accounts > Generate new private key) ส่งไฟล์เข้าไปตรงๆ แล้วลบไฟล์ทิ้ง:
```powershell
Get-Content <ไฟล์กุญแจ>.json -Raw | npx wrangler secret put FIREBASE_SERVICE_ACCOUNT
```

### 6. Workflow สำหรับส่งคำตอบขึ้นแชนเนล (แนะนำ)
คำตอบของ Outgoing Webhook จะอยู่ในเธรดเสมอ และ Teams รอได้แค่ 5 วินาที ถ้าตั้ง Workflow ไว้ บอทจะตอบในเธรดสั้นๆ ว่า "รับคำถามแล้ว" แล้วส่ง **ทุกคำตอบ** เป็นการ์ดใหม่ในแชนเนล (เห็นได้โดยไม่ต้องเปิดเธรด และไม่ติดเวลา 5 วินาที)
1. ใน channel เดียวกับที่ใช้บอท กด **⋯** ข้างชื่อ channel > **Workflows**
2. เลือกแม่แบบ **Post to a channel when a webhook request is received**
3. ตั้งชื่อ เช่น `น้องใจ - ส่งคำตอบ` กด Next แล้วเลือกทีมและ channel เดิม กด **Add workflow**
4. คัดลอก URL ที่ได้ (URL นี้ใครมีก็โพสต์เข้า channel ได้ ให้เก็บเป็นความลับ)
5. ใส่ให้ Worker:
   ```bash
   npx.cmd wrangler secret put TEAMS_WORKFLOW_URL
   ```
ถ้าไม่ตั้ง บอทจะพยายามตอบภายใน 5 วินาที และถ้าไม่ทันจะขอให้ถามใหม่

### 7. ทดสอบ
ใน channel พิมพ์ `@น้องบอท ลาป่วยต้องแนบใบรับรองแพทย์ไหม`
ดู log ได้ด้วย `npm run tail` (ในโฟลเดอร์ `bot`)

## Claude ที่บอทใช้
- โมเดล `claude-opus-5-5` (effort ต่ำ ตอบเร็ว) ถ้าต้องการประหยัด ใส่ `CLAUDE_MODEL = "claude-haiku-5-5"` ใน `[vars]` ของ `wrangler.toml` แล้ว `npx wrangler deploy`
- ถ้าคำถามถูกตัวกรองความปลอดภัยของ Claude ปฏิเสธ ระบบจะลองกับโมเดลสำรองให้เองในการเรียกครั้งเดียวกัน (server-side fallback) ถ้าโมเดลสำรองก็ปฏิเสธ บอทจะตอบขอโทษอย่างสุภาพ
- ถ้าบัญชีไม่มีเครดิตหรือ key ผิด บอทจะตอบขอโทษ และ log (`npx wrangler tail`) จะบอกสาเหตุ เช่น `credit balance is too low`
- ชุดทดสอบไม่ต่อ API จริง (ไม่เสียเงิน): `npm test` ในโฟลเดอร์ `bot`

## API สำหรับเครื่องมืออื่น (ไม่บังคับ)
ถ้าตั้ง secret `API_TOKEN` จะเปิดใช้ `POST /ask` สำหรับระบบอื่น เช่น Power Automate
```bash
npx wrangler secret put API_TOKEN
```
```bash
curl -X POST https://jmi-eservice-bot.<ชื่อบัญชี>.workers.dev/ask -H "Authorization: Bearer <API_TOKEN>" -H "Content-Type: application/json" -d "{\"question\":\"ลาป่วยต้องทำอย่างไร\"}"
```
ตอบกลับเป็น `{"answer":"..."}`

## Email-to-Ticket (เมลเข้า → เปิด Ticket ให้อัตโนมัติ)

Worker ตัวเดียวกันนี้รับเมลผ่าน **Cloudflare Email Routing** (ฟรี) แล้วเปิด Ticket ใน E-Service ให้เอง

```
ลูกค้า / Broker ──เมล──► เมลบริษัทของพนักงาน A
                              │ กฎ Outlook ของ A: "เปลี่ยนเส้นทาง (Redirect) ไปที่ ticket@<โดเมนของระบบ>"
                              ▼
               Cloudflare Email Routing ──► Worker (bot/src/emailHandler.ts)
                                               │ อ่านเมล แยกหมวดจากหัวเรื่อง หาเจ้าของเมล
                                               ▼
                      Firestore: Ticket ใหม่ (TICKET-<ปี>-00001) มอบหมายให้ A
```

**ระบบทำอะไรกับเมลแต่ละฉบับ**
- **เมลใหม่** → เปิด Ticket ตามเลขของแบบฟอร์ม Ticket Request หมวดมาจากหัวเรื่อง (เคลม / ต่ออายุ / ใบเสนอราคา / แก้ไขข้อมูล / อื่นๆ ดู `src/utils/emailTickets.ts`) และแจ้งเตือนผู้รับผิดชอบในระบบ
- **ผู้รับผิดชอบ** = พนักงานที่อยู่ในช่อง To ของเมล → ถ้าไม่มี ดูช่อง Cc → ถ้าไม่มี ใช้คนที่ Redirect มา (กรณีได้รับแบบ Bcc) → ถ้าไม่มีเลย Ticket ขึ้นว่า "ยังไม่มีผู้รับผิดชอบ" ให้ผู้ดูแลระบบกด **ส่งต่อ / Assign**
- **พนักงานกด Forward เอง** (หัวเรื่องขึ้นต้น `FW:` / `Fwd:` / `ส่งต่อ:` และผู้ส่งเป็นพนักงาน) → ระบบอ่านบรรทัด `From:` / `จาก:` ของเมลเดิมในเนื้อเมล ใช้ลูกค้าหรือ Broker เป็นผู้ยื่น และพนักงานที่กด Forward เป็นผู้รับผิดชอบ (Ticket ขึ้น "ส่งต่อโดย: …" และตัด `FW:` ออกจากหัวเรื่อง) ถ้าหาบรรทัด From ไม่เจอ ใช้พนักงานเป็นทั้งผู้ยื่นและผู้รับผิดชอบ
- **ตอบกลับในเธรดเดิม** (ดูจาก In-Reply-To / References) → ต่อท้าย Ticket เดิมที่ยังไม่ปิด ถ้า Ticket เดิมปิดแล้วจะเปิดใหม่
- **เมลเดิมซ้ำ** (ส่งซ้ำ หรือสองคน Redirect มา) → ข้าม
- **ตอบกลับอัตโนมัติ** (Out of office) → ข้าม
- **ไฟล์แนบ** → เก็บแค่ชื่อและขนาด (เหมือนช่องแนบไฟล์ในฟอร์ม) ตัวไฟล์ยังอยู่ในเมลของพนักงาน
- เมลใหญ่เกิน 20 MB หรือระบบบันทึกไม่ได้ → ตีกลับให้ผู้ส่ง (ไม่หายเงียบ)
- ผู้รับผิดชอบเห็น Ticket ใน "รอฉันอนุมัติ" กด **ส่งต่อ / Assign** ให้คนอื่น หรือกดอนุมัติเพื่อปิดงาน

### ตั้งค่า (ครั้งเดียว)
1. **โดเมนของระบบ** (ไม่ใช่โดเมนบริษัท เพราะเมลบริษัทอยู่บน Microsoft 365): ซื้อโดเมนใหม่ เช่น `jmi-eservice.com` (ซื้อใน Cloudflare ได้ที่ Domain Registration หรือที่อื่นแล้วย้าย DNS มา Cloudflare) แล้วเพิ่มเข้าบัญชี Cloudflare เดียวกับ Worker
2. **เปิด Email Routing**: Cloudflare Dashboard > เลือกโดเมน > **Email** > **Email Routing** > Get started / Onboard Domain (Cloudflare เพิ่ม MX, SPF, DKIM ให้เอง)
3. **Deploy Worker** เวอร์ชันที่มีตัวรับเมล: `cd bot` แล้ว `npx wrangler deploy`
4. **สร้างที่อยู่รับเมล**: Email Routing > **Routing rules** > Create address
   - Custom address: `ticket`
   - Action: **Send to a Worker** → เลือก `jmi-eservice-bot`
5. **ทดสอบ**: ส่งเมลจากเมลบริษัทถึง `ticket@<โดเมน>` โดยใส่ชื่อตัวเองในช่อง To ด้วย แล้วดู Ticket ใหม่ในระบบ และ log ด้วย `npx wrangler tail`
6. **ขอฝ่าย IT**: Microsoft 365 ปิดการส่งต่อเมลอัตโนมัติไปนอกบริษัทเป็นค่าเริ่มต้น (Outbound spam policy > Automatic forwarding) ขอให้อนุญาตเฉพาะโดเมนของระบบ
   - ระหว่างรอ IT ใช้งานได้เลยโดยไม่ต้องตั้งกฎ: พนักงานกด **Forward** เมลที่เป็นงานไปที่ `ticket@<โดเมน>` เอง, ใส่ `ticket@` ใน Cc ตอนตอบลูกค้า, หรือให้ Broker ส่งตรงถึง `ticket@` (การส่งเมลด้วยมือไม่ถูกบล็อก บล็อกเฉพาะการส่งต่ออัตโนมัติ)
7. **พนักงานตั้งกฎ Outlook** (ครั้งเดียว หลัง IT อนุญาต): Settings > Mail > Rules > Add new rule
   - Condition: เช่น Subject includes `เคลม`, `ต่ออายุ`, `ใบเสนอราคา` หรือ From เป็น Broker ที่ดูแล
   - Action: **Redirect to** `ticket@<โดเมน>` (ใช้ Redirect ไม่ใช่ Forward เพื่อให้ระบบเห็นผู้ส่งตัวจริง)

**ข้อควรรู้**
- Worker เขียน Ticket ด้วยบัญชีบอท (`BOT_EMAIL`) ไม่ต้องตั้ง secret เพิ่ม ใช้ Firebase project ใน `wrangler.toml` (ตอนนี้คือ UAT)
- ใครรู้ที่อยู่ `ticket@` ก็ส่งเมลเข้าได้ อย่าประกาศที่อยู่นี้ภายนอก
- ระบบยังไม่ตอบกลับผู้ส่ง (การส่งเมลหาที่อยู่ภายนอกต้องใช้ Workers Paid หรือ Microsoft 365)

## ข้อควรรู้
- **โควตา:** Cloudflare Workers ฟรีวันละ 100,000 ครั้ง ส่วน Claude คิดเงินตามการใช้จากเครดิตของบัญชีบริษัท ถ้าโดนจำกัดจำนวนครั้ง บอทจะบอกให้ลองใหม่
- **5 วินาที:** ถ้าไม่ได้ตั้ง Workflow บอทต้องตอบในเธรดภายใน 4.5 วินาที ถ้าช้ากว่านั้นจะขอให้ถามใหม่ ถ้าตั้ง Workflow ไว้ คำตอบรอได้ถึงราว 27 วินาที
- **Claude ไม่ว่าง:** ถ้า Claude ตอบ 429/5xx/529 บอทลองใหม่ให้ 1 ครั้ง ถ้ายังไม่ได้จะบอกให้ลองใหม่
- **App Check:** ตอนนี้ Firestore ยังไม่บังคับ App Check บอทจึงอ่านได้ ถ้าวันหนึ่งเปิดบังคับ App Check ของ Firestore บอทจะอ่านบทความไม่ได้
- **ไม่มีรหัสผ่านแล้ว:** ระบบเข้าด้วย OTP อย่างเดียว บอทเข้าบัญชี `BOT_EMAIL` ด้วยกุญแจ service account ถ้าสร้างกุญแจใหม่ ต้อง `wrangler secret put FIREBASE_SERVICE_ACCOUNT` ใหม่ด้วย (secret `BOT_PASSWORD` เดิมลบได้)
- กฎของบอทอยู่ที่ `BOT_INSTRUCTION` ใน `bot/src/index.ts` (เซิร์ฟเวอร์ PHP มีสำเนาที่ `server-php/lib/bot_texts.php` ต้องแก้ให้ตรงกัน)
