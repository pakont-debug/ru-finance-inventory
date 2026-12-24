/**
 * ============================================================================
 * ระบบควบคุมการเบิก-จ่ายวัสดุ งานการเงิน กองคลัง (ม.ร.)
 * Backend REST API สำหรับ Google Apps Script (Google Sheets + Google Drive)
 * ============================================================================
 * วิธีตั้งค่า:
 * 1. นำโค้ดนี้ไปวางใน Extensions > Apps Script ของ Google Sheets
 * 2. กรอกค่า CONFIG ด้านล่างให้ครบ (หรือปล่อย SPREADSHEET_ID ว่างไว้หากสคริปต์ผูกอยู่กับชีตนั้นโดยตรง)
 * 3. รันฟังก์ชัน setupSheets() 1 ครั้ง เพื่อเตรียมชีต Audit_Log และตรวจหัวตารางทั้ง 5 ชีต
 * 4. รันฟังก์ชัน installDailyBackupTrigger() 1 ครั้ง เพื่อตั้ง Backup อัตโนมัติทุกวันเวลา 17:30 น.
 * 5. กด Deploy > New deployment > Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 6. คัดลอก URL ที่ลงท้ายด้วย /exec ไปวางในไฟล์ js/config.js (ช่อง API_URL)
 */

const CONFIG = {
  // รหัส Google Sheets (จาก URL ระหว่าง /d/ และ /edit)
  // หากเปิด Apps Script จากเมนู Extensions ในชีตนั้นโดยตรง สามารถปล่อย "" ได้
  SPREADSHEET_ID: "",

  // รหัสโฟลเดอร์ Google Drive สำหรับเก็บรูปภาพวัสดุ (เช่น Inventory_Images)
  IMAGES_FOLDER_ID: "YOUR_IMAGES_FOLDER_ID",

  // รหัสโฟลเดอร์ Google Drive สำหรับเก็บไฟล์ Backup รายวัน (ชื่อ Backup_Daily)
  BACKUP_FOLDER_ID: "YOUR_BACKUP_FOLDER_ID",

  // รหัส PIN เจ้าหน้าที่ (ต้องตรงกับ js/config.js)
  ADMIN_PIN: "1234",

  // URL หน้าเว็บ GitHub Pages สำหรับสร้างลิงก์ QR Code
  GITHUB_PAGES_URL: "https://pakont-debug.github.io/ru-finance-inventory/RU_Finance_Inventory/",

  // จำนวนวันที่เก็บไฟล์ Backup ย้อนหลัง
  BACKUP_RETENTION_DAYS: 30,

  // แถวหัวตารางตามไฟล์ Excel ต้นฉบับ (แถว 4 = Header, ข้อมูลเริ่มแถว 5)
  HEADER_ROW: 4,
  DATA_START_ROW: 5,

  // ชื่อชีตทั้ง 5 ชีตตาม Schema
  SHEETS: {
    MASTER: "Master_SKU",
    LOTS: "Stock_Lots_FIFO",
    ISSUE: "Issue_Log",
    RECEIVE: "Receive_Log",
    AUDIT: "Audit_Log"
  },

  // ปีงบประมาณสำหรับสร้างรหัส ISS-69-XXX / LOT-69-XXX
  PREFIX_YEAR: "69",
  TIMEZONE: "Asia/Bangkok"
};

/**
 * ============================================================================
 * HTTP Entry Points (REST API รองรับ CORS/JSON)
 * ============================================================================
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = String(params.action || "getAll").trim();

    if (action === "ping") {
      return jsonResponse({
        ok: true,
        message: "RU Finance Inventory API พร้อมใช้งาน",
        timestamp: nowString()
      });
    }

    if (action === "sku") {
      const code = String(params.sku || "").trim();
      const all = loadAllData();
      const found = all.skus.find(function (s) {
        return s.SKU === code || (s.Barcode_Box && s.Barcode_Box === code);
      });
      if (!found) return jsonResponse({ ok: false, error: "ไม่พบวัสดุรหัส: " + code });
      return jsonResponse({ ok: true, data: found });
    }

    // ค่าเริ่มต้น: getAll
    return jsonResponse({ ok: true, data: loadAllData(), timestamp: nowString() });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  }
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw) {
      return jsonResponse({ ok: false, error: "ไม่มีข้อมูลคำขอ (empty body)" });
    }
    const body = JSON.parse(raw);
    const action = String(body.action || "").trim();
    const payload = body.payload || {};
    const pin = String(body.pin || "");

    switch (action) {
      case "verifyPin":
        assertAdminPin(pin);
        return jsonResponse({ ok: true, message: "ยืนยัน PIN สำเร็จ" });

      case "submitIssue":
        return jsonResponse(handleSubmitIssue(payload));

      case "approveIssue":
        assertAdminPin(pin);
        return jsonResponse(handleApproveIssue(payload));

      case "rollbackIssue":
        assertAdminPin(pin);
        return jsonResponse(handleRollbackIssue(payload));

      case "receiveStock":
        assertAdminPin(pin);
        return jsonResponse(handleReceiveStock(payload));

      case "uploadImage":
        assertAdminPin(pin);
        return jsonResponse(handleUploadImage(payload));

      case "updateSkuMeta":
        assertAdminPin(pin);
        return jsonResponse(handleUpdateSkuMeta(payload));

      default:
        return jsonResponse({ ok: false, error: "ไม่รู้จัก action: " + action });
    }
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  }
}

/**
 * ============================================================================
 * Core Handlers
 * ============================================================================
 */
