# ย้ายข้อมูล DeskOS จาก Firebase มาไว้บนเซิร์ฟเวอร์บริษัท (192.168.30.41)

ขั้นตอนวันย้ายจริง ทำตามลำดับ ทุกคำสั่งรันบนเครื่อง .41 ในโฟลเดอร์ `/root/deskos` เว้นแต่จะบอกไว้

ก่อนเริ่ม
- ตกลงเวลากับผู้ใช้ (ช่วงที่ไม่มีคนส่งคำร้อง) แจ้งพนักงานว่า "งดใช้ DeskOS ช่วง ... น."
- จดแท็กอิมเมจที่ใช้อยู่ตอนนี้ไว้ (ใช้ตอนถอยกลับ): `docker inspect deskos-app --format '{{.Config.Image}}'`
- สำรอง `.env.prod` ไว้: `cp .env.prod .env.prod.before-cutover`

## (a) สร้างอิมเมจแบบใช้ข้อมูลบนเซิร์ฟเวอร์

บนเครื่องพัฒนา (WSL `/root/deskos-build`):

```
BACKEND=server OTP_FLOW=core bash scripts/ship-image.sh
```

## (b) ตั้งค่าเซิร์ฟเวอร์ (`.env.prod`)

```
AUTH_MODE=session
DB_DRIVER=sqlite
OTP_FLOW=core
```

ค่าที่ต้องมีอยู่แล้ว: `APP_SECRET`, `ADMIN_EMAILS`, `ALLOWED_ORIGINS` (มี `https://deskos.jaymartinsurance.co.th`), ค่า Core Email
ไฟล์ฐานข้อมูลจะอยู่ที่ `/var/lib/deskos/deskos.sqlite` ใน volume `deskos-data` (ไฟล์แนบอยู่ที่ `/var/lib/deskos/files`)

## (c) ย้ายข้อมูล

1. ส่งออกข้อมูลล่าสุดจาก Firebase (`e-service-uat-e8402`) เป็นไฟล์ JSON บนเครื่องพัฒนา แล้วคัดลอกขึ้น .41 ไปไว้ใน volume
   (`docker cp export.json deskos-app:/var/lib/deskos/import/export.json`)
2. ลองก่อน ไม่เขียนอะไร:
   `docker exec deskos-app php /var/www/app/tools/import-firestore.php /var/lib/deskos/import/export.json --dry-run`
   ตัวเลขแต่ละตารางต้องตรงกับจำนวนเอกสารใน Firebase
3. นำเข้าจริง (รันซ้ำได้ ข้อมูลจะถูกแทนที่ ไม่ซ้ำ):
   `docker exec deskos-app php /var/www/app/tools/import-firestore.php /var/lib/deskos/import/export.json`
4. ลบไฟล์ export ออกจากเซิร์ฟเวอร์หลังเช็กเสร็จ (มีอีเมลพนักงานอยู่ข้างใน)

## (d) ขึ้นอิมเมจใหม่

```
bash scripts/deploy.sh
```

แล้วยืนยันภายใน 180 วินาทีจากเครื่องพัฒนา (คำสั่ง confirm-deploy) ถ้า deploy.sh เลือกแท็กผิด ให้ขึ้นเองด้วย
`DESKOS_IMAGE_TAG=<แท็กใหม่> docker compose up -d --no-deps app`

## (e) ตรวจหลังขึ้น

- [ ] จำนวนข้อมูลตรงกับ dry-run (ดูหน้า "คำร้องทั้งหมด" และ Employee Directory)
- [ ] ล็อกอินด้วย OTP ได้ รีเฟรชแล้วยังอยู่
- [ ] ส่งคำร้องใหม่ได้ และได้เลขต่อจากเลขเดิม
- [ ] อนุมัติได้ คนถัดไปเห็นภายใน 12 วินาที
- [ ] ดาวน์โหลดไฟล์แนบเดิมได้ แนบไฟล์ใหม่ได้
- [ ] หน้าผู้ช่วย AI ตอบได้
- [ ] LeaveOS และ GWP บนเครื่องเดียวกันยังตอบ 200 (ไม่กระทบระบบอื่น)
- [ ] วันถัดไปมีไฟล์สำรอง `/var/lib/deskos/backups/deskos-YYYYMMDD.sqlite` (ทำทุกคืนช่วงตี 2)

## (f) ปิด Email-to-Ticket

ถามผู้ใช้ก่อน แล้วปิดใน Cloudflare (ตัดสินใจไว้แล้วว่าปิด)

## (g) แจ้งพนักงาน

ลิงก์ใหม่ `https://deskos.jaymartinsurance.co.th` และบอกว่าเลิกใช้ลิงก์ GitHub Pages

## (h) ถอยกลับ (ภายใน 2 วันแรกเท่านั้น)

1. `cp .env.prod.before-cutover .env.prod` (กลับเป็น `AUTH_MODE=firebase`)
2. `DESKOS_IMAGE_TAG=<แท็กที่จดไว้> docker compose up -d --no-deps app`
3. แจ้งพนักงานกลับไปใช้ลิงก์เดิม คำร้องที่ส่งหลังวันย้ายต้องส่งใหม่ (ข้อมูลไม่ไหลกลับ Firebase)

หลัง 2 วัน Firebase ไม่ใช่ทางถอยแล้ว ถ้ามีปัญหาให้แก้บนเซิร์ฟเวอร์ และใช้ไฟล์สำรองรายคืนแทน

## บันทึกการซ้อม

(เติมหลังซ้อมบน .41: วันที่ ระยะเวลาแต่ละขั้น และสิ่งที่ต้องแก้)
