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
- พิมพ์เอกสารจริงผ่านหน้าพิมพ์ของเบราว์เซอร์: ใบสั่งจ่าย 80 มม. (พื้นที่พิมพ์ 72 มม.) และ A4 Landscape
- แม่แบบ 80 มม. จัดหัวเอกสารแนวนอนภายในหน้ากว้างกระดาษ: ตราครุฑมุมบนซ้าย ชื่อหน่วยงานทางขวา พร้อมพื้นที่ว่างสำหรับเซ็นจริงและเพิ่ม contrast ของภาพตราครุฑ
- เชื่อมต่อ Web Bluetooth BLE GATT โดยตรงผ่านโปรไฟล์ผู้สมัคร JP80H-UB, ส่ง ESC/POS raster 512 จุด, feed และ cutter command หลังส่งข้อมูลสำเร็จ
- หน้าทดสอบเครื่องพิมพ์ส่งหน้าทดสอบจริงผ่าน BLE ได้เมื่อเชื่อมต่อได้ และยังมี Chrome print dialog เป็นทางเลือก
- หน้าศูนย์เครื่องพิมพ์แสดงสเปก JP80 และแยกข้อจำกัด Bluetooth ไว้ชัดเจน

## Phase 2 ที่เพิ่มแล้ว

- Workflow อนุมัติ 2 ขั้น: ผู้ตรวจสอบ (reviewer) และผู้ดูแลระบบ (admin)
- ป้องกันผู้จัดทำเอกสารตรวจสอบเอกสารเดียวกันในขั้นตรวจสอบแรก
- บันทึกผลอนุมัติ/ไม่อนุมัติ ผู้ดำเนินการ เวลา และความเห็นใน audit log
- ทะเบียนเช็คสำหรับใบสั่งจ่ายแบบเช็คที่อนุมัติแล้ว พร้อมสถานะเตรียมเช็ค / ออกเช็ค / เรียกเก็บแล้ว / ยกเลิก
- จัดการผู้ใช้งาน: เพิ่มบัญชี finance / reviewer / viewer, เปลี่ยนบทบาท, เปิด/ปิดบัญชี และตั้งรหัสผ่านใหม่
- รายงานใบสั่งจ่าย กรองตามช่วงวันที่ วิธีจ่าย และสถานะอนุมัติ พร้อมส่งออก CSV
- Dashboard แสดงจำนวนเอกสารรอตรวจสอบ รออนุมัติขั้นสุดท้าย และอนุมัติแล้ว
- เพิ่ม Migration 0002_phase2_workflow_cheques.sql และนำไปใช้กับ D1 ของ TNBJO แล้ว
- เอกสาร Phase 1 ที่มีอยู่สามารถส่งเข้ากระบวนการอนุมัติใหม่ได้จากหน้ารายละเอียด โดย admin หรือ finance

## ขอบเขตที่ยังไม่ครอบคลุม

- ยังไม่มีการพิมพ์เช็คธนาคารจริงบนกระดาษเช็คเฉพาะธนาคาร, MICR หรือการเชื่อมต่อระบบธนาคาร
- ยังไม่มีการแนบใบเสร็จ/ใบแจ้งหนี้, การจับคู่ statement ธนาคาร หรือการกระทบยอดบัญชีอัตโนมัติ
- ยังไม่มีขั้นตอนขอแก้ไขและส่งเอกสารกลับมาใหม่หลังถูกปฏิเสธ (เอกสารที่ปฏิเสธต้องจัดทำรายการใหม่ตามนโยบายหน่วยงาน)
- การเชื่อม BLE ใช้โปรไฟล์ผู้สมัคร JP80H-UB; ยังไม่ยืนยันว่าโมดูล Bluetooth ของ JP80 ในภาพเป็นโปรไฟล์เดียวกัน และต้องตรวจเครื่องจริงก่อนใช้งานประจำ
- ประวัติการพิมพ์แยก browser print request และ Bluetooth data transfer; ทั้งสองสถานะไม่ใช่การยืนยันว่าเครื่องพิมพ์พิมพ์กระดาษสำเร็จ
- Deploy Worker `tnbjo` แล้วที่ `https://tnbjo.hr-phonixcenter.workers.dev` พร้อม D1/R2 bindings; ยังไม่ได้ทดสอบ HTTP rendering ผ่านอุปกรณ์ผู้ใช้หรือเครื่อง JP80 จริง การเชื่อม GATT, ภาษาไทยบนกระดาษ และ cutter ต้องผ่าน physical acceptance test

