# คู่มือการติดตั้งและเชื่อมต่อออนไลน์ 100%
**ระบบควบคุมการเบิก-จ่ายวัสดุ งานการเงิน กองคลัง (ม.ร.)**  
*(GitHub Pages + Google Apps Script + Google Sheets + Google Drive — ฟรี ไม่มีค่าเช่าเซิร์ฟเวอร์)*

---

## ขั้นตอนที่ 1: เตรียมฐานข้อมูล Google Sheets (จากไฟล์ Excel ที่มีอยู่)
1. เปิด **Google Drive** → สร้างโฟลเดอร์หลัก เช่น `RU_Finance_Inventory_System`
2. อัปโหลดไฟล์ Excel `(1.1) แบบทะเบียนวัสดุ` ที่มีชีต:
   - `Master_SKU` (82 รายการ)
   - `Stock_Lots_FIFO` (114 ล็อต)
   - `Issue_Log`
   - `Receive_Log`
   - *(ชีต `Audit_Log` สคริปต์จะสร้างให้อัตโนมัติในขั้นตอนที่ 3)*
3. กดเปิดไฟล์นั้นด้วย **Google Sheets** แล้วเลือก **ไฟล์ (File) → บันทึกเป็น Google ชีต (Save as Google Sheets)**
4. คัดลอก **Spreadsheet ID** จากแถบ URL ของเบราว์เซอร์:
   ```text
   https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/edit
                                            └───────── SPREADSHEET_ID ─────────┘
   ```

> **ข้อควรตรวจสอบสูตรใน Google Sheets (สำคัญ!):**  
> ในชีต `Dashboard_Summary` ต้นฉบับ ช่วงสูตร `COUNTA(A5:A300)` และ `SUM(M5:M300)` เผลอนับแถว **รวมทั้งหมด (แถว 119)** เข้าไปด้วย ทำให้ยอดล็อตแสดงเป็น `115` (ที่ถูกคือ `114`) และมูลค่าแสดงเบิ้ล 2 เท่าเป็น `112,480.86` (ที่ถูกคือ **`56,240.43` บาท**)  
> แนะนำให้แก้ช่วงใน `Dashboard_Summary` เป็นแถว `5:118` (หรือช่วงที่ไม่รวมแถว "รวมทั้งหมด") ส่วนหน้าเว็บ SPA คำนวณสดจากล็อตจริง 114 แถว จึงแสดงยอดถูกต้อง **1,096 หน่วย / 56,240.43 บาท** อยู่แล้ว

---

## ขั้นตอนที่ 2: สร้างโฟลเดอร์ Google Drive 2 โฟลเดอร์
ภายในโฟลเดอร์ `RU_Finance_Inventory_System` ให้สร้างโฟลเดอร์ย่อย 2 โฟลเดอร์:
1. **`Inventory_Images`** — สำหรับเก็บรูปถ่ายวัสดุ (Admin ถ่าย/อัปโหลดผ่านเว็บ)
2. **`Backup_Daily`** — สำหรับเก็บไฟล์ Backup Google Sheets อัตโนมัติทุกวันเวลา 17:30 น. (เก็บย้อนหลัง 30 วัน)

คัดลอก **Folder ID** ของทั้ง 2 โฟลเดอร์จาก URL:
```text
https://drive.google.com/drive/folders/1XxYyZzAaBbCcDdEeFfGgHhIiJjKk
                                       └───────── FOLDER_ID ─────────┘
```

---

## ขั้นตอนที่ 3: วางโค้ด Backend (`backend/Code.gs`) ใน Google Apps Script
1. ในไฟล์ Google Sheets กดเมนู **ส่วนขยาย (Extensions) → Apps Script**
2. ลบโค้ดเดิมใน `Code.gs` ออกทั้งหมด แล้วคัดลอกเนื้อหาทั้งหมดจากไฟล์ [`backend/Code.gs`](../backend/Code.gs) มาวาง
3. แก้ไขค่าในส่วน `const CONFIG = { ... }` ด้านบนสุด:
   - `SPREADSHEET_ID`: ใส่รหัสชีต (หรือปล่อย `""` ได้เพราะเปิด Apps Script จากชีตนี้โดยตรง)
   - `IMAGES_FOLDER_ID`: ใส่ Folder ID ของโฟลเดอร์ `Inventory_Images`
   - `BACKUP_FOLDER_ID`: ใส่ Folder ID ของโฟลเดอร์ `Backup_Daily`
   - `ADMIN_PIN`: ตั้งรหัส PIN เจ้าหน้าที่ (ต้องตรงกับ `js/config.js` เช่น `"1234"` หรือเปลี่ยนเป็นรหัส 4–6 หลักของหน่วยงาน)
   - `GITHUB_PAGES_URL`: ใส่ลิงก์เว็บ GitHub Pages (จากขั้นตอนที่ 5)
