# ย้ายข้อมูล DeskOS จาก Firebase มาไว้บนเซิร์ฟเวอร์บริษัท (192.168.30.41)

ทำตามลำดับ คำสั่งรันบน .41 ในโฟลเดอร์ `/root/deskos` เว้นแต่จะบอกไว้
ตัวนำเข้าข้อมูลมีเฉพาะในเวอร์ชันใหม่ จึงต้องส่งเวอร์ชันใหม่ขึ้นเครื่องก่อน แล้วใช้มันนำเข้าข้อมูลขณะที่เว็บเดิมยังเปิดอยู่

ก่อนเริ่ม
- ตกลงเวลากับผู้ใช้ และแจ้งพนักงานว่า "งดใช้ DeskOS ช่วง ... น." (คำร้องที่ส่งหลังดึงข้อมูลจะไม่ถูกย้าย)
- จดแท็กที่ใช้อยู่ไว้ถอยกลับ: `docker inspect deskos-app --format '{{.Config.Image}}'`
- สำรองค่าตั้ง: `cp -p .env.prod .env.prod.before-cutover`

## (a) สร้างเวอร์ชันใหม่แล้วส่งขึ้น .41 (ยังไม่เปิดใช้)

บนเครื่องพัฒนา (WSL `/root/deskos-build`) โค้ดต้อง merge และ push แล้ว:

```
BACKEND=server OTP_FLOW=core bash scripts/ship-image.sh
```

## (b) นำข้อมูลเข้า (เว็บเดิมยังเปิดอยู่)

เปิดเวอร์ชันใหม่แบบชั่วคราวเพื่อใช้เครื่องมือ โดยใช้ที่เก็บข้อมูลจริง `deskos_deskos-data`:

```
NEW=deskos:<แท็กใหม่>
run() { docker run --rm --env-file .env.prod -e DB_DRIVER=sqlite -v deskos_deskos-data:/var/lib/deskos \
  -v "$PWD/secrets/firebase-service-account.json:/run/secrets/firebase-service-account.json:ro" "$NEW" php /var/www/app/tools/"$@"; }
run export-firestore.php /var/lib/deskos/export.json
run import-firestore.php /var/lib/deskos/export.json --dry-run
run import-firestore.php /var/lib/deskos/export.json
```

- บรรทัด `project` ต้องเป็น `e-service-uat-e8402`
- จำนวนตอน export กับตอน import ต้องตรงกัน (ไฟล์แนบ 1 ไฟล์อาจเก็บเป็นหลายชิ้นใน requestFiles / kbFiles ตัวเลข files จึงอาจน้อยกว่า)
- นำเข้าซ้ำได้ แต่ **ห้ามนำเข้าซ้ำหลังเปิดใช้จริงแล้ว** เพราะจะทับสิ่งที่พนักงานแก้ไป

## (c) เปลี่ยนค่าตั้ง (`.env.prod`)

```
AUTH_MODE=session
DB_DRIVER=sqlite
OTP_FLOW=core
```

ต้องมีค่าอยู่แล้ว: `APP_SECRET`, `ADMIN_EMAILS`, `ALLOWED_ORIGINS` (มี `https://deskos.jaymartinsurance.co.th`) และค่า Core Email

## (d) เปิดใช้เวอร์ชันใหม่

```
bash scripts/deploy.sh
```

ยืนยันภายใน 180 วินาทีจากเครื่องที่ต่อ Wi-Fi บริษัท (`confirm-deploy.sh`)
ถ้าไม่ได้ยืนยัน ระบบจะกลับไปเวอร์ชันเดิมเอง แต่ **ค่าตั้งไม่กลับเอง** ต้องทำข้อ (h) ให้ครบด้วย

## (e) ตรวจหลังเปิดใช้

- [ ] จำนวนคำร้องและพนักงานตรงกับตอนนำเข้า
- [ ] ล็อกอินด้วย OTP ได้ รีเฟรชแล้วยังอยู่
- [ ] ส่งคำร้องใหม่ได้ และได้เลขต่อจากเลขเดิม
- [ ] อนุมัติได้ คนถัดไปเห็นภายใน 12 วินาที
- [ ] ดาวน์โหลดไฟล์แนบเดิมได้ แนบไฟล์ใหม่ได้ (ลองไฟล์เกือบ 5 MB)
- [ ] หน้าผู้ช่วย AI ตอบได้
- [ ] LeaveOS และ Daily Dashboard ยังเปิดได้
- [ ] สั่งสำรองข้อมูลได้: `docker exec deskos-app php /var/www/app/tools/backup.php` (ปกติทำเองทุกคืนช่วงตี 2)
- [ ] ลบไฟล์ export: `docker exec deskos-app rm /var/lib/deskos/export.json` (มีข้อมูลพนักงาน)

## (f) ปิด Email-to-Ticket

ถามผู้ใช้ก่อน แล้วปิดใน Cloudflare (ตัดสินใจไว้แล้วว่าปิด)

## (g) แจ้งพนักงาน

ลิงก์ใหม่ `https://deskos.jaymartinsurance.co.th` และเลิกใช้ลิงก์ GitHub Pages

## (h) ถอยกลับ (ภายใน 2 วันแรกเท่านั้น)

```
cp -p .env.prod.before-cutover .env.prod
DESKOS_IMAGE_TAG=<แท็กเดิม> docker compose up -d --no-deps app
```

แจ้งพนักงานกลับไปใช้ลิงก์เดิม คำร้องที่ส่งหลังวันย้ายต้องส่งใหม่ (ข้อมูลไม่ไหลกลับ Firebase)
หลัง 2 วันให้แก้บนเซิร์ฟเวอร์ และใช้ไฟล์สำรองรายคืนแทน

## บันทึกการซ้อม

ซ้อมในคอนเทนเนอร์แยก `deskos-rehearsal` ที่มีที่เก็บข้อมูลของตัวเอง เว็บจริงจึงไม่ถูกสลับ
(เติมหลังซ้อม: วันที่ เวลาแต่ละขั้น และสิ่งที่ต้องแก้)