function handleSubmitIssue(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet();
    const issueSheet = ensureSheet(ss, CONFIG.SHEETS.ISSUE);
    const itemName = String(payload.itemName || "").trim();
    const requester = String(payload.requesterName || payload.requester || "").trim();
    const qty = Number(payload.qty) || 0;
    const method = String(payload.method || "Gallery").trim();
    const sku = String(payload.sku || "MANUAL").trim();
    const note = String(payload.note || "").trim();

    if (!itemName) throw new Error("กรุณาระบุชื่อรายการวัสดุ");
    if (!requester) throw new Error("กรุณาเลือกชื่อผู้เบิก");
    if (qty <= 0) throw new Error("จำนวนที่เบิกต้องมากกว่า 0");

    const issueId = nextIssueId(issueSheet);
    const ts = nowString();

    // หา Lot แรกที่มีคงเหลือเพื่อแสดงเบื้องต้น (ยังไม่ตัดจริงจนกว่า Admin จะกดจ่ายแล้ว)
    let lotHint = method === "Manual" ? "MANUAL" : "รอตัด FIFO";
    if (sku && sku !== "MANUAL") {
      const lots = readLotsFromSheet(ss);
      const avail = lots.find(function (l) {
        return l.SKU === sku && Number(l.Balance_Qty) > 0;
      });
      if (avail) lotHint = avail.Lot_ID;
    }

    const rowData = [
      ts,
      issueId,
      lotHint,
      sku,
      itemName,
      qty,
      requester,
      "รออนุมัติ",
      method,
      note
    ];

    const targetRow = getNextDataRow(issueSheet, 2); // อิงคอลัมน์ Issue_ID
    issueSheet.getRange(targetRow, 1, 1, rowData.length).setValues([rowData]);
    SpreadsheetApp.flush();

    writeAuditLog(
      ss,
      "REQUESTER_SUBMIT (" + method + ")",
      CONFIG.SHEETS.ISSUE,
      issueId,
      "-",
      sku + " x " + qty + " (" + requester + ")"
    );

    return { ok: true, issueId: issueId, timestamp: ts };
  } finally {
    lock.releaseLock();
  }
}

/**
 * อนุมัติจ่ายพร้อมตัดสต็อกตามกฎ FIFO (First-In, First-Out)
 * - ไล่ตัดจากล็อตที่เก่าที่สุดที่ยังมี Balance_Qty > 0
 * - หากล็อตเดียวไม่พอ จะแตกแถวใน Issue_Log ข้ามไปยังล็อตถัดไปโดยใช้ Issue_ID เดิม
 */
