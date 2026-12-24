/**
 * FIFO Engine (First-In, First-Out)
 * ใช้สำหรับคำนวณยอดคงเหลือจริงตามล็อต และจำลองการตัดข้ามล็อตก่อน Admin กดอนุมัติจ่าย
 */
(function (global) {
  const FIFO = {};

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  /**
   * คำนวณยอดคงเหลือของทุกล็อตและทุก SKU ใหม่ทั้งหมดจาก Issue_Log (เฉพาะ Status === "จ่ายแล้ว")
   */
  FIFO.recalculate = function (skus, lots, issues) {
    const issuedByLot = {};
    (issues || []).forEach(function (row) {
      if (String(row.Status || "").trim() === "จ่ายแล้ว" && row.Lot_ID) {
        const lid = String(row.Lot_ID).trim();
        issuedByLot[lid] = (issuedByLot[lid] || 0) + (Number(row.Qty_Issued) || 0);
      }
    });

    const skuTotals = {};
    const updatedLots = (lots || []).map(function (lot) {
      const lid = String(lot.Lot_ID || "").trim();
      const openQty = Number(lot.Open_Qty) || 0;
      const recQty = Number(lot.Rec_Qty) || 0;
      const issOrig = Number(lot.Iss_Qty_Orig) || 0;
      const issSys = issuedByLot[lid] || 0;
      const balance = openQty + recQty - issOrig - issSys;
      const unitPrice = Number(lot.Unit_Price) || 0;
      const balanceVal = round2(balance * unitPrice);
      const lotStatus = balance > 0 ? "คงเหลือ" : "หมดล็อต";

      if (!skuTotals[lot.SKU]) {
        skuTotals[lot.SKU] = { qty: 0, value: 0, lotCount: 0 };
      }
      skuTotals[lot.SKU].qty += balance;
      skuTotals[lot.SKU].value += balanceVal;
      skuTotals[lot.SKU].lotCount += 1;

      return Object.assign({}, lot, {
        Open_Qty: openQty,
        Rec_Qty: recQty,
        Iss_Qty_Orig: issOrig,
        Iss_Qty_Sys: issSys,
        Balance_Qty: balance,
        Unit_Price: unitPrice,
        Balance_Value: balanceVal,
        Lot_Status: lotStatus
      });
    });

    const updatedSkus = (skus || []).map(function (sku) {
      const agg = skuTotals[sku.SKU] || { qty: 0, value: 0, lotCount: 0 };
      const minStock = Number(sku.Min_Stock) || 0;
      let status = "ปกติ";
      if (agg.qty <= 0) {
        status = "หมด";
      } else if (agg.qty <= minStock) {
        status = "ใกล้หมด";
      }
      return Object.assign({}, sku, {
        Min_Stock: minStock,
        Total_Balance: agg.qty,
        Total_Value: round2(agg.value),
        Status: status
      });
    });

    return { skus: updatedSkus, lots: updatedLots };
  };

  /**
   * วางแผนการตัดจ่ายแบบ FIFO (First-In, First-Out)
   * คืนค่า:
   *  - ok: boolean
   *  - allocations: [{ Lot_ID, Lot_Tag, Qty, Unit_Price, Remaining_Before, Remaining_After }]
   *  - totalAvailable: number
   *  - shortage: number
   */
  FIFO.planAllocation = function (lots, sku, requestQty) {
    const qtyNeed = Math.max(0, Number(requestQty) || 0);
    const matching = (lots || [])
      .filter(function (l) {
        return String(l.SKU || "").trim() === String(sku || "").trim() && (Number(l.Balance_Qty) || 0) > 0;
      })
      .sort(function (a, b) {
        // เรียงตาม Lot_ID จากเก่าไปใหม่ (เช่น LOT-69-001 < LOT-69-003)
        return String(a.Lot_ID || "").localeCompare(String(b.Lot_ID || ""), "en", { numeric: true });
      });

    let remaining = qtyNeed;
    let totalAvailable = 0;
    const allocations = [];

    matching.forEach(function (lot) {
      const bal = Number(lot.Balance_Qty) || 0;
      totalAvailable += bal;
      if (remaining > 0 && bal > 0) {
        const take = Math.min(remaining, bal);
        allocations.push({
          Lot_ID: lot.Lot_ID,
          Lot_Tag: lot.Lot_Tag || "-",
          Qty: take,
          Unit_Price: Number(lot.Unit_Price) || 0,
          Remaining_Before: bal,
          Remaining_After: bal - take
        });
        remaining -= take;
      }
    });

    return {
      ok: qtyNeed > 0 && remaining === 0,
      allocations: allocations,
      totalAvailable: totalAvailable,
      shortage: remaining
    };
  };

  /**
   * คำนวณสถิติภาพรวมตามหมวดหมู่สำหรับ Dashboard Admin
   */
  FIFO.computeSummary = function (skus, lots, issues) {
    const categories = (global.APP_CONFIG && global.APP_CONFIG.CATEGORIES) || [];
    const byCat = {};
    categories.forEach(function (c) {
      byCat[c.id] = {
        category: c.id,
        short: c.short,
        icon: c.icon,
        skuCount: 0,
        lotCount: 0,
        totalQty: 0,
        totalValue: 0,
        webCount: 0,
        camCount: 0,
        lowCount: 0,
        outCount: 0,
        withPhoto: 0
      };
    });

    let totalSku = 0;
    let totalQty = 0;
    let totalValue = 0;
    let webCount = 0;
    let camCount = 0;
    let lowCount = 0;
    let outCount = 0;
    let missingPhoto = 0;

    (skus || []).forEach(function (s) {
      totalSku += 1;
      const bal = Number(s.Total_Balance) || 0;
      const val = Number(s.Total_Value) || 0;
      totalQty += bal;
      totalValue += val;
      if (s.Image_Source === "WEB") webCount += 1;
      else camCount += 1;
      if (s.Status === "ใกล้หมด") lowCount += 1;
      if (s.Status === "หมด") outCount += 1;
      const hasPhoto = Boolean(String(s.Image_URL || "").trim());
      if (!hasPhoto) missingPhoto += 1;

      if (byCat[s.Category]) {
        byCat[s.Category].skuCount += 1;
        byCat[s.Category].totalQty += bal;
        byCat[s.Category].totalValue = round2(byCat[s.Category].totalValue + val);
        if (s.Image_Source === "WEB") byCat[s.Category].webCount += 1;
        else byCat[s.Category].camCount += 1;
        if (s.Status === "ใกล้หมด") byCat[s.Category].lowCount += 1;
        if (s.Status === "หมด") byCat[s.Category].outCount += 1;
        if (hasPhoto) byCat[s.Category].withPhoto += 1;
      }
    });

    (lots || []).forEach(function (l) {
      if (byCat[l.Category]) {
        byCat[l.Category].lotCount += 1;
      }
    });

    const pendingCount = (issues || []).filter(function (i) {
      return i.Status === "รออนุมัติ";
    }).length;
    const issuedCount = (issues || []).filter(function (i) {
      return i.Status === "จ่ายแล้ว";
    }).length;
    const cancelledCount = (issues || []).filter(function (i) {
      return i.Status === "ยกเลิก";
    }).length;

    return {
      totalSku: totalSku,
      totalLots: (lots || []).length,
      totalQty: totalQty,
      totalValue: round2(totalValue),
      webCount: webCount,
      camCount: camCount,
      lowCount: lowCount,
      outCount: outCount,
      missingPhoto: missingPhoto,
      pendingCount: pendingCount,
      issuedCount: issuedCount,
      cancelledCount: cancelledCount,
      categories: categories.map(function (c) {
        return byCat[c.id];
      })
    };
  };

  global.FIFO = FIFO;
})(window);
