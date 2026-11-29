# TNBJO — ระบบบริหารการจ่ายเงินและเอกสารการเงิน

เว็บแอปภาษาไทยสำหรับ Android และคอมพิวเตอร์ ไม่ใช่ native Android application

## Phase 1 ที่มีใน Repository

- Dashboard ที่อ่านยอดจริงจาก Cloudflare D1 (ไม่มี seed records)
- บัญชีผู้ดูแลระบบคนแรก สร้างครั้งเดียวด้วย SETUP_SECRET
- Login/logout และ session cookie แบบ HttpOnly, Secure, SameSite=Strict
- สร้างใบสั่งจ่ายด้วยเลขที่เอกสารจาก sequence ใน D1 (เลขไม่ถูกนำกลับมาใช้)
- ทะเบียนใบสั่งจ่าย ค้นหาจากเลขที่ ชื่อผู้รับเงิน และวัตถุประสงค์
- รายละเอียดเอกสารและการยกเลิกโดยผู้ดูแลพร้อมเหตุผลและ audit log
- ตั้งค่าหน่วยงานและผู้มีอำนาจลงนาม
- อัปโหลดไฟล์ตราครุฑ PNG ไปยัง R2 แบบ private และเปิดใช้ในเอกสารหลังอัปโหลด
- พิมพ์เอกสารจริงผ่านหน้าพิมพ์ของเบราว์เซอร์: ใบสั่งจ่าย 80 มม. (พื้นที่พิมพ์ 72 มม.) และ A4
- หน้าทดสอบเครื่องพิมพ์เรียก print dialog จริง ไม่มีข้อมูลธุรกรรมตัวอย่าง
- หน้าศูนย์เครื่องพิมพ์แสดงสเปก JP80 และแยกข้อจำกัด Bluetooth ไว้ชัดเจน

## สิ่งที่ยังไม่ใช่ Phase 1

- ยังไม่มีทะเบียนเช็คเต็มรูปแบบ เลขที่เช็คหรือการพิมพ์เช็คธนาคารจริง
- ยังไม่มีอนุมัติหลายระดับ การจัดการผู้ใช้หลายคน รายงานส่งออก หรือการแนบใบเสร็จ/ใบแจ้งหนี้
- ยังไม่เปิดใช้งานการส่ง ESC/POS bytes ผ่าน Bluetooth ตรงจากเว็บไซต์ และยังไม่สั่ง cutter command โดยตรง
- การบันทึก print request เป็น audit การเรียกหน้าพิมพ์ ไม่ใช่การยืนยันว่าเครื่องพิมพ์พิมพ์กระดาษสำเร็จ
- ยังไม่ได้ deploy หรือทดสอบกับบัญชี Cloudflare และเครื่อง JP80 จริง

## สแต็ก

- Vite + Cloudflare Vite plugin v2 beta และ cf CLI
- Cloudflare Workers + Static Assets
- Cloudflare D1 สำหรับข้อมูลธุรกรรม
- Cloudflare R2 สำหรับไฟล์ตราสัญลักษณ์/เอกสาร
- Font Awesome 6, SweetAlert2
- TH Sarabun PSK โดยต้องวางไฟล์ฟอนต์ที่ได้รับอนุญาตไว้ที่ public/fonts/THSarabunPSK.woff2; หากไม่มีไฟล์จะ fallback ไปยัง Sarabun จาก Google Fonts / ฟอนต์ระบบ

## เริ่มพัฒนาในเครื่อง

ต้องใช้ Node.js 22.18 หรือใหม่กว่า และ npm

1. Clone repository และติดตั้ง dependencies:
   npm install
2. คัดลอก .dev.vars.example เป็น .dev.vars แล้วเปลี่ยน SETUP_SECRET เป็นค่าสุ่มยาวที่เก็บเป็นความลับ
3. รัน migration กับ local D1:
   cf d1 migrations apply <LOCAL_DATABASE_ID> --dir migrations --local
   Local database ID ต้องมาจาก D1 binding/config ที่ cf สร้างสำหรับ local development; ห้ามนำ production data มาใช้กับ local