function handleApproveIssue(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = getSpreadsheet();
    const issueSheet = ensureSheet(ss, CONFIG.SHEETS.ISSUE);
    const issueId = String(payload.issueId || "").trim();
    const adminNote = String(payload.note || "").trim();

    if (!issueId) throw new Error("ไม่ระบุรหัสใบเบิก (Issue_ID)");

    const lastRow = issueSheet.getLastRow();
    const startRow = getDataStartRow(issueSheet);
    if (lastRow < startRow) throw new Error("ยังไม่มีรายการเบิกในระบบ");

    const values = issueSheet.getRange(startRow, 1, lastRow - startRow + 1, 10).getValues();
    let rowIdx = -1;
    for (let i = 0; i < values.length; i++) {
      if (String(values[i][1]).trim() === issueId && String(values[i][7]).trim() === "รออนุมัติ") {
        rowIdx = i;
        break;
      }
    }
    if (rowIdx === -1) {
      throw new Error("ไม่พบรายการเบิกที่รออนุมัติ: " + issueId);
    }

    const origRow = values[rowIdx];
    const sheetRowNum = startRow + rowIdx;
    const sku = String(origRow[3] || "").trim();
    const qtyNeed = Number(origRow[5]) || 0;
    const origNote = String(origRow[9] || "").trim();

    if (!sku || sku === "MANUAL") {
      throw new Error("รายการกรอกมือ (Manual) ต้องผูก SKU ก่อนจึงจะตัดสต็อก FIFO ได้");
    }

    const lots = readLotsFromSheet(ss)
      .filter(function (l) {
        return l.SKU === sku && Number(l.Balance_Qty) > 0;
      })
      .sort(function (a, b) {
        return String(a.Lot_ID).localeCompare(String(b.Lot_ID), "en", { numeric: true });
      });

    let remaining = qtyNeed;
    let totalAvail = 0;
    const allocations = [];

    for (let j = 0; j < lots.length; j++) {
      const bal = Number(lots[j].Balance_Qty) || 0;
      totalAvail += bal;
      if (remaining > 0 && bal > 0) {
        const take = Math.min(remaining, bal);
        allocations.push({
          Lot_ID: lots[j].Lot_ID,
          Lot_Tag: lots[j].Lot_Tag,
          Qty: take,
          Unit_Price: Number(lots[j].Unit_Price) || 0
        });
        remaining -= take;
      }
    }

    if (remaining > 0) {
      throw new Error(
        "สต็อกคงเหลือไม่เพียงพอสำหรับ " + sku +
        " (ต้องการ " + qtyNeed + " / มีคงเหลือ " + totalAvail + ")"
      );
    }

    const oldSnapshot = JSON.stringify({
      Status: origRow[7],
      Lot_ID: origRow[2],
      Qty_Issued: qtyNeed
    });

    // แถวแรกอัปเดตทับรายการเดิม
    const first = allocations[0];
    const note0 = buildSplitNote(origNote, adminNote, allocations, 0, first);
    issueSheet.getRange(sheetRowNum, 3).setValue(first.Lot_ID);
    issueSheet.getRange(sheetRowNum, 6).setValue(first.Qty);
    issueSheet.getRange(sheetRowNum, 8).setValue("จ่ายแล้ว");
    issueSheet.getRange(sheetRowNum, 10).setValue(note0);

    // หากตัดข้ามหลายล็อต ให้แตกแถวเพิ่มต่อท้ายด้วย Issue_ID เดิม
    for (let k = 1; k < allocations.length; k++) {
      const alloc = allocations[k];
      const noteK = buildSplitNote(origNote, adminNote, allocations, k, alloc);
      const nextRow = getNextDataRow(issueSheet, 2);
      issueSheet.getRange(nextRow, 1, 1, 10).setValues([[
        origRow[0],       // Timestamp เดิม
        issueId,          // Issue_ID เดิม
        alloc.Lot_ID,     // Lot_ID ล็อตถัดไป
        sku,
        origRow[4],       // Item_Name
        alloc.Qty,
        origRow[6],       // Requester
        "จ่ายแล้ว",
        origRow[8],       // Method
        noteK
      ]]);
    }

    SpreadsheetApp.flush(); // ให้สูตร SUMIFS ใน Stock_Lots_FIFO และ Master_SKU คำนวณสดทันที

    writeAuditLog(
      ss,
      "ADMIN_APPROVE_FIFO",
      CONFIG.SHEETS.ISSUE,
      issueId,
      oldSnapshot,
      JSON.stringify({
        Status: "จ่ายแล้ว",
        Allocations: allocations.map(function (a) {
          return a.Lot_ID + ":" + a.Qty;
        })
      })
    );

    return { ok: true, issueId: issueId, allocations: allocations };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Soft Rollback: เปลี่ยนสถานะเป็น "ยกเลิก" เท่านั้น (ห้ามลบแถวทิ้ง)
 * เพื่อให้สูตร SUMIFS ไม่นำแถวที่ยกเลิกมาคิดตัดสต็อก และมีประวัติตรวจสอบย้อนหลังครบถ้วน
 */
function handleRollbackIssue(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet();
    const issueSheet = ensureSheet(ss, CONFIG.SHEETS.ISSUE);
    const issueId = String(payload.issueId || "").trim();
    const reason = String(payload.reason || "Soft Rollback โดยเจ้าหน้าที่").trim();

    if (!issueId) throw new Error("ไม่ระบุรหัสใบเบิก (Issue_ID)");

    const startRow = getDataStartRow(issueSheet);
    const lastRow = issueSheet.getLastRow();
    if (lastRow < startRow) throw new Error("ไม่มีข้อมูลรายการเบิก");

    const values = issueSheet.getRange(startRow, 1, lastRow - startRow + 1, 10).getValues();
    let changed = 0;
    const oldStates = [];

    for (let i = 0; i < values.length; i++) {
      const rowIssueId = String(values[i][1] || "").trim();
      const rowStatus = String(values[i][7] || "").trim();
      if (rowIssueId === issueId && rowStatus !== "ยกเลิก") {
        const sheetRowNum = startRow + i;
        const oldNote = String(values[i][9] || "").trim();
        oldStates.push(values[i][2] + ":" + rowStatus + "(" + values[i][5] + ")");
        issueSheet.getRange(sheetRowNum, 8).setValue("ยกเลิก");
        issueSheet.getRange(sheetRowNum, 10).setValue(
          [oldNote, "ยกเลิก: " + reason].filter(Boolean).join(" | ")
        );
        changed++;
      }
    }

    if (changed === 0) {
      throw new Error("รายการนี้ถูกยกเลิกไปแล้วหรือไม่พบข้อมูล: " + issueId);
    }

    SpreadsheetApp.flush();

    writeAuditLog(
      ss,
      "ADMIN_SOFT_ROLLBACK",
      CONFIG.SHEETS.ISSUE,
      issueId,
      oldStates.join(", "),
      "ยกเลิก (" + reason + ")"
    );

    return { ok: true, issueId: issueId, changed: changed };
  } finally {
    lock.releaseLock();
  }
}

