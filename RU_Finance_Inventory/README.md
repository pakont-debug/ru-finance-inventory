# ระบบควบคุมการเบิก-จ่ายวัสดุ งานการเงิน กองคลัง (ม.ร.)

Web App แบบ **SPA (Single Page Application)** รองรับ Mobile-First ออนไลน์ 100%  
เชื่อมต่อ **GitHub Pages** (หน้าบ้าน) + **Google Apps Script Web App API** (หลังบ้าน) + **Google Sheets** (ฐานข้อมูล 5 ชีต) + **Google Drive** (เก็บรูปภาพ + Backup รายวันอัตโนมัติ)

## โครงสร้างโปรเจกต์
```text
RU_Finance_Inventory/
├── index.html                    # หน้าเว็บ SPA (Mobile-First)
├── styles.css                    # ธีมงานการเงิน ม.ร. + @media print (ป้าย QR A4 & รายงาน A4 แนวนอน)
├── js/
│   ├── config.js                 # ตั้งค่า API_URL, GITHUB_PAGES_URL, ADMIN_PIN, รายชื่อผู้เบิก
│   ├── seed-data.js              # ข้อมูลจริงตั้งต้นครบ 82 Master_SKU / 114 Stock_Lots_FIFO (ปีงบ 2569)
│   ├── utils.js                  # บีบอัดรูป ≤1000px, Toast, Thai Date, Export .xlsx (ไม่มีรูปในตาราง)
│   ├── fifo.js                   # เครื่องมือคำนวณสต็อก FIFO และจำลองตัดข้ามล็อต
│   ├── api.js                    # REST Client เชื่อม Google Apps Script (CORS-safe) + โหมดทดลองในเครื่อง
│   ├── scanner.js                # กล้องสแกน QR / บาร์โค้ดกล่อง (html5-qrcode)
│   └── app.js                    # ตัวควบคุมทุกหน้า (ผู้เบิก + Admin 7 แท็บ)
├── backend/
│   └── Code.gs                   # Google Apps Script API (doGet, doPost, FIFO, Soft Rollback, dailyBackup)
├── .github/workflows/deploy.yml  # Auto Deploy ขึ้น GitHub Pages
└── docs/SETUP_GUIDE.md           # คู่มือการติดตั้งและเชื่อมต่อออนไลน์ทีละขั้นตอน
```

## ความสามารถหลัก
- **ฝั่งผู้เบิก (3 ปุ่มใหญ่ใช้งานง่าย):**
  1. **สแกน QR / บาร์โค้ดกล่อง** — รองรับทั้ง `?sku=OFF-001` จากป้าย QR หน้าตู้ และกล้องสแกนในเว็บ (`html5-qrcode`)
  2. **เลือกจากรูป (Gallery View)** — การ์ด 2 คอลัมน์บนมือถือ, ไม่มีราคาล็อตให้สับสน, ป้ายสี (เขียว/เหลือง/แดง), ค้นหา + กรอง 4 หมวดหมู่
  3. **กรอกมือ (สำรองสุดท้าย)** — ติดแท็ก `Method = "Manual"` สถานะ `รออนุมัติ`
- **ยืนยันการเบิก 1 หน้าจอจบ:** ปุ่ม `+` / `-` ใหญ่, Dropdown ชื่อผู้เบิก, ส่งเข้า `Issue_Log` Real-time
- **โหมด Admin (PIN เริ่มต้น `1234`):**
  - ภาพรวม KPI และสรุป 4 หมวดหมู่
  - อนุมัติจ่ายพร้อม **FIFO Preview** (ตัดล็อตเก่าก่อน แตกแถวข้ามล็อตอัตโนมัติ) + **Soft Rollback (`ยกเลิก`)** ไม่ลบแถว
  - จัดการรูปภาพ: แยก `ยังไม่มีรูป`, `WEB` (15), `ADMIN_CAM` (67), ถ่ายสดบีบอัดกว้าง ≤ 1000px ส่งเข้า Google Drive
  - บันทึกรับเข้า PO สร้างล็อต FIFO ใหม่
  - สร้างและพิมพ์ **ป้าย QR Code พร้อมรูป** (A4 Portrait)
  - Export **`.xlsx`** และพิมพ์รายงานราชการ **(1.1) แบบทะเบียนวัสดุ** (A4 แนวนอน ไม่มีรูปภาพปน + ช่องลงนาม 3 ตำแหน่ง)
  - **Audit Log** บันทึกทุกการแก้ไข
- **Backup อัตโนมัติ:** ฟังก์ชัน `dailyBackup()` สำรอง Google Sheets ลงโฟลเดอร์ `Backup_Daily` ทุกวันเวลา 17:30 น. (เก็บย้อนหลัง 30 วัน)

## เริ่มต้นใช้งาน
- **ทดลองทันทีในเครื่อง:** เปิดไฟล์ `index.html` หรือรันผ่าน Local Server (ระบบทำงานโหมดทดลองด้วยข้อมูลจริง 82 SKU / 114 ล็อต)
- **ขึ้นออนไลน์ 100%:** อ่านคู่มือทีละขั้นตอนที่ [`docs/SETUP_GUIDE.md`](docs/SETUP_GUIDE.md)