## สแต็ก

- Vite + Cloudflare Vite plugin v2 beta และ cf CLI
- Cloudflare Workers + Static Assets
- Cloudflare D1 สำหรับข้อมูลธุรกรรม
- Cloudflare R2 สำหรับไฟล์ตราสัญลักษณ์/เอกสาร
- Font Awesome 6, SweetAlert2
- TH Sarabun PSK โดยต้องวางไฟล์ฟอนต์ที่ได้รับอนุญาตไว้ที่ public/fonts/THSarabunPSK.woff2; ไฟล์ฟอนต์จริงยังไม่ได้อยู่ใน Repository จึงใช้ Sarabun จาก Google Fonts / ฟอนต์ระบบเป็น fallback จนกว่าจะได้รับไฟล์ PSK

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

เว็บไซต์มีสองวิธีที่เป็นการส่งจริง: (1) Android Chrome print dialog ไปยัง Android print service และ (2) direct Web Bluetooth BLE GATT ผ่านโปรไฟล์ผู้สมัคร JP80H-UB ซึ่งใช้ service UUID 49535343-fe7d-4ae5-8fa9-9fafd205e455 และ characteristic UUID 49535343-8841-43f4-a8d4-ecbe34729bb3 หาก JP80 เครื่องจริงมีโปรไฟล์นี้ จะส่ง ESC/POS raster 512 จุด พร้อม feed และ cutter command หลังงานพิมพ์ หากไม่พบ service/characteristic ระบบจะแจ้งข้อผิดพลาดและไม่ส่งข้อมูลพิมพ์ โปรไฟล์จาก SDK ภายนอกเป็นข้อมูลสำหรับ JP80H-UB ไม่ได้ยืนยันกับ JP80 ทุกรุ่น

Web Bluetooth บน Chrome ทำงานกับ BLE GATT; หาก JP80 ใช้ Classic Bluetooth SPP อย่างเดียว จะต้องมีบริการ/ตัวกลางอื่นหรือแนวทางที่ผู้ผลิตรองรับ ไม่สามารถถือว่า Android support = browser Web Bluetooth support ได้

กระดาษ 80 มม. เหมาะกับใบสั่งจ่ายย่อ/ใบเสร็จ ไม่สามารถพิมพ์เช็คธนาคารเต็มขนาดได้ การหมุนแนวนอนในหน้าจอไม่เพิ่มความกว้างหัวพิมพ์

## เอกสารเพิ่มเติม

- docs/ARCHITECTURE.md
- docs/PRINTER-COMPATIBILITY.md
- docs/PHASE-1.md
- docs/PHASE-2.md
- docs/DEPLOYMENT.md

## ความปลอดภัยและความถูกต้อง

- ห้าม commit secrets, credentials, passwords, bank data หรือข้อมูลส่วนบุคคลจริง
- ใช้ parameterized SQL และตรวจสิทธิ์ทุก API
- เอกสารที่ออกแล้วไม่สามารถแก้ไขหรือลบจาก UI; ยกเลิกพร้อมเหตุผลและเก็บ audit record
- issued หมายถึงออกเอกสารใน TNBJO ไม่ใช่สถานะชำระเงินจริง
- ทะเบียนเช็ค Phase 2 เป็นทะเบียนควบคุมเลขที่และสถานะเช็ค ไม่ใช่การพิมพ์เช็คธนาคารจริงหรือหลักฐานการเรียกเก็บจากธนาคาร
- การใช้ตราครุฑต้องใช้ไฟล์ที่หน่วยงานมีสิทธิ์และได้รับอนุญาต