/**
 * บันทึกรับวัสดุเข้าคลังใหม่ (สร้างล็อตใหม่ใน Stock_Lots_FIFO + บันทึก Receive_Log)
 */
function handleReceiveStock(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet();
    const recSheet = ensureSheet(ss, CONFIG.SHEETS.RECEIVE);
    const lotSheet = ensureSheet(ss, CONFIG.SHEETS.LOTS);
    const masterSkus = readMasterFromSheet(ss);

    const poNo = String(payload.poNo || "").trim();
    const dateStr = String(payload.date || Utilities.formatDate(new Date(), CONFIG.TIMEZONE, "yyyy-MM-dd")).trim();
    const sku = String(payload.sku || "").trim();
    const lotTag = String(payload.lotTag || "Q-ใหม่").trim();
    const qty = Number(payload.qty) || 0;
    const unitPrice = Number(payload.unitPrice) || 0;

    if (!poNo) throw new Error("กรุณาระบุเลขที่ PO / ใบตรวจรับ");
    if (qty <= 0) throw new Error("จำนวนที่รับเข้าต้องมากกว่า 0");

    const skuObj = masterSkus.find(function (s) {
      return s.SKU === sku;
    });
    if (!skuObj) throw new Error("ไม่พบรหัสวัสดุ SKU: " + sku);

    const lotId = nextLotId(lotSheet);
    const displayName = skuObj.Item_Name + (lotTag ? " (" + lotTag + ")" : "");

    // 1. บันทึกเข้า Receive_Log (คอลัมน์ H ใช้สูตร =F*G)
    const recRow = getNextDataRow(recSheet, 1);
    recSheet.getRange(recRow, 1, 1, 8).setValues([[
      poNo, dateStr, lotId, sku, displayName, qty, unitPrice, ""
    ]]);
    recSheet.getRange(recRow, 8).setFormula("=F" + recRow + "*G" + recRow);

    // 2. เพิ่มล็อตใหม่ใน Stock_Lots_FIFO พร้อมสูตร SUMIFS เชื่อม Issue_Log
    const lotRow = insertLotRowBeforeTotal(lotSheet);
    lotSheet.getRange(lotRow, 1, 1, 14).setValues([[
      lotId, sku, skuObj.Category, displayName, lotTag, skuObj.Unit,
      0, qty, 0, "", "", unitPrice, "", ""
    ]]);
    lotSheet.getRange(lotRow, 10).setFormula(
      '=SUMIFS(Issue_Log!$F$5:$F$5000, Issue_Log!$C$5:$C$5000, A' + lotRow + ', Issue_Log!$H$5:$H$5000, "จ่ายแล้ว")'
    );
    lotSheet.getRange(lotRow, 11).setFormula("=G" + lotRow + "+H" + lotRow + "-I" + lotRow + "-J" + lotRow);
    lotSheet.getRange(lotRow, 13).setFormula("=K" + lotRow + "*L" + lotRow);
    lotSheet.getRange(lotRow, 14).setFormula('=IF(K' + lotRow + '>0, "คงเหลือ", "หมดล็อต")');

    SpreadsheetApp.flush();

    writeAuditLog(
      ss,
      "ADMIN_RECEIVE_PO",
      CONFIG.SHEETS.RECEIVE,
      poNo + " / " + lotId,
      "-",
      sku + " +" + qty + " " + skuObj.Unit + " @" + unitPrice + " บาท"
    );

    return { ok: true, lotId: lotId };
  } finally {
    lock.releaseLock();
  }
}

/**
 * อัปโหลดรูปภาพลง Google Drive และอัปเดต Image_URL ใน Master_SKU
 */
function handleUploadImage(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (!CONFIG.IMAGES_FOLDER_ID || CONFIG.IMAGES_FOLDER_ID === "YOUR_IMAGES_FOLDER_ID") {
      throw new Error("กรุณาตั้งค่า IMAGES_FOLDER_ID ในไฟล์ Code.gs ก่อนอัปโหลดรูป");
    }

    const sku = String(payload.sku || "").trim();
    const base64 = String(payload.base64 || "").trim();
    const mimeType = String(payload.mimeType || "image/jpeg").trim();
    const fileName = String(payload.fileName || (sku + "_" + Date.now() + ".jpg")).trim();

    if (!sku || !base64) throw new Error("ข้อมูลรูปภาพหรือ SKU ไม่ครบถ้วน");

    const folder = DriveApp.getFolderById(CONFIG.IMAGES_FOLDER_ID);
    const bytes = Utilities.base64Decode(base64);
    const blob = Utilities.newBlob(bytes, mimeType, fileName);
    const file = folder.createFile(blob);

    // เปิดสิทธิ์ดูด้วยลิงก์เพื่อให้หน้าเว็บ GitHub Pages แสดงรูปได้ทันที
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    const imageUrl = "https://drive.google.com/thumbnail?id=" + file.getId() + "&sz=w800";

    const ss = getSpreadsheet();
    const masterSheet = ensureSheet(ss, CONFIG.SHEETS.MASTER);
    const startRow = getDataStartRow(masterSheet);
    const lastRow = masterSheet.getLastRow();
    const skuCol = masterSheet.getRange(startRow, 1, lastRow - startRow + 1, 1).getValues();

    let foundRow = -1;
    for (let i = 0; i < skuCol.length; i++) {
      if (String(skuCol[i][0]).trim() === sku) {
        foundRow = startRow + i;
        break;
      }
    }
    if (foundRow === -1) throw new Error("ไม่พบ SKU ใน Master_SKU: " + sku);

    const oldUrl = String(masterSheet.getRange(foundRow, 11).getValue() || "");
    masterSheet.getRange(foundRow, 11).setValue(imageUrl); // คอลัมน์ K = Image_URL
    SpreadsheetApp.flush();

    writeAuditLog(
      ss,
      "ADMIN_UPLOAD_IMAGE",
      CONFIG.SHEETS.MASTER,
      sku,
      oldUrl || "-",
      imageUrl
    );

    return { ok: true, imageUrl: imageUrl, fileId: file.getId() };
  } finally {
    lock.releaseLock();
  }
}