4. กด **บันทึก (Save)** (`Ctrl + S`)
5. เลือกฟังก์ชัน **`setupSheets`** จากเมนูด้านบน แล้วกด **เรียกใช้ (Run)** 1 ครั้ง (กดยินยอมสิทธิ์ Google Account) → ชีต `Audit_Log` จะถูกสร้างขึ้นอัตโนมัติ
6. เลือกฟังก์ชัน **`installDailyBackupTrigger`** แล้วกด **เรียกใช้ (Run)** 1 ครั้ง → ตั้งเวลา Backup อัตโนมัติทุกวันเวลา ~17:30 น. (ตรวจได้จากเมนู **ทริกเกอร์ / Triggers** รูปนาฬิกาด้านซ้าย)

---

## ขั้นตอนที่ 4: Deploy Google Apps Script เป็น Web App API
1. กดปุ่มสีน้ำเงิน **ทำให้ใช้งานได้ (Deploy) → การทำให้ใช้งานได้ใหม่ (New deployment)**
2. กดไอคอนรูปเฟือง เลือกประเภท **เว็บแอป (Web app)**
3. ตั้งค่าดังนี้:
   - **ดำเนินการในฐานะ (Execute as):** `ฉัน (Me)`
   - **ผู้ที่มีสิทธิ์เข้าถึง (Who has access):** `ทุกคน (Anyone)` *(จำเป็นเพื่อให้หน้าเว็บ GitHub Pages เรียก API และให้มือถือผู้เบิกสแกนโดยไม่ต้องล็อกอิน Google)*
4. กด **ทำให้ใช้งานได้ (Deploy)**
5. คัดลอก **URL เว็บแอป** ที่ลงท้ายด้วย `/exec` เช่น:
   ```text
   https://script.google.com/macros/s/AKfycbxxxxxxxxxxxxxxxxxxx/exec
   ```

---

## ขั้นตอนที่ 5: เชื่อมต่อหน้าเว็บ (Frontend) และ Deploy ขึ้น GitHub Pages
1. เปิดไฟล์ [`js/config.js`](../js/config.js) แล้วแก้ไขค่า 3 จุด:
   ```js
   API_URL: "https://script.google.com/macros/s/AKfycb.../exec",
   GITHUB_PAGES_URL: "https://USERNAME.github.io/ru-finance-inventory/",
   ADMIN_PIN: "1234", // ตั้งให้ตรงกับ Code.gs
   ```
   *(สามารถปรับรายชื่อผู้เบิกใน `REQUESTERS` ให้ตรงกับเจ้าหน้าที่จริงได้ด้วย)*
2. สร้าง Repository ใหม่บน **GitHub** (ตั้งเป็น Public หรือใช้ GitHub Pro) แล้วอัปโหลดไฟล์ทั้งหมดในโฟลเดอร์ `RU_Finance_Inventory` ขึ้นไป (Branch `main`)
3. ไปที่ **Settings → Pages** ของ Repository:
   - Source: เลือก **Deploy from a branch** → Branch `main` / `/ (root)` *(หรือเลือก **GitHub Actions** เพื่อใช้ไฟล์ `.github/workflows/deploy.yml`)*
4. รอประมาณ 1–2 นาที จะได้ลิงก์ออนไลน์เช่น `https://USERNAME.github.io/ru-finance-inventory/`
5. เปิดลิงก์บนมือถือ → ป้ายมุมขวาบนจะขึ้นสีเขียว **`ออนไลน์`** พร้อมใช้งานจริง 100%!

---

## ขั้นตอนที่ 6: การทดสอบและใช้งานจริงหน้าตู้
- **ทดสอบ URL Parameter จากป้าย QR:** เปิด `https://USERNAME.github.io/ru-finance-inventory/?sku=OFF-001` → หน้าต่างยืนยันการเบิก **ปากกาน้ำเงิน** จะเด้งขึ้นทันที!
- **พิมพ์ป้าย QR ติดหน้าตู้:** เข้าโหมดเจ้าหน้าที่ → แท็บ **🖨️ ป้าย QR** → เลือกหมวดหรือทั้งหมด 82 รายการ → กด **สั่งพิมพ์ป้าย A4** (แนะนำกระดาษสติกเกอร์ A4)
- **ถ่ายรูปของจริง (67 รายการ `ADMIN_CAM`):** เข้าโหมดเจ้าหน้าที่ → แท็บ **📷 จัดการรูป** → กรอง **`ADMIN_CAM`** หรือ **`ยังไม่มีรูป`** → กด **ถ่าย/แอดรูป** ระบบจะบีบอัดรูป (กว้าง ≤ 1000px) อัปโหลดขึ้น Drive และผูกใน `Master_SKU` ให้อัตโนมัติ
- **รายงานเสนอผู้อำนวยการ:** เข้าโหมดเจ้าหน้าที่ → แท็บ **📑 รายงาน/Excel** → กด **Export Excel (.xlsx)** หรือ **พิมพ์ A4 แนวนอน** (ตารางสะอาด ไม่มีรูปภาพปน พร้อมช่องลงนามครบ 3 ตำแหน่ง)

---

## หมายเหตุเมื่อมีการแก้ไข `Code.gs` ในอนาคต
หากแก้ไขโค้ดใน `backend/Code.gs` ภายหลัง อย่าลืมกด:  
**Deploy → Manage deployments → กดไอคอนดินสอ (Edit) → Version: New version → Deploy**  
URL `/exec` เดิมจะอัปเดตโค้ดใหม่โดยไม่ต้องแก้ใน `js/config.js` ซ้ำ
