/**
 * API Client เชื่อมต่อ Google Apps Script Web App API (ออนไลน์ 100%)
 * - หาก APP_CONFIG.API_URL ถูกตั้งค่า -> เรียกใช้ GAS REST API จริง (doGet / doPost)
 * - หาก APP_CONFIG.API_URL ว่าง -> ทำงานในโหมด Local Demo โดยเก็บลง localStorage ด้วยข้อมูลจริง 82 SKU / 114 ล็อต
 *
 * หมายเหตุเทคนิคสำคัญ:
 * POST ไปยัง Google Apps Script Web App ใช้ Content-Type: text/plain;charset=utf-8
 * เพื่อหลีกเลี่ยง CORS preflight (OPTIONS) ที่ GAS ไม่รองรับ แต่ยังคงส่ง JSON body ครบถ้วน
 */
(function (global) {
  const Api = {};

  function getApiUrl() {
    return String((global.APP_CONFIG && global.APP_CONFIG.API_URL) || "").trim();
  }

  function storageKey() {
    return ((global.APP_CONFIG && global.APP_CONFIG.STORAGE_PREFIX) || "ru_fin_inv_v1_") + "db";
  }

  Api.isOnlineMode = function () {
    const url = getApiUrl();
    return Boolean(url && url.startsWith("https://script.google.com/"));
  };

  function loadLocalDb() {
    try {
      const raw = localStorage.getItem(storageKey());
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.skus) && parsed.skus.length > 0) {
          const recalc = global.FIFO.recalculate(parsed.skus, parsed.lots || [], parsed.issues || []);
          return {
            skus: recalc.skus,
            lots: recalc.lots,
            issues: parsed.issues || [],
            receives: parsed.receives || [],
            audits: parsed.audits || [],
            requesters: parsed.requesters || [],
            mode: "demo"
          };
        }
      }
    } catch (e) {}

    // สร้างข้อมูลเริ่มต้นจาก SEED_DATA
    const seed = global.SEED_DATA;
    const recalc = global.FIFO.recalculate(seed.skus, seed.lots, seed.issues);
    const db = {
      skus: recalc.skus.map(function (s) {
        return Object.assign({}, s, {
          QR_Target_URL: s.QR_Target_URL || global.Utils.buildQrTargetUrl(s.SKU)
        });
      }),
      lots: recalc.lots,
      issues: seed.issues.slice(),
      receives: seed.receives.slice(),
      audits: seed.audits.slice(),
      requesters: [],
      mode: "demo"
    };
    saveLocalDb(db);
    return db;
  }

  function saveLocalDb(db) {
    try {
      localStorage.setItem(
        storageKey(),
        JSON.stringify({
          skus: db.skus,
          lots: db.lots,
          issues: db.issues,
          receives: db.receives,
          audits: db.audits,
          requesters: db.requesters || []
        })
      );
    } catch (e) {
      // หากรูปใหญ่เกินโควตา localStorage
      global.Utils.toast("พื้นที่เก็บข้อมูลจำลองในเครื่องใกล้เต็ม กรุณาเชื่อมต่อ Google Drive ออนไลน์", "warning");
      throw e;
    }
  }

  function appendAudit(db, userAction, targetSheet, targetId, oldVal, newVal) {
    db.audits.unshift({
      Timestamp: global.Utils.nowTimestamp(),
      User_Action: userAction,
      Target_Sheet: targetSheet,
      Target_ID: targetId,
      Old_Value: typeof oldVal === "string" ? oldVal : JSON.stringify(oldVal),
      New_Value: typeof newVal === "string" ? newVal : JSON.stringify(newVal)
    });
  }

  async function fetchWithTimeout(url, options) {
    const timeout = (global.APP_CONFIG && global.APP_CONFIG.REQUEST_TIMEOUT_MS) || 25000;
    const ctrl = new AbortController();
    const timer = setTimeout(function () {
      ctrl.abort();
    }, timeout);
    try {
      const res = await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch (e) {
        throw new Error("เซิร์ฟเวอร์ตอบกลับไม่ใช่รูปแบบ JSON กรุณาตรวจสอบสิทธิ์ Deploy ของ Web App (Anyone)");
      }
      if (!json || json.ok === false) {
        throw new Error((json && json.error) || "เกิดข้อผิดพลาดจากเซิร์ฟเวอร์");
      }
      return json;
    } finally {
      clearTimeout(timer);
    }
  }

  async function postGas(payload) {
    return fetchWithTimeout(getApiUrl(), {
      method: "POST",
      redirect: "follow",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify(payload)
    });
  }

  /**
   * โหลดข้อมูลทั้งหมด (Master_SKU, Stock_Lots_FIFO, Issue_Log, Receive_Log, Audit_Log)
   */
  Api.getAll = async function () {
    if (!Api.isOnlineMode()) {
      return loadLocalDb();
    }
    const url = getApiUrl() + (getApiUrl().includes("?") ? "&" : "?") + "action=getAll&_t=" + Date.now();
    const res = await fetchWithTimeout(url, { method: "GET", redirect: "follow" });
    const d = res.data || res;
    const recalc = global.FIFO.recalculate(d.skus || [], d.lots || [], d.issues || []);
    return {
      skus: recalc.skus,
      lots: recalc.lots,
      issues: d.issues || [],
      receives: d.receives || [],
      audits: d.audits || [],
      requesters: d.requesters || [],
      mode: "online"
    };
  };

  /**
   * ส่งคำขอเบิกวัสดุ (เข้า Issue_Log สถานะ "รออนุมัติ")
   */
  Api.submitIssue = async function (payload) {
    if (Api.isOnlineMode()) {
      return postGas({ action: "submitIssue", payload: payload });
    }
    const db = loadLocalDb();
    const issueId = global.Utils.nextIssueId(db.issues);
    const ts = global.Utils.nowTimestamp();
    const plan = payload.sku
      ? global.FIFO.planAllocation(db.lots, payload.sku, payload.qty)
      : { ok: false, allocations: [] };
    const tentativeLot = plan.allocations.length > 0 ? plan.allocations[0].Lot_ID : "รอระบุล็อต";

    const newRow = {
      Timestamp: ts,
      Issue_ID: issueId,
      Lot_ID: payload.method === "Manual" ? "MANUAL" : tentativeLot,
      SKU: payload.sku || "MANUAL",
      Item_Name: payload.itemName,
      Qty_Issued: Number(payload.qty) || 1,
      Requester: payload.requesterName || payload.requester || "",
      requesterName: payload.requesterName || payload.requester || "",
      Requester_Nick: payload.requesterNick || "",
      Requester_Full: payload.requesterFull || "",
      requesterNick: payload.requesterNick || "",
      requesterFull: payload.requesterFull || "",
      Status: "รออนุมัติ",
      Method: payload.method || "Gallery",
      Note: payload.note || ""
    };
    db.issues.unshift(newRow);
    appendAudit(
      db,
      "REQUESTER_SUBMIT (" + newRow.Method + ")",
      "Issue_Log",
      issueId,
      "-",
      newRow.SKU + " x " + newRow.Qty_Issued + " (" + newRow.Requester + ")"
    );
    saveLocalDb(db);
    return { ok: true, issueId: issueId, row: newRow };
  };

  /**
   * อนุมัติจ่ายวัสดุพร้อมตัดสต็อก FIFO อัตโนมัติ (หากไม่พอล็อตเดียวจะแตกแถวข้ามล็อตให้)
   */
  Api.approveIssue = async function (issueId, pin, adminNote) {
    if (Api.isOnlineMode()) {
      return postGas({
        action: "approveIssue",
        pin: pin,
        payload: { issueId: issueId, note: adminNote || "" }
      });
    }
    const db = loadLocalDb();
    const idx = db.issues.findIndex(function (r) {
      return r.Issue_ID === issueId && r.Status === "รออนุมัติ";
    });
    if (idx === -1) throw new Error("ไม่พบรายการเบิกที่รออนุมัติ: " + issueId);

    const target = db.issues[idx];
    const plan = global.FIFO.planAllocation(db.lots, target.SKU, target.Qty_Issued);
    if (!plan.ok) {
      throw new Error(
        "ยอดคงเหลือไม่เพียงพอสำหรับ " +
          target.SKU +
          " (ต้องการ " +
          target.Qty_Issued +
          " / มีคงเหลือ " +
          plan.totalAvailable +
          ")"
      );
    }

    const oldSnapshot = JSON.stringify({
      Status: target.Status,
      Lot_ID: target.Lot_ID,
      Qty_Issued: target.Qty_Issued
    });

    const createdRows = [];
    plan.allocations.forEach(function (alloc, aIdx) {
      const splitNote =
        plan.allocations.length > 1
          ? "ตัดข้ามล็อต FIFO ส่วนที่ " + (aIdx + 1) + "/" + plan.allocations.length + " (" + alloc.Lot_ID + " @" + alloc.Unit_Price + ")"
          : "ตัด FIFO จาก " + alloc.Lot_ID + " (@" + alloc.Unit_Price + ")";
      const finalNote = [target.Note, adminNote, splitNote].filter(Boolean).join(" | ");

      if (aIdx === 0) {
        target.Lot_ID = alloc.Lot_ID;
        target.Qty_Issued = alloc.Qty;
        target.Status = "จ่ายแล้ว";
        target.Note = finalNote;
        createdRows.push(target);
      } else {
        const clone = {
          Timestamp: target.Timestamp,
          Issue_ID: target.Issue_ID,
          Lot_ID: alloc.Lot_ID,
          SKU: target.SKU,
          Item_Name: target.Item_Name,
          Qty_Issued: alloc.Qty,
          Requester: target.Requester,
          requesterName: target.requesterName || target.Requester,
          Requester_Nick: target.Requester_Nick || target.requesterNick || "",
          Requester_Full: target.Requester_Full || target.requesterFull || "",
          requesterNick: target.requesterNick || target.Requester_Nick || "",
          requesterFull: target.requesterFull || target.Requester_Full || "",
          Status: "จ่ายแล้ว",
          Method: target.Method,
          Note: finalNote
        };
        db.issues.splice(idx + aIdx, 0, clone);
        createdRows.push(clone);
      }
    });

    appendAudit(
      db,
      "ADMIN_APPROVE_FIFO",
      "Issue_Log",
      issueId,
      oldSnapshot,
      JSON.stringify({
        Status: "จ่ายแล้ว",
        Allocations: plan.allocations.map(function (a) {
          return a.Lot_ID + ":" + a.Qty;
        })
      })
    );
    saveLocalDb(db);
    return { ok: true, allocations: plan.allocations, rows: createdRows };
  };

  /**
   * Soft Rollback: เปลี่ยนสถานะเป็น "ยกเลิก" (ห้ามลบแถวทิ้ง) + บันทึก Audit_Log
   */
  Api.rollbackIssue = async function (issueId, pin, reason) {
    if (Api.isOnlineMode()) {
      return postGas({
        action: "rollbackIssue",
        pin: pin,
        payload: { issueId: issueId, reason: reason || "" }
      });
    }
    const db = loadLocalDb();
    let changed = 0;
    const oldStates = [];
    db.issues.forEach(function (r) {
      if (r.Issue_ID === issueId && r.Status !== "ยกเลิก") {
        oldStates.push(r.Lot_ID + ":" + r.Status + "(" + r.Qty_Issued + ")");
        r.Status = "ยกเลิก";
        r.Note = [r.Note, "ยกเลิก: " + (reason || "Soft Rollback โดยเจ้าหน้าที่")].filter(Boolean).join(" | ");
        changed += 1;
      }
    });
    if (changed === 0) throw new Error("รายการนี้ถูกยกเลิกไปแล้วหรือไม่พบข้อมูล");

    appendAudit(
      db,
      "ADMIN_SOFT_ROLLBACK",
      "Issue_Log",
      issueId,
      oldStates.join(", "),
      "ยกเลิก (" + (reason || "-") + ")"
    );
    saveLocalDb(db);
    return { ok: true, changed: changed };
  };

  /**
   * บันทึกรับวัสดุเข้าคลังใหม่ (สร้างล็อตใหม่ใน Stock_Lots_FIFO + บันทึก Receive_Log)
   */
  Api.receiveStock = async function (payload, pin) {
    if (Api.isOnlineMode()) {
      return postGas({ action: "receiveStock", pin: pin, payload: payload });
    }
    const db = loadLocalDb();
    const skuObj = db.skus.find(function (s) {
      return s.SKU === payload.sku;
    });
    if (!skuObj) throw new Error("ไม่พบรหัส SKU: " + payload.sku);

    const qty = Number(payload.qty) || 0;
    const price = Number(payload.unitPrice) || 0;
    if (qty <= 0) throw new Error("จำนวนที่รับเข้าต้องมากกว่า 0");

    const lotId = global.Utils.nextLotId(db.lots);
    const total = global.Utils.round2(qty * price);
    const lotTag = String(payload.lotTag || "Q-ใหม่").trim();
    const dateStr = payload.date || global.Utils.todayISO();

    db.receives.unshift({
      PO_No: payload.poNo,
      Date: dateStr,
      Lot_ID: lotId,
      SKU: skuObj.SKU,
      Item_Name: skuObj.Item_Name + (lotTag ? " (" + lotTag + ")" : ""),
      Qty_In: qty,
      Unit_Price: price,
      Total_Price: total
    });

    db.lots.push({
      Lot_ID: lotId,
      SKU: skuObj.SKU,
      Category: skuObj.Category,
      Item_Name_Orig: skuObj.Item_Name + (lotTag ? " (" + lotTag + ")" : ""),
      Lot_Tag: lotTag,
      Unit: skuObj.Unit,
      Open_Qty: 0,
      Rec_Qty: qty,
      Iss_Qty_Orig: 0,
      Iss_Qty_Sys: 0,
      Balance_Qty: qty,
      Unit_Price: price,
      Balance_Value: total,
      Lot_Status: "คงเหลือ"
    });

    appendAudit(
      db,
      "ADMIN_RECEIVE_PO",
      "Receive_Log",
      payload.poNo + " / " + lotId,
      "-",
      skuObj.SKU + " +" + qty + " " + skuObj.Unit + " @" + price + " บาท"
    );
    saveLocalDb(db);
    return { ok: true, lotId: lotId };
  };

  /**
   * อัปโหลดรูปวัสดุที่บีบอัดแล้ว (<= 1000px) เข้า Google Drive และอัปเดต Image_URL ใน Master_SKU
   */
  Api.uploadImage = async function (sku, base64, mimeType, fileName, dataUrl, pin) {
    if (Api.isOnlineMode()) {
      return postGas({
        action: "uploadImage",
        pin: pin,
        payload: {
          sku: sku,
          base64: base64,
          mimeType: mimeType || "image/jpeg",
          fileName: fileName || sku + ".jpg"
        }
      });
    }
    const db = loadLocalDb();
    const s = db.skus.find(function (item) {
      return item.SKU === sku;
    });
    if (!s) throw new Error("ไม่พบรหัส SKU: " + sku);
    const oldUrl = s.Image_URL || "-";
    s.Image_URL = dataUrl;
    appendAudit(
      db,
      "ADMIN_UPLOAD_IMAGE_DEMO",
      "Master_SKU",
      sku,
      oldUrl.startsWith("data:") ? "[รูปเดิม]" : oldUrl,
      "[อัปโหลดรูปใหม่ในโหมดทดลอง]"
    );
    saveLocalDb(db);
    return { ok: true, imageUrl: dataUrl };
  };

  /**
   * อัปเดตข้อมูลเสริมของ SKU (Barcode_Box, Image_URL, Min_Stock, Note)
   */
  Api.updateSkuMeta = async function (sku, updates, pin) {
    if (Api.isOnlineMode()) {
      return postGas({
        action: "updateSkuMeta",
        pin: pin,
        payload: Object.assign({ sku: sku }, updates)
      });
    }
    const db = loadLocalDb();
    const s = db.skus.find(function (item) {
      return item.SKU === sku;
    });
    if (!s) throw new Error("ไม่พบรหัส SKU: " + sku);
    const oldVal = {
      Barcode_Box: s.Barcode_Box,
      Image_URL: s.Image_URL,
      Min_Stock: s.Min_Stock,
      Note: s.Note
    };
    if (updates.barcodeBox !== undefined) s.Barcode_Box = String(updates.barcodeBox).trim();
    if (updates.imageUrl !== undefined) s.Image_URL = String(updates.imageUrl).trim();
    if (updates.minStock !== undefined && updates.minStock !== "") s.Min_Stock = Number(updates.minStock) || 0;
    if (updates.note !== undefined) s.Note = String(updates.note).trim();

    appendAudit(db, "ADMIN_UPDATE_SKU", "Master_SKU", sku, oldVal, updates);
    saveLocalDb(db);
    return { ok: true, sku: s };
  };

  /**
   * รีเซ็ตข้อมูลโหมด Demo กลับไปเป็นค่าเริ่มต้น 82 SKU / 114 ล็อต
   */
  Api.resetDemoData = function () {
    localStorage.removeItem(storageKey());
    return loadLocalDb();
  };

  /**
   * ตรวจ PIN กับ Backend (เมื่อออนไลน์) หรือกับ APP_CONFIG.ADMIN_PIN (โหมด Demo)
   */
  function requesterLabelLocal(nick, fullName) {
    const a = String(nick || "").trim();
    const b = String(fullName || "").trim();
    if (!a) return "";
    return b ? a + " (" + b + ")" : a;
  }

  function assertLocalRequesterUnique(list, nick, fullName, exceptRow) {
    (list || []).forEach(function (r) {
      if (exceptRow && Number(r.row) === Number(exceptRow)) return;
      if (String(r.nick || "").trim() === nick) throw new Error("ชื่อเรียกซ้ำกับรายการที่มีอยู่: " + nick);
      if (fullName && String(r.fullName || "").trim() === fullName) {
        throw new Error("ชื่อ-นามสกุลซ้ำกับรายการที่มีอยู่: " + fullName);
      }
    });
  }

  Api.saveRequester = async function (payload, pin) {
    if (Api.isOnlineMode()) {
      return postGas({ action: "saveRequester", pin: pin, payload: payload });
    }
    const db = loadLocalDb();
    db.requesters = db.requesters || [];
    const nick = String(payload.nick || "").trim();
    const fullName = String(payload.fullName || "").trim();
    const status = String(payload.status || "Active").trim().toLowerCase() === "active" ? "Active" : "Inactive";
    const row = parseInt(payload.row, 10) || 0;
    if (!nick) throw new Error("กรุณาระบุชื่อเรียก");
    assertLocalRequesterUnique(db.requesters, nick, fullName, row);
    if (row > 1) {
      const current = db.requesters.find(function (r) { return Number(r.row) === row; });
      if (!current) throw new Error("ไม่พบแถวรายชื่อที่ต้องการแก้ไข");
      current.nick = nick;
      current.fullName = fullName;
      current.status = status;
      current.label = requesterLabelLocal(nick, fullName);
    } else {
      const nextRow = db.requesters.reduce(function (max, r) { return Math.max(max, Number(r.row) || 1); }, 1) + 1;
      db.requesters.push({
        row: nextRow,
        nick: nick,
        fullName: fullName,
        label: requesterLabelLocal(nick, fullName),
        status: status
      });
    }
    saveLocalDb(db);
    return { ok: true };
  };

  Api.setRequesterStatus = async function (row, status, pin) {
    if (Api.isOnlineMode()) {
      return postGas({
        action: "setRequesterStatus",
        pin: pin,
        payload: { row: row, status: status }
      });
    }
    const db = loadLocalDb();
    const current = (db.requesters || []).find(function (r) { return Number(r.row) === Number(row); });
    if (!current) throw new Error("ไม่พบรายชื่อที่ต้องการเปลี่ยนสถานะ");
    current.status = String(status || "").toLowerCase() === "active" ? "Active" : "Inactive";
    saveLocalDb(db);
    return { ok: true, status: current.status };
  };

  Api.verifyPin = async function (pin) {
    if (Api.isOnlineMode()) {
      return postGas({ action: "verifyPin", pin: pin });
    }
    const expected = String((global.APP_CONFIG && global.APP_CONFIG.ADMIN_PIN) || "1234");
    if (String(pin) === expected) {
      return { ok: true };
    }
    throw new Error("รหัส PIN ไม่ถูกต้อง");
  };

  global.Api = Api;
})(window);