/**
 * อัปเดตข้อมูลเสริมของ SKU (Barcode_Box, Image_URL, Min_Stock, Note)
 */
function handleUpdateSkuMeta(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sku = String(payload.sku || "").trim();
    if (!sku) throw new Error("ไม่ระบุ SKU");

    const ss = getSpreadsheet();
    const masterSheet = ensureSheet(ss, CONFIG.SHEETS.MASTER);
    const startRow = getDataStartRow(masterSheet);
    const lastRow = masterSheet.getLastRow();
    const rows = masterSheet.getRange(startRow, 1, lastRow - startRow + 1, 13).getValues();

    let foundIdx = -1;
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === sku) {
        foundIdx = i;
        break;
      }
    }
    if (foundIdx === -1) throw new Error("ไม่พบ SKU: " + sku);

    const rNum = startRow + foundIdx;
    const oldVal = {
      Min_Stock: rows[foundIdx][4],
      Barcode_Box: rows[foundIdx][6],
      Image_URL: rows[foundIdx][10],
      Note: rows[foundIdx][12]
    };

    if (payload.minStock !== undefined && payload.minStock !== "") {
      masterSheet.getRange(rNum, 5).setValue(Number(payload.minStock) || 0);
    }
    if (payload.barcodeBox !== undefined) {
      masterSheet.getRange(rNum, 7).setValue(String(payload.barcodeBox).trim());
    }
    if (payload.imageUrl !== undefined) {
      masterSheet.getRange(rNum, 11).setValue(String(payload.imageUrl).trim());
    }
    if (payload.note !== undefined) {
      masterSheet.getRange(rNum, 13).setValue(String(payload.note).trim());
    }

    SpreadsheetApp.flush();

    writeAuditLog(
      ss,
      "ADMIN_UPDATE_SKU",
      CONFIG.SHEETS.MASTER,
      sku,
      JSON.stringify(oldVal),
      JSON.stringify(payload)
    );

    return { ok: true, sku: sku };
  } finally {
    lock.releaseLock();
  }
}

/**
 * ============================================================================
 * Automatic Daily Backup (ทุกวันเวลา 17:30 น. เก็บย้อนหลัง 30 วัน)
 * ============================================================================
 */
function dailyBackup() {
  if (!CONFIG.BACKUP_FOLDER_ID || CONFIG.BACKUP_FOLDER_ID === "YOUR_BACKUP_FOLDER_ID") {
    throw new Error("กรุณาตั้งค่า BACKUP_FOLDER_ID ในไฟล์ Code.gs");
  }

  const ss = getSpreadsheet();
  const backupFolder = DriveApp.getFolderById(CONFIG.BACKUP_FOLDER_ID);
  const dateStr = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, "yyyy-MM-dd");
  const backupName = "RU_Finance_Inventory_Backup_" + dateStr;

  const sourceFile = DriveApp.getFileById(ss.getId());
  const copy = sourceFile.makeCopy(backupName, backupFolder);

  // ลบไฟล์ Backup ที่เก่ากว่า BACKUP_RETENTION_DAYS (30 วัน)
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - CONFIG.BACKUP_RETENTION_DAYS);
  const files = backupFolder.getFiles();
  let deletedCount = 0;

  while (files.hasNext()) {
    const f = files.next();
    if (f.getName().indexOf("RU_Finance_Inventory_Backup_") === 0 && f.getDateCreated() < cutoff) {
      f.setTrashed(true);
      deletedCount++;
    }
  }

  writeAuditLog(
    ss,
    "AUTO_DAILY_BACKUP",
    "Google_Drive",
    copy.getName(),
    "-",
    "สำรองข้อมูลสำเร็จ (ลบไฟล์เก่าเกิน " + CONFIG.BACKUP_RETENTION_DAYS + " วัน: " + deletedCount + " ไฟล์)"
  );

  return { ok: true, backupFile: copy.getName(), deletedOld: deletedCount };
}