4. รัน:
   npm run dev

## Deploy ไป Cloudflare

1. ติดตั้ง Node.js 22.18+ และ cf CLI แล้วเข้าสู่ระบบด้วย cf auth login
2. ติดตั้ง dependencies และ build:
   npm install
   npm run build
3. สร้าง bucket ชื่อ tnbjo-documents ใน Cloudflare R2 ก่อน deploy (R2 binding ต้องชี้ไป bucket ที่มีอยู่แล้ว)
4. สร้าง/ผูก D1 database ชื่อ tnbjo-db ตาม config แล้วนำ Database ID มาใช้กับคำสั่ง migrations
5. ตั้ง Worker secret ชื่อ SETUP_SECRET ใน Cloudflare; ห้ามใช้ค่าตัวอย่างใน .dev.vars.example
6. Deploy ด้วย npm run deploy
7. Apply migration กับ D1 database ID จริง:
   cf d1 migrations apply <DATABASE_ID> --dir migrations
8. เปิด URL ของ Worker ผ่าน HTTPS แล้วใช้หน้าเริ่มต้นสร้างผู้ดูแลระบบบัญชีแรก

คำสั่ง cf ใช้ resource IDs กับคำสั่งจัดการ D1/migrations ตามคู่มือ Cloudflare; ตรวจรายละเอียดคำสั่งใน CLI รุ่นที่ติดตั้งก่อนรันจริง

## การพิมพ์ JP80

สเปกจากภาพสินค้า: JP80, ESC/POS, Bluetooth/USB, กระดาษม้วน 79.5±0.5 มม., print width 72 มม., 512 dots/line, 160 มม./วินาที, auto cutter ตามที่ผู้ขายระบุ

เว็บไซต์ Phase 1 ใช้ print dialog จริงของ Android Chrome/ระบบพิมพ์ Android ไม่ได้สร้างภาพสถานะการพิมพ์ปลอม อย่างไรก็ตามข้อมูลสินค้าไม่ได้ระบุ Bluetooth profile ว่าเป็น BLE GATT หรือ Classic SPP และไม่มี Service/Characteristic UUID จึงยังยืนยัน direct browser Bluetooth printing หรือสั่งตัดกระดาษจากเว็บไม่ได้

Web Bluetooth บน Chrome ทำงานกับ BLE GATT; หาก JP80 ใช้ Classic Bluetooth SPP อย่างเดียว จะต้องมีบริการ/ตัวกลางอื่นหรือแนวทางที่ผู้ผลิตรองรับ ไม่สามารถถือว่า Android support = browser Web Bluetooth support ได้

กระดาษ 80 มม. เหมาะกับใบสั่งจ่ายย่อ/ใบเสร็จ ไม่สามารถพิมพ์เช็คธนาคารเต็มขนาดได้ การหมุนแนวนอนในหน้าจอไม่เพิ่มความกว้างหัวพิมพ์

## เอกสารเพิ่มเติม

- docs/ARCHITECTURE.md
- docs/PRINTER-COMPATIBILITY.md
- docs/PHASE-1.md
- docs/DEPLOYMENT.md

## ความปลอดภัยและความถูกต้อง

- ห้าม commit secrets, credentials, passwords, bank data หรือข้อมูลส่วนบุคคลจริง
- ใช้ parameterized SQL และตรวจสิทธิ์ทุก API
- เอกสารที่ออกแล้วไม่สามารถแก้ไขหรือลบจาก UI; ยกเลิกพร้อมเหตุผลและเก็บ audit record
- issued หมายถึงออกเอกสารใน TNBJO ไม่ใช่สถานะชำระเงินจริง
- เช็คที่เลือกเป็นวิธีชำระเงินใน Phase 1 เป็นเพียงข้อมูลบนใบสั่งจ่าย ไม่ใช่เช็คธนาคารจริง
- การใช้ตราครุฑต้องใช้ไฟล์ที่หน่วยงานมีสิทธิ์และได้รับอนุญาต
