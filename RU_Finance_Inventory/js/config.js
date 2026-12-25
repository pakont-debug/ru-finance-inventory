/**
 * การตั้งค่าระบบควบคุมการเบิก-จ่ายวัสดุ งานการเงิน กองคลัง (ม.ร.)
 * ================================================================
 * วิธีเชื่อมต่อออนไลน์ 100%:
 * 1. นำไฟล์ backend/Code.gs ไปวางใน Google Apps Script ของ Google Sheets
 * 2. กด Deploy -> Web app (Execute as: Me, Who has access: Anyone)
 * 3. คัดลอก URL ที่ลงท้ายด้วย /exec มาวางแทนค่าว่างใน API_URL ด้านล่าง
 * 4. ใส่ URL ของ GitHub Pages เช่น "https://username.github.io/ru-finance-inventory/"
 *    เพื่อให้ QR Code ที่พิมพ์ออกมาชี้ตรงมายังหน้าระบบนี้ (?sku=OFF-001)
 */
window.APP_CONFIG = {
  // === ข้อมูลหน่วยงาน ===
  ORG_NAME: "งานการเงิน กองคลัง",
  ORG_FULL_NAME: "งานการเงิน กองคลัง สำนักงานอธิการบดี มหาวิทยาลัยรามคำแหง",
  APP_TITLE: "ระบบเบิก-จ่ายวัสดุ",
  APP_SUBTITLE: "งานการเงิน กองคลัง (ม.ร.)",
  FISCAL_YEAR: "2569",

  // === การเชื่อมต่อ Backend (Google Apps Script Web App URL) ===
  // ปล่อยเป็น "" เพื่อใช้งานโหมดทดลอง (Local Demo) โดยใช้ข้อมูลจริง 82 SKU / 114 ล็อต ที่เก็บในเบราว์เซอร์
  // เมื่อวาง URL เช่น "https://script.google.com/macros/s/AKfycb.../exec" ระบบจะเชื่อมต่อออนไลน์ทันที
  API_URL: "https://script.google.com/macros/s/AKfycbyL6dc4pPGKTezrverrjpXSyMtmz3iiH2_ifsMNhRtqLvzD8W8YwQmM33L9PBh7Gvbk/exec",

  // === URL ของเว็บ GitHub Pages สำหรับฝังในป้าย QR Code ===
  // หากปล่อยว่าง ระบบจะใช้ URL ปัจจุบันของเบราว์เซอร์ (window.location.origin + pathname) โดยอัตโนมัติ
  GITHUB_PAGES_URL: "https://pakont-debug.github.io/ru-finance-inventory/RU_Finance_Inventory/",

  // === รหัส PIN สำหรับเข้าโหมดเจ้าหน้าที่ (Admin) ===
  // แนะนำให้เปลี่ยนเป็น PIN เฉพาะของหน่วยงานก่อนใช้งานจริง
  // หมายเหตุ: Backend (Code.gs) ก็มีการตรวจ PIN ฝั่งเซิร์ฟเวอร์ด้วย (ให้ตั้งให้ตรงกันใน ADMIN_PIN ของ Code.gs)
  ADMIN_PIN: "1234",

  // === รายชื่อผู้เบิก (Dropdown เพื่อลดปัญหาลายมือ / สะกดชื่อผิด) ===
  // สามารถเพิ่ม/ลดรายชื่อเจ้าหน้าที่ได้ตามจริง
  REQUESTERS: [
    "นางสาวสมหญิง ใจดี (งานการเงิน)",
    "นายสมชาย รักงาน (งานบัญชี)",
    "นางสาวจิราพร สุขใส (งานเบิกจ่าย)",
    "นายประเสริฐ มั่นคง (งานรับเงิน)",
    "นางสาวนภา แสงทอง (งานตรวจสอบ)",
    "นายวีระ พัฒนา (งานธุรการ)",
    "นางสาวสุดา ศรีสุข (งานเงินยืม)",
    "นายธนากร ยอดเยี่ยม (งานสารบรรณ)"
  ],

  // === 4 หมวดหมู่วัสดุหลัก ===
  CATEGORIES: [
    { id: "ประเภทวัสดุสำนักงาน", label: "สำนักงาน", short: "สำนักงาน", icon: "📎", color: "#1F3A5F" },
    { id: "ประเภทวัสดุไฟฟ้าและวิทยุ", label: "ไฟฟ้าและวิทยุ", short: "ไฟฟ้า/วิทยุ", icon: "🔋", color: "#B45309" },
    { id: "ประเภทวัสดุงานบ้านงานครัว", label: "งานบ้านงานครัว", short: "งานบ้าน/ครัว", icon: "🧹", color: "#15803D" },
    { id: "ประเภทวัสดุคอมพิวเตอร์", label: "คอมพิวเตอร์", short: "คอมพิวเตอร์", icon: "🖨️", color: "#2A7B7C" }
  ],

  // === การบีบอัดรูปก่อนอัปโหลดขึ้น Google Drive ===
  IMAGE_MAX_WIDTH: 1000,
  IMAGE_JPEG_QUALITY: 0.78,

  // === ค่าตั้งต้นการซิงค์ ===
  REQUEST_TIMEOUT_MS: 25000,
  STORAGE_PREFIX: "ru_fin_inv_v1_"
};