/**
 * รันฟังก์ชันนี้ 1 ครั้ง เพื่อสร้าง Time-driven Trigger ให้ dailyBackup() ทำงานทุกวันเวลา 17:30 น.
 */
function installDailyBackupTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === "dailyBackup") {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger("dailyBackup")
    .timeBased()
    .everyDays(1)
    .atHour(17)
    .nearMinute(30)
    .inTimezone(CONFIG.TIMEZONE)
    .create();

  Logger.log("ติดตั้ง Trigger dailyBackup ทุกวันเวลา ~17:30 น. เรียบร้อยแล้ว");
}

/**
 * ============================================================================
 * Sheet Setup & Utilities
 * ============================================================================
 */
function setupSheets() {
  const ss = getSpreadsheet();
  const defs = [
    {
      name: CONFIG.SHEETS.MASTER,
      title: "ทะเบียนวัสดุหลัก (Master SKU) — 1 ชนิด/ยี่ห้อ = 1 รหัส สำหรับ QR Code & รูปภาพ",
      color: "#1F3A5F",
      headers: [
        "SKU", "Category", "Item_Name", "Unit", "Min_Stock",
        "Image_Source", "Barcode_Box", "Total_Balance", "Total_Value",
        "Status", "Image_URL", "QR_Target_URL", "Note"
      ]
    },
    {
      name: CONFIG.SHEETS.LOTS,
      title: "ทะเบียนล็อตวัสดุและการตัดจ่ายตามหลัก FIFO (Stock Lots)",
      color: "#2A7B7C",
      headers: [
        "Lot_ID", "SKU", "Category", "Item_Name_Orig", "Lot_Tag",
        "Unit", "Open_Qty", "Rec_Qty", "Iss_Qty_Orig", "Iss_Qty_Sys",
        "Balance_Qty", "Unit_Price", "Balance_Value", "Lot_Status"
      ]
    },
    {
      name: CONFIG.SHEETS.ISSUE,
      title: "บันทึกการเบิก-จ่ายวัสดุแนวตั้ง (Issue Log) — รองรับ QR / Gallery / Manual",
      color: "#1F3A5F",
      headers: [
        "Timestamp", "Issue_ID", "Lot_ID", "SKU", "Item_Name",
        "Qty_Issued", "ชื่อผู้เบิก", "Status", "Method", "Note"
      ]
    },
    {
      name: CONFIG.SHEETS.RECEIVE,
      title: "บันทึกรับวัสดุเข้าคลัง (Receive Log) — อ้างอิงเอกสารซื้อเข้า/ตรวจรับ",
      color: "#3B5B82",
      headers: [
        "PO_No", "Date", "Lot_ID", "SKU", "Item_Name",
        "Qty_In", "Unit_Price", "Total_Price"
      ]
    },
    {
      name: CONFIG.SHEETS.AUDIT,
      title: "บันทึกประวัติการแก้ไข / Soft Rollback (Audit Log) — ห้ามลบแถวข้อมูล",
      color: "#1F3A5F",
      headers: [
        "Timestamp", "User/Action", "Target_Sheet", "Target_ID",
        "Old_Value", "New_Value"
      ]
    }
  ];

  defs.forEach(function (d) {
    let sheet = ss.getSheetByName(d.name);
    if (!sheet) {
      sheet = ss.insertSheet(d.name);
      sheet.getRange(1, 1, 1, d.headers.length).merge().setValue(d.title)
        .setBackground(d.color).setFontColor("#FFFFFF").setFontWeight("bold");
      sheet.getRange(CONFIG.HEADER_ROW, 1, 1, d.headers.length).setValues([d.headers])
        .setBackground(d.color).setFontColor("#FFFFFF").setFontWeight("bold");
      sheet.setFrozenRows(CONFIG.HEADER_ROW);
    }
  });

  writeAuditLog(ss, "SETUP_SHEETS", "SYSTEM", "ALL", "-", "ตรวจสอบและสร้างชีตทั้ง 5 เรียบร้อย");
  Logger.log("setupSheets() สำเร็จครบทั้ง 5 ชีต");
}

function loadAllData() {
  const ss = getSpreadsheet();
  return {
    skus: readMasterFromSheet(ss),
    lots: readLotsFromSheet(ss),
    issues: readIssuesFromSheet(ss),
    receives: readReceivesFromSheet(ss),
    audits: readAuditsFromSheet(ss)
  };
}

