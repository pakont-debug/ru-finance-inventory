/**
 * ยูทิลิตี้ส่วนกลาง (Formatting, Thai Dates, Image Compression, Toast, Export)
 */
(function (global) {
  const Utils = {};

  Utils.escapeHtml = function (str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  };

  Utils.formatInt = function (n) {
    const val = Number(n) || 0;
    return val.toLocaleString("th-TH", { maximumFractionDigits: 0 });
  };

  Utils.formatMoney = function (n) {
    const val = Number(n) || 0;
    return val.toLocaleString("th-TH", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  };

  Utils.round2 = function (n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  };

  Utils.nowTimestamp = function () {
    const d = new Date();
    const pad = (x) => String(x).padStart(2, "0");
    return (
      d.getFullYear() +
      "-" +
      pad(d.getMonth() + 1) +
      "-" +
      pad(d.getDate()) +
      " " +
      pad(d.getHours()) +
      ":" +
      pad(d.getMinutes()) +
      ":" +
      pad(d.getSeconds())
    );
  };

  Utils.todayISO = function () {
    const d = new Date();
    const pad = (x) => String(x).padStart(2, "0");
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  };

  Utils.formatThaiDateShort = function (dateStr) {
    if (!dateStr) return "-";
    const clean = String(dateStr).trim();
    const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}:\d{2}))?/);
    if (!m) return clean;
    const months = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
    const yearBE = parseInt(m[1], 10) + 543;
    const mo = months[parseInt(m[2], 10) - 1] || m[2];
    const day = parseInt(m[3], 10);
    return day + " " + mo + " " + yearBE + (m[4] ? " " + m[4] + " น." : "");
  };

  Utils.getBaseWebUrl = function () {
    const cfgUrl = (global.APP_CONFIG && global.APP_CONFIG.GITHUB_PAGES_URL || "").trim();
    if (cfgUrl) {
      return cfgUrl.replace(/\/?$/, "/");
    }
    if (typeof window !== "undefined" && window.location && window.location.protocol.startsWith("http")) {
      const p = window.location.pathname;
      const base = p.endsWith("/") ? p : p.replace(/[^/]*$/, "");
      return window.location.origin + base;
    }
    return "https://YOUR-USERNAME.github.io/ru-finance-inventory/";
  };

  Utils.buildQrTargetUrl = function (sku) {
    return Utils.getBaseWebUrl() + "?sku=" + encodeURIComponent(String(sku || "").trim());
  };

  /**
   * แปลงค่าที่สแกนได้จาก QR หรือบาร์โค้ด ให้เป็นรหัส SKU หรือ Barcode_Box
   * รองรับทั้ง URL เต็ม (?sku=OFF-001) และข้อความรหัสตรงๆ (OFF-001 / 8851234567890)
   */
  Utils.extractScanCode = function (rawText) {
    const text = String(rawText || "").trim();
    if (!text) return "";
    if (text.includes("sku=")) {
      try {
        const u = new URL(text);
        const s = u.searchParams.get("sku");
        if (s) return s.trim();
      } catch (e) {
        const m = text.match(/[?&]sku=([^&#]+)/i);
        if (m) return decodeURIComponent(m[1]).trim();
      }
    }
    return text;
  };

  Utils.getCategoryMeta = function (category) {
    const list = (global.APP_CONFIG && global.APP_CONFIG.CATEGORIES) || [];
    return (
      list.find((c) => c.id === category) || {
        id: category || "อื่นๆ",
        label: category || "อื่นๆ",
        short: category || "อื่นๆ",
        icon: "📦",
        color: "#475569"
      }
    );
  };

  /**
   * บีบอัดรูปภาพฝั่ง Frontend (กว้างไม่เกิน 1000px) ก่อนส่งเข้า Google Drive
   * คืนค่า { base64, mimeType, width, height, originalKB, compressedKB, dataUrl }
   */
  Utils.compressImageFile = function (file, maxWidth, quality) {
    const targetW = maxWidth || (global.APP_CONFIG && global.APP_CONFIG.IMAGE_MAX_WIDTH) || 1000;
    const targetQ = quality || (global.APP_CONFIG && global.APP_CONFIG.IMAGE_JPEG_QUALITY) || 0.78;
    const originalKB = Math.round(file.size / 1024);

    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onerror = function () {
        reject(new Error("ไม่สามารถอ่านไฟล์รูปภาพได้"));
      };
      reader.onload = function (ev) {
        const img = new Image();
        img.onerror = function () {
          reject(new Error("ไฟล์นี้ไม่ใช่รูปภาพที่รองรับ"));
        };
        img.onload = function () {
          let w = img.width;
          let h = img.height;
          if (w > targetW) {
            h = Math.round((h * targetW) / w);
            w = targetW;
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          // เติมพื้นขาวป้องกัน PNG โปร่งใสกลายเป็นพื้นดำเมื่อเป็น JPEG
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);

          const dataUrl = canvas.toDataURL("image/jpeg", targetQ);
          const base64 = dataUrl.split(",")[1] || "";
          const compressedKB = Math.round((base64.length * 3) / 4 / 1024);

          resolve({
            dataUrl: dataUrl,
            base64: base64,
            mimeType: "image/jpeg",
            width: w,
            height: h,
            originalKB: originalKB,
            compressedKB: compressedKB
          });
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  };

  /**
   * แสดงการแจ้งเตือนมุมจอบนมือถือ (Toast)
   */
  Utils.toast = function (message, type, durationMs) {
    let container = document.getElementById("toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "toast-container";
      container.className = "toast-container";
      document.body.appendChild(container);
    }
    const el = document.createElement("div");
    el.className = "toast toast-" + (type || "info");
    const icons = {
      success: "✅",
      error: "❌",
      warning: "⚠️",
      info: "ℹ️"
    };
    el.innerHTML =
      '<span class="toast-icon">' +
      (icons[type] || "ℹ️") +
      '</span><span class="toast-msg">' +
      Utils.escapeHtml(message) +
      "</span>";
    container.appendChild(el);
    requestAnimationFrame(function () {
      el.classList.add("show");
    });
    setTimeout(function () {
      el.classList.remove("show");
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 280);
    }, durationMs || 3200);
  };

  /**
   * สร้างรหัส ID อัตโนมัติ (ISS-69-XXX / LOT-69-XXX)
   */
  Utils.nextIssueId = function (issueLogs) {
    let maxNum = 0;
    const prefix = "ISS-69-";
    (issueLogs || []).forEach(function (row) {
      const m = String(row.Issue_ID || "").match(/(\d+)$/);
      if (m) {
        const num = parseInt(m[1], 10);
        if (num > maxNum) maxNum = num;
      }
    });
    return prefix + String(maxNum + 1).padStart(3, "0");
  };

  Utils.nextLotId = function (lots) {
    let maxNum = 0;
    const prefix = "LOT-69-";
    (lots || []).forEach(function (row) {
      const m = String(row.Lot_ID || "").match(/(\d+)$/);
      if (m) {
        const num = parseInt(m[1], 10);
        if (num > maxNum) maxNum = num;
      }
    });
    return prefix + String(maxNum + 1).padStart(3, "0");
  };

  /**
   * Export ฐานข้อมูลออกเป็นไฟล์ Excel (.xlsx) สะอาด ไม่มีรูปภาพปนในตาราง
   */
  Utils.exportToExcel = function (data) {
    if (typeof global.XLSX === "undefined") {
      Utils.toast("ไม่สามารถโหลดตัวสร้างไฟล์ Excel ได้ กรุณาตรวจสอบอินเทอร์เน็ต", "error");
      return false;
    }

    const wb = global.XLSX.utils.book_new();
    const fiscal = (global.APP_CONFIG && global.APP_CONFIG.FISCAL_YEAR) || "2570";
    const reportDate = Utils.formatThaiDateShort(Utils.nowTimestamp());

    const poByLot = {};
    (data.receives || []).forEach(function (rec) {
      const lotId = String(rec.Lot_ID || "").trim();
      const po = String(rec.PO_No || "").trim();
      if (!lotId || !po) return;
      if (!poByLot[lotId]) poByLot[lotId] = [];
      if (poByLot[lotId].indexOf(po) < 0) poByLot[lotId].push(po);
    });
    const noteBySku = {};
    (data.skus || []).forEach(function (sku) {
      const id = String(sku.SKU || "").trim();
      if (!id) return;
      let note = sku.Note == null ? "" : String(sku.Note).trim();
      // ชีตจริงเก็บหมายเหตุไว้คอลัมน์ Note แต่ API ที่ใช้งานอยู่ส่งข้อความนี้มาใน QR_Target_URL
      if (!note) {
        const qr = sku.QR_Target_URL == null ? "" : String(sku.QR_Target_URL).trim();
        if (qr && !/^https?:\/\//i.test(qr)) note = qr;
      }
      if (note) noteBySku[id] = note;
    });

    // นับจริงมีเฉพาะเมื่อฐานข้อมูลมีค่าจริง ห้ามใส่ 0 หรือยอดคงเหลือแทนช่องว่าง
    function actualCount(lot) {
      const keys = ["Count_Qty", "Actual_Qty", "Count_Actual", "Physical_Qty"];
      let raw;
      for (let i = 0; i < keys.length; i++) {
        if (lot[keys[i]] !== undefined && lot[keys[i]] !== null && String(lot[keys[i]]).trim() !== "") {
          raw = lot[keys[i]];
          break;
        }
      }
      if (raw === undefined) return null;
      const n = Number(raw);
      return isFinite(n) ? n : null;
    }

    function lotRemark(lot) {
      const note = noteBySku[String(lot.SKU || "").trim()] || "";
      const po = (poByLot[String(lot.Lot_ID || "").trim()] || []).join(", ");
      if (note && po) return note + " | " + po;
      return note || po || null;
    }

    // 1. Reconciliation_Print (สำหรับกระทบยอดเอกสารซื้อเข้า / เสนอ ผอ.)
    const reconRows = [
      ["ใบสรุปการรับ-จ่ายและกระทบยอดเอกสารซื้อเข้า (1.1) แบบทะเบียนวัสดุ — ประจำปีงบประมาณ พ.ศ. " + fiscal],
      ["หน่วยงาน : " + ((global.APP_CONFIG && global.APP_CONFIG.ORG_FULL_NAME) || "งานการเงิน กองคลัง มหาวิทยาลัยรามคำแหง")],
      ["วันที่ออกรายงาน : " + reportDate],
      [],
      ["ลำดับ", "Lot_ID", "SKU", "หมวดหมู่", "รายการวัสดุ (ตามล็อต)", "ล็อต/ไตรมาส", "หน่วย", "ยอดยกมา", "รับเข้า", "จ่ายเดิม", "จ่ายระบบ", "คงเหลือตามระบบ", "ราคาต่อหน่วย (บาท)", "มูลค่าตามระบบ (บาท)", "นับจริง", "ผลต่าง", "หมายเหตุ/เลขที่ PO"]
    ];
    let sumBal = 0;
    let sumVal = 0;
    const diffRows = [];
    (data.lots || []).forEach(function (lot, idx) {
      sumBal += Number(lot.Balance_Qty) || 0;
      sumVal += Number(lot.Balance_Value) || 0;
      const excelRow = 6 + idx;
      diffRows.push(excelRow);
      reconRows.push([
        idx + 1,
        lot.Lot_ID,
        lot.SKU,
        lot.Category,
        lot.Item_Name_Orig,
        lot.Lot_Tag,
        lot.Unit,
        Number(lot.Open_Qty) || 0,
        Number(lot.Rec_Qty) || 0,
        Number(lot.Iss_Qty_Orig) || 0,
        Number(lot.Iss_Qty_Sys) || 0,
        Number(lot.Balance_Qty) || 0,
        Utils.round2(lot.Unit_Price),
        Utils.round2(lot.Balance_Value),
        actualCount(lot),
        null,
        lotRemark(lot)
      ]);
    });
    reconRows.push([
      "รวมทั้งหมด", "", "", "", "", "", "",
      "", "", "", "",
      sumBal, "", Utils.round2(sumVal), null, null, null
    ]);
    const wsRecon = global.XLSX.utils.aoa_to_sheet(reconRows);
    diffRows.forEach(function (excelRow) {
      wsRecon["P" + excelRow] = {
        t: "n",
        f: 'IF(O' + excelRow + '="","",O' + excelRow + "-L" + excelRow + ")"
      };
    });
    if (wsRecon["!ref"]) {
      const range = global.XLSX.utils.decode_range(wsRecon["!ref"]);
      range.e.c = Math.max(range.e.c, 16);
      if (diffRows.length) range.e.r = Math.max(range.e.r, diffRows[diffRows.length - 1]);
      wsRecon["!ref"] = global.XLSX.utils.encode_range(range);
    }
    wsRecon["!cols"] = [
      { wch: 7 }, { wch: 13 }, { wch: 10 }, { wch: 24 }, { wch: 36 },
      { wch: 16 }, { wch: 9 }, { wch: 10 }, { wch: 10 }, { wch: 10 },
      { wch: 10 }, { wch: 14 }, { wch: 16 }, { wch: 18 }, { wch: 10 },
      { wch: 10 }, { wch: 20 }
    ];
    global.XLSX.utils.book_append_sheet(wb, wsRecon, "Reconciliation_Print");

    // 2. Master_SKU (ไม่มีรูปภาพปนในตาราง)
    const skuRows = (data.skus || []).map(function (s) {
      return {
        SKU: s.SKU,
        Category: s.Category,
        Item_Name: s.Item_Name,
        Unit: s.Unit,
        Min_Stock: Number(s.Min_Stock) || 0,
        Image_Source: s.Image_Source,
        Barcode_Box: s.Barcode_Box || "",
        Total_Balance: Number(s.Total_Balance) || 0,
        Total_Value: Utils.round2(s.Total_Value),
        Status: s.Status,
        QR_Target_URL: s.QR_Target_URL || Utils.buildQrTargetUrl(s.SKU),
        Note: s.Note || ""
      };
    });
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.json_to_sheet(skuRows), "Master_SKU");

    // 3. Stock_Lots_FIFO
    const lotRows = (data.lots || []).map(function (l) {
      return {
        Lot_ID: l.Lot_ID,
        SKU: l.SKU,
        Category: l.Category,
        Item_Name_Orig: l.Item_Name_Orig,
        Lot_Tag: l.Lot_Tag,
        Unit: l.Unit,
        Open_Qty: Number(l.Open_Qty) || 0,
        Rec_Qty: Number(l.Rec_Qty) || 0,
        Iss_Qty_Orig: Number(l.Iss_Qty_Orig) || 0,
        Iss_Qty_Sys: Number(l.Iss_Qty_Sys) || 0,
        Balance_Qty: Number(l.Balance_Qty) || 0,
        Unit_Price: Utils.round2(l.Unit_Price),
        Balance_Value: Utils.round2(l.Balance_Value),
        Lot_Status: l.Lot_Status
      };
    });
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.json_to_sheet(lotRows), "Stock_Lots_FIFO");

    // 4. Issue_Log
    const issueRows = (data.issues || []).map(function (r) {
      return {
        Timestamp: r.Timestamp,
        Issue_ID: r.Issue_ID,
        Lot_ID: r.Lot_ID,
        SKU: r.SKU,
        Item_Name: r.Item_Name,
        Qty_Issued: Number(r.Qty_Issued) || 0,
        ชื่อผู้เบิก: r.requesterName || r.Requester || "",
        ชื่อเรียก: r.requesterNick || r.Requester_Nick || "",
        "ชื่อ-นามสกุล": r.requesterFull || r.Requester_Full || "",
        Requester: r.Requester,
        Status: r.Status,
        Method: r.Method,
        Note: r.Note || ""
      };
    });
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.json_to_sheet(issueRows), "Issue_Log");

    // 5. Receive_Log
    const recRows = (data.receives || []).map(function (r) {
      return {
        PO_No: r.PO_No,
        Date: r.Date,
        Lot_ID: r.Lot_ID,
        SKU: r.SKU,
        Item_Name: r.Item_Name,
        Qty_In: Number(r.Qty_In) || 0,
        Unit_Price: Utils.round2(r.Unit_Price),
        Total_Price: Utils.round2(r.Total_Price)
      };
    });
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.json_to_sheet(recRows), "Receive_Log");

    // 6. Audit_Log
    const auditRows = (data.audits || []).map(function (a) {
      return {
        Timestamp: a.Timestamp,
        User_Action: a.User_Action,
        Target_Sheet: a.Target_Sheet,
        Target_ID: a.Target_ID,
        Old_Value: a.Old_Value,
        New_Value: a.New_Value
      };
    });
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.json_to_sheet(auditRows), "Audit_Log");

    const fileName = "ทะเบียนวัสดุ_งานการเงิน_กองคลัง_" + fiscal + "_" + Utils.todayISO() + ".xlsx";
    global.XLSX.writeFile(wb, fileName);
    Utils.toast("ดาวน์โหลดไฟล์ " + fileName + " เรียบร้อยแล้ว", "success");
    return true;
  };

  /**
   * ตรวจว่าลิงก์รูปภาพเป็น Google Drive URL หรือไม่ เพื่อแปลงเป็น Direct Image ที่โหลดได้ชัวร์
   */
  Utils.normalizeImageUrl = function (url) {
    const raw = String(url || "").trim();
    if (!raw) return "";
    if (raw.startsWith("data:image/")) return raw;
    // แปลง Google Drive sharing link ให้เป็น thumbnail/direct link
    const m1 = raw.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (m1) {
      return "https://drive.google.com/thumbnail?id=" + m1[1] + "&sz=w600";
    }
    const m2 = raw.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (m2 && raw.includes("drive.google.com")) {
      return "https://drive.google.com/thumbnail?id=" + m2[1] + "&sz=w600";
    }
    return raw;
  };

  global.Utils = Utils;
})(window);