function readMasterFromSheet(ss) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.MASTER);
  if (!sheet) return [];
  const startRow = getDataStartRow(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < startRow) return [];
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, 13).getValues();
  return rows
    .filter(function (r) {
      const sku = String(r[0] || "").trim();
      return sku && sku !== "รวมทั้งหมด" && sku !== "รวม";
    })
    .map(function (r) {
      const sku = String(r[0]).trim();
      return {
        SKU: sku,
        Category: String(r[1] || "").trim(),
        Item_Name: String(r[2] || "").trim(),
        Unit: String(r[3] || "").trim(),
        Min_Stock: Number(r[4]) || 0,
        Image_Source: String(r[5] || "ADMIN_CAM").trim(),
        Barcode_Box: String(r[6] || "").trim(),
        Total_Balance: Number(r[7]) || 0,
        Total_Value: Number(r[8]) || 0,
        Status: String(r[9] || "ปกติ").trim(),
        Image_URL: String(r[10] || "").trim(),
        QR_Target_URL: String(r[11] || (CONFIG.GITHUB_PAGES_URL.replace(/\/?$/, "/") + "?sku=" + encodeURIComponent(sku))).trim(),
        Note: String(r[12] || "").trim()
      };
    });
}

function readLotsFromSheet(ss) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.LOTS);
  if (!sheet) return [];
  const startRow = getDataStartRow(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < startRow) return [];
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, 14).getValues();
  return rows
    .filter(function (r) {
      const lid = String(r[0] || "").trim();
      return lid && lid.indexOf("LOT-") === 0;
    })
    .map(function (r) {
      return {
        Lot_ID: String(r[0] || "").trim(),
        SKU: String(r[1] || "").trim(),
        Category: String(r[2] || "").trim(),
        Item_Name_Orig: String(r[3] || "").trim(),
        Lot_Tag: String(r[4] || "").trim(),
        Unit: String(r[5] || "").trim(),
        Open_Qty: Number(r[6]) || 0,
        Rec_Qty: Number(r[7]) || 0,
        Iss_Qty_Orig: Number(r[8]) || 0,
        Iss_Qty_Sys: Number(r[9]) || 0,
        Balance_Qty: Number(r[10]) || 0,
        Unit_Price: Number(r[11]) || 0,
        Balance_Value: Number(r[12]) || 0,
        Lot_Status: String(r[13] || "หมดล็อต").trim()
      };
    });
}

function ensureIssueRequesterHeader(sheet) {
  const cell = sheet.getRange(getDataStartRow(sheet) - 1, 7);
  if (String(cell.getValue()).trim() === "Requester") cell.setValue("ชื่อผู้เบิก");
}

function readIssuesFromSheet(ss) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.ISSUE);
  if (!sheet) return [];
  ensureIssueRequesterHeader(sheet);
  const startRow = getDataStartRow(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < startRow) return [];
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, 10).getValues();
  return rows
    .filter(function (r) {
      return String(r[1] || "").trim() !== "";
    })
    .map(function (r) {
      return {
        Timestamp: formatCellTimestamp(r[0]),
        Issue_ID: String(r[1] || "").trim(),
        Lot_ID: String(r[2] || "").trim(),
        SKU: String(r[3] || "").trim(),
        Item_Name: String(r[4] || "").trim(),
        Qty_Issued: Number(r[5]) || 0,
        Requester: String(r[6] || "").trim(),
        requesterName: String(r[6] || "").trim(),
        Status: String(r[7] || "รออนุมัติ").trim(),
        Method: String(r[8] || "Gallery").trim(),
        Note: String(r[9] || "").trim()
      };
    })
    .reverse(); // แสดงรายการล่าสุดขึ้นก่อน
}

function readReceivesFromSheet(ss) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.RECEIVE);
  if (!sheet) return [];
  const startRow = getDataStartRow(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < startRow) return [];
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, 8).getValues();
  return rows
    .filter(function (r) {
      return String(r[0] || "").trim() !== "";
    })
    .map(function (r) {
      return {
        PO_No: String(r[0] || "").trim(),
        Date: formatCellDate(r[1]),
        Lot_ID: String(r[2] || "").trim(),
        SKU: String(r[3] || "").trim(),
        Item_Name: String(r[4] || "").trim(),
        Qty_In: Number(r[5]) || 0,
        Unit_Price: Number(r[6]) || 0,
        Total_Price: Number(r[7]) || 0
      };
    })
    .reverse();
}

function readAuditsFromSheet(ss) {
  const sheet = ss.getSheetByName(CONFIG.SHEETS.AUDIT);
  if (!sheet) return [];
  const startRow = getDataStartRow(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < startRow) return [];
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, 6).getValues();
  return rows
    .filter(function (r) {
      return String(r[0] || "").trim() !== "";
    })
    .map(function (r) {
      return {
        Timestamp: formatCellTimestamp(r[0]),
        User_Action: String(r[1] || "").trim(),
        Target_Sheet: String(r[2] || "").trim(),
        Target_ID: String(r[3] || "").trim(),
        Old_Value: String(r[4] || "").trim(),
        New_Value: String(r[5] || "").trim()
      };
    })
    .reverse();
}

function writeAuditLog(ss, action, targetSheet, targetId, oldValue, newValue) {
  const sheet = ensureSheet(ss, CONFIG.SHEETS.AUDIT);
  const nextRow = getNextDataRow(sheet, 1);
  sheet.getRange(nextRow, 1, 1, 6).setValues([[
    nowString(),
    String(action || ""),
    String(targetSheet || ""),
    String(targetId || ""),
    String(oldValue || ""),
    String(newValue || "")
  ]]);
}

function getSpreadsheet() {
  if (CONFIG.SPREADSHEET_ID && CONFIG.SPREADSHEET_ID.trim() !== "") {
    return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID.trim());
  }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  throw new Error("กรุณากำหนด SPREADSHEET_ID ในไฟล์ Code.gs");
}

function ensureSheet(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    setupSheets();
    sheet = ss.getSheetByName(name);
  }
  return sheet;
}

function getDataStartRow(sheet) {
  // รองรับทั้งรูปแบบต้นฉบับ (Header แถว 4, ข้อมูลแถว 5) และรูปแบบทั่วไป (Header แถว 1)
  const r4 = String(sheet.getRange(CONFIG.HEADER_ROW, 1).getValue() || "").trim();
  const r1 = String(sheet.getRange(1, 1).getValue() || "").trim();
  if (r4 === "SKU" || r4 === "Lot_ID" || r4 === "Timestamp" || r4.indexOf("PO") >= 0) {
    return CONFIG.DATA_START_ROW;
  }
  if (r1 === "SKU" || r1 === "Lot_ID" || r1 === "Timestamp" || r1.indexOf("PO") >= 0) {
    return 2;
  }
  return CONFIG.DATA_START_ROW;
}

function getNextDataRow(sheet, keyColIndex) {
  const startRow = getDataStartRow(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < startRow) return startRow;
  const colVals = sheet.getRange(startRow, keyColIndex, lastRow - startRow + 1, 1).getValues();
  for (let i = colVals.length - 1; i >= 0; i--) {
    if (String(colVals[i][0] || "").trim() !== "") {
      return startRow + i + 1;
    }
  }
  return startRow;
}

function insertLotRowBeforeTotal(lotSheet) {
  const startRow = getDataStartRow(lotSheet);
  const lastRow = lotSheet.getLastRow();
  if (lastRow < startRow) return startRow;
  const colA = lotSheet.getRange(startRow, 1, lastRow - startRow + 1, 1).getValues();
  for (let i = 0; i < colA.length; i++) {
    const val = String(colA[i][0] || "").trim();
    if (val === "รวมทั้งหมด" || val === "รวม") {
      const insertAt = startRow + i;
      lotSheet.insertRowBefore(insertAt);
      return insertAt;
    }
  }
  return getNextDataRow(lotSheet, 1);
}

function nextIssueId(issueSheet) {
  const startRow = getDataStartRow(issueSheet);
  const lastRow = issueSheet.getLastRow();
  let maxNum = 0;
  if (lastRow >= startRow) {
    const vals = issueSheet.getRange(startRow, 2, lastRow - startRow + 1, 1).getValues();
    vals.forEach(function (r) {
      const m = String(r[0] || "").match(/(\d+)$/);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    });
  }
  return "ISS-" + CONFIG.PREFIX_YEAR + "-" + String(maxNum + 1).padStart(3, "0");
}

function nextLotId(lotSheet) {
  const startRow = getDataStartRow(lotSheet);
  const lastRow = lotSheet.getLastRow();
  let maxNum = 0;
  if (lastRow >= startRow) {
    const vals = lotSheet.getRange(startRow, 1, lastRow - startRow + 1, 1).getValues();
    vals.forEach(function (r) {
      const s = String(r[0] || "").trim();
      if (s.indexOf("LOT-") === 0) {
        const m = s.match(/(\d+)$/);
        if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
      }
    });
  }
  return "LOT-" + CONFIG.PREFIX_YEAR + "-" + String(maxNum + 1).padStart(3, "0");
}

function buildSplitNote(origNote, adminNote, allocations, index, alloc) {
  const tag = allocations.length > 1
    ? "ตัดข้ามล็อต FIFO ส่วนที่ " + (index + 1) + "/" + allocations.length + " (" + alloc.Lot_ID + " @" + alloc.Unit_Price + ")"
    : "ตัด FIFO จาก " + alloc.Lot_ID + " (@" + alloc.Unit_Price + ")";
  return [origNote, adminNote, tag].filter(Boolean).join(" | ");
}

function assertAdminPin(pin) {
  if (String(pin || "") !== String(CONFIG.ADMIN_PIN)) {
    throw new Error("รหัส PIN เจ้าหน้าที่ไม่ถูกต้อง");
  }
}

function nowString() {
  return Utilities.formatDate(new Date(), CONFIG.TIMEZONE, "yyyy-MM-dd HH:mm:ss");
}

function formatCellTimestamp(val) {
  if (!val) return "";
  if (val instanceof Date) {
    return Utilities.formatDate(val, CONFIG.TIMEZONE, "yyyy-MM-dd HH:mm:ss");
  }
  return String(val).trim();
}

function formatCellDate(val) {
  if (!val) return "";
  if (val instanceof Date) {
    return Utilities.formatDate(val, CONFIG.TIMEZONE, "yyyy-MM-dd");
  }
  return String(val).trim();
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
